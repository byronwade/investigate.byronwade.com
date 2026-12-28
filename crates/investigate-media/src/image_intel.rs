use std::io::Cursor;

use image::{DynamicImage, GenericImageView, ImageFormat, Limits, RgbImage, Rgba, RgbaImage};
use investigate_core::{CoreError, CoreResult, NormRect};
use serde::{Deserialize, Serialize};

/// Extracted EXIF field pair.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExifEntry {
    pub tag: String,
    pub value: String,
}

/// Deterministic image quality and provenance assessment.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageInspection {
    pub width: u32,
    pub height: u32,
    pub aspect_ratio: f64,
    pub mean_luminance: f64,
    pub contrast_std_dev: f64,
    pub overexposed_ratio: f64,
    pub underexposed_ratio: f64,
    pub sharpness_laplacian_var: f64,
    pub blur_assessment: String,
    pub dhash_hex: String,
    pub has_gps_metadata: bool,
    pub exif: Vec<ExifEntry>,
}

/// Color channel separation option for non-destructive inspection.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ChannelMode {
    All,
    Red,
    Green,
    Blue,
}

/// Privacy redaction method (irreversible in the derived output, never mutates original).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum RedactionMethod {
    SolidBlack,
    Pixelate,
}

/// Rectangular redaction target in normalized `[0.0, 1.0]` coordinates.
#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RedactionBox {
    pub rect: NormRect,
    pub method: RedactionMethod,
}

/// Reproducible, non-destructive image enhancement & redaction recipe (Master Prompt §8).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EnhancementRecipe {
    pub exposure_ev: f32,
    pub contrast: f32,
    pub sharpen: f32,
    pub rotate_deg: i32,
    pub grayscale: bool,
    pub channel: ChannelMode,
    pub crop: Option<NormRect>,
    pub redactions: Vec<RedactionBox>,
}

impl Default for EnhancementRecipe {
    fn default() -> Self {
        Self {
            exposure_ev: 0.0,
            contrast: 0.0,
            sharpen: 0.0,
            rotate_deg: 0,
            grayscale: false,
            channel: ChannelMode::All,
            crop: None,
            redactions: Vec::new(),
        }
    }
}

/// Safe bounded decoder for untrusted image files.
pub fn decode_image_bounded(bytes: &[u8]) -> CoreResult<DynamicImage> {
    let mut reader = image::ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()
        .map_err(|e| CoreError::Validation(format!("image format error: {e}")))?;
    let mut limits = Limits::default();
    limits.max_image_width = Some(16_384);
    limits.max_image_height = Some(16_384);
    limits.max_alloc = Some(512 * 1024 * 1024);
    reader.limits(limits);
    reader
        .decode()
        .map_err(|e| CoreError::Validation(format!("image decode failed: {e}")))
}

/// Inspect image dimensions, EXIF tags, luminance/contrast, blur metric, and perceptual dHash.
pub fn inspect_image(bytes: &[u8]) -> CoreResult<ImageInspection> {
    let img = decode_image_bounded(bytes)?;
    let (width, height) = img.dimensions();
    let aspect_ratio = if height > 0 {
        f64::from(width) / f64::from(height)
    } else {
        0.0
    };

    // Sample down to <= 512px edge for deterministic, fast quality analytics.
    let sample = img.thumbnail(512, 512).to_luma8();
    let (sw, sh) = sample.dimensions();
    let total = (sw as usize * sh as usize).max(1) as f64;
    let mut sum = 0.0_f64;
    let mut sum_sq = 0.0_f64;
    let mut over = 0_usize;
    let mut under = 0_usize;
    for px in sample.pixels() {
        let v = f64::from(px[0]);
        sum += v;
        sum_sq += v * v;
        if px[0] >= 250 {
            over += 1;
        }
        if px[0] <= 5 {
            under += 1;
        }
    }
    let mean = sum / total;
    let variance = (sum_sq / total - mean * mean).max(0.0);
    let contrast_std_dev = variance.sqrt();

    let sharpness_laplacian_var = compute_laplacian_variance(&sample);
    let blur_assessment = if sharpness_laplacian_var >= 250.0 {
        "sharp".to_string()
    } else if sharpness_laplacian_var >= 80.0 {
        "acceptable".to_string()
    } else {
        "blurry".to_string()
    };

    let dhash = compute_dhash(&img);
    let (exif, has_gps_metadata) = extract_exif(bytes);

    Ok(ImageInspection {
        width,
        height,
        aspect_ratio,
        mean_luminance: mean,
        contrast_std_dev,
        overexposed_ratio: over as f64 / total,
        underexposed_ratio: under as f64 / total,
        sharpness_laplacian_var,
        blur_assessment,
        dhash_hex: format!("{dhash:016x}"),
        has_gps_metadata,
        exif,
    })
}

fn compute_laplacian_variance(luma: &image::GrayImage) -> f64 {
    let (w, h) = luma.dimensions();
    if w < 3 || h < 3 {
        return 0.0;
    }
    let mut sum = 0.0_f64;
    let mut sum_sq = 0.0_f64;
    let mut count = 0_usize;
    for y in 1..(h - 1) {
        for x in 1..(w - 1) {
            let center = i32::from(luma.get_pixel(x, y)[0]);
            let up = i32::from(luma.get_pixel(x, y - 1)[0]);
            let down = i32::from(luma.get_pixel(x, y + 1)[0]);
            let left = i32::from(luma.get_pixel(x - 1, y)[0]);
            let right = i32::from(luma.get_pixel(x + 1, y)[0]);
            let lap = f64::from(up + down + left + right - 4 * center);
            sum += lap;
            sum_sq += lap * lap;
            count += 1;
        }
    }
    if count == 0 {
        return 0.0;
    }
    let mean = sum / count as f64;
    (sum_sq / count as f64 - mean * mean).max(0.0)
}

/// Compute 64-bit difference hash (dHash) for near-duplicate detection.
#[must_use]
pub fn compute_dhash(img: &DynamicImage) -> u64 {
    let resized = img
        .resize_exact(9, 8, image::imageops::FilterType::Triangle)
        .to_luma8();
    let mut hash = 0_u64;
    let mut bit = 0_u32;
    for y in 0..8_u32 {
        for x in 0..8_u32 {
            let left = resized.get_pixel(x, y)[0];
            let right = resized.get_pixel(x + 1, y)[0];
            if left > right {
                hash |= 1_u64 << bit;
            }
            bit += 1;
        }
    }
    hash
}

/// Hamming distance between two hex-encoded 64-bit dHashes.
#[must_use]
pub fn dhash_hamming_distance(a_hex: &str, b_hex: &str) -> Option<u32> {
    let a = u64::from_str_radix(a_hex, 16).ok()?;
    let b = u64::from_str_radix(b_hex, 16).ok()?;
    Some((a ^ b).count_ones())
}

fn extract_exif(bytes: &[u8]) -> (Vec<ExifEntry>, bool) {
    let mut cursor = Cursor::new(bytes);
    let Ok(reader) = exif::Reader::new().read_from_container(&mut cursor) else {
        return (Vec::new(), false);
    };
    let mut entries = Vec::new();
    let mut has_gps = false;
    for field in reader.fields() {
        let tag_name = field.tag.to_string();
        if tag_name.starts_with("GPS") {
            has_gps = true;
        }
        entries.push(ExifEntry {
            tag: tag_name,
            value: field.display_value().with_unit(&reader).to_string(),
        });
    }
    (entries, has_gps)
}

/// Apply a deterministic, non-destructive enhancement and redaction recipe.
/// Returns encoded PNG bytes; original bytes are never modified.
pub fn apply_enhancement_recipe(bytes: &[u8], recipe: &EnhancementRecipe) -> CoreResult<Vec<u8>> {
    let mut img = decode_image_bounded(bytes)?;

    // Rotation in 90-degree forensic-safe increments (no resampling loss)
    img = match recipe.rotate_deg.rem_euclid(360) {
        90 => img.rotate90(),
        180 => img.rotate180(),
        270 => img.rotate270(),
        _ => img,
    };

    // Optional normalized crop
    if let Some(crop) = recipe.crop {
        let (w, h) = img.dimensions();
        let x = ((crop.x.clamp(0.0, 0.99)) * w as f32).round() as u32;
        let y = ((crop.y.clamp(0.0, 0.99)) * h as f32).round() as u32;
        let cw = ((crop.w.clamp(0.01, 1.0)) * w as f32).round().max(1.0) as u32;
        let ch = ((crop.h.clamp(0.01, 1.0)) * h as f32).round().max(1.0) as u32;
        let cw = cw.min(w.saturating_sub(x)).max(1);
        let ch = ch.min(h.saturating_sub(y)).max(1);
        img = img.crop_imm(x, y, cw, ch);
    }

    // Exposure / contrast / channel separation / grayscale
    let exposure_mult = 2.0_f32.powf(recipe.exposure_ev.clamp(-3.0, 3.0));
    let contrast_val = recipe.contrast.clamp(-100.0, 100.0);
    let contrast_factor = if (contrast_val - 0.0).abs() < f32::EPSILON {
        1.0
    } else {
        (1.0 + contrast_val / 100.0).max(0.1)
    };

    let mut rgba: RgbaImage = img.to_rgba8();
    for px in rgba.pixels_mut() {
        let mut r = (f32::from(px[0]) * exposure_mult - 128.0) * contrast_factor + 128.0;
        let mut g = (f32::from(px[1]) * exposure_mult - 128.0) * contrast_factor + 128.0;
        let mut b = (f32::from(px[2]) * exposure_mult - 128.0) * contrast_factor + 128.0;
        r = r.clamp(0.0, 255.0);
        g = g.clamp(0.0, 255.0);
        b = b.clamp(0.0, 255.0);

        match recipe.channel {
            ChannelMode::All => {}
            ChannelMode::Red => {
                g = r;
                b = r;
            }
            ChannelMode::Green => {
                r = g;
                b = g;
            }
            ChannelMode::Blue => {
                r = b;
                g = b;
            }
        }

        if recipe.grayscale {
            let luma = (0.299 * r + 0.587 * g + 0.114 * b).clamp(0.0, 255.0);
            r = luma;
            g = luma;
            b = luma;
        }

        px[0] = r.round() as u8;
        px[1] = g.round() as u8;
        px[2] = b.round() as u8;
    }

    // Mild deterministic unsharp mask if requested
    if recipe.sharpen > 0.01 {
        let sigma = recipe.sharpen.clamp(0.1, 3.0);
        let sharpened = image::imageops::unsharpen(&rgba, sigma, 2);
        rgba = sharpened;
    }

    // Apply privacy redactions AFTER tonal adjustments so redacted areas stay opaque
    let (rw, rh) = rgba.dimensions();
    for redaction in &recipe.redactions {
        let x0 = (redaction.rect.x.clamp(0.0, 1.0) * rw as f32).floor() as u32;
        let y0 = (redaction.rect.y.clamp(0.0, 1.0) * rh as f32).floor() as u32;
        let x1 = ((redaction.rect.x + redaction.rect.w).clamp(0.0, 1.0) * rw as f32)
            .ceil()
            .min(rw as f32) as u32;
        let y1 = ((redaction.rect.y + redaction.rect.h).clamp(0.0, 1.0) * rh as f32)
            .ceil()
            .min(rh as f32) as u32;
        if x1 <= x0 || y1 <= y0 {
            continue;
        }
        match redaction.method {
            RedactionMethod::SolidBlack => {
                for y in y0..y1 {
                    for x in x0..x1 {
                        rgba.put_pixel(x, y, Rgba([0, 0, 0, 255]));
                    }
                }
            }
            RedactionMethod::Pixelate => {
                let block = ((x1 - x0).max(y1 - y0) / 8).clamp(8, 32);
                let mut by = y0;
                while by < y1 {
                    let mut bx = x0;
                    let be_y = (by + block).min(y1);
                    while bx < x1 {
                        let be_x = (bx + block).min(x1);
                        let mut sr = 0_u64;
                        let mut sg = 0_u64;
                        let mut sb = 0_u64;
                        let mut cnt = 0_u64;
                        for y in by..be_y {
                            for x in bx..be_x {
                                let p = rgba.get_pixel(x, y);
                                sr += u64::from(p[0]);
                                sg += u64::from(p[1]);
                                sb += u64::from(p[2]);
                                cnt += 1;
                            }
                        }
                        if let (Some(r), Some(g), Some(b)) = (
                            sr.checked_div(cnt),
                            sg.checked_div(cnt),
                            sb.checked_div(cnt),
                        ) {
                            let avg = Rgba([r as u8, g as u8, b as u8, 255]);
                            for y in by..be_y {
                                for x in bx..be_x {
                                    rgba.put_pixel(x, y, avg);
                                }
                            }
                        }
                        bx += block;
                    }
                    by += block;
                }
            }
        }
    }

    let mut out = Vec::new();
    let rgb: RgbImage = DynamicImage::ImageRgba8(rgba).to_rgb8();
    rgb.write_to(&mut Cursor::new(&mut out), ImageFormat::Png)
        .map_err(|e| CoreError::Internal(format!("png encode failed: {e}")))?;
    Ok(out)
}
