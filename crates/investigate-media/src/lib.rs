pub mod document_intel;
pub mod image_intel;
pub mod video_audio;

pub use document_intel::{extract_document, DocumentExtraction, EntityHint};
pub use image_intel::{
    apply_enhancement_recipe, compute_dhash, decode_image_bounded, dhash_hamming_distance,
    inspect_image, ChannelMode, EnhancementRecipe, ExifEntry, ImageInspection, RedactionBox,
    RedactionMethod,
};
pub use video_audio::{
    detect_media_tools, export_clip, extract_keyframes, probe_media, MediaProbeResult,
    MediaStreamInfo, MediaToolAvailability, TimestampSource,
};

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use std::io::Write;
    use std::process::Command;

    use super::*;
    use image::{ImageFormat, Rgb, RgbImage};
    use investigate_core::NormRect;
    use investigate_ocr::OcrRouter;

    #[test]
    fn image_inspection_and_dhash_should_detect_near_duplicates() {
        let mut img = RgbImage::from_fn(256, 256, |x, y| {
            let v = ((x * 2 + y) % 256) as u8;
            Rgb([v, v.saturating_add(10), 255 - v])
        });
        let mut buf_a = Vec::new();
        img.write_to(&mut std::io::Cursor::new(&mut buf_a), ImageFormat::Png)
            .unwrap();
        img.put_pixel(10, 10, Rgb([0, 0, 0]));
        let mut buf_b = Vec::new();
        img.write_to(&mut std::io::Cursor::new(&mut buf_b), ImageFormat::Png)
            .unwrap();

        let a = inspect_image(&buf_a).unwrap();
        let b = inspect_image(&buf_b).unwrap();
        let dist = dhash_hamming_distance(&a.dhash_hex, &b.dhash_hex).unwrap();
        assert!(
            dist <= 2,
            "expected near-duplicate dhash distance <= 2, got {dist}"
        );
    }

    #[test]
    fn non_destructive_redaction_should_blackout_region_without_mutating_source() {
        let img = RgbImage::from_pixel(100, 100, Rgb([220, 220, 220]));
        let mut src = Vec::new();
        img.write_to(&mut std::io::Cursor::new(&mut src), ImageFormat::Png)
            .unwrap();
        let src_clone = src.clone();

        let recipe = EnhancementRecipe {
            redactions: vec![RedactionBox {
                rect: NormRect {
                    x: 0.2,
                    y: 0.2,
                    w: 0.4,
                    h: 0.4,
                },
                method: RedactionMethod::SolidBlack,
            }],
            ..EnhancementRecipe::default()
        };
        let derived = apply_enhancement_recipe(&src, &recipe).unwrap();
        assert_eq!(src, src_clone);

        let decoded = decode_image_bounded(&derived).unwrap().to_rgb8();
        assert_eq!(*decoded.get_pixel(30, 30), Rgb([0, 0, 0]));
        assert_eq!(*decoded.get_pixel(5, 5), Rgb([220, 220, 220]));
    }

    #[test]
    fn document_intel_should_extract_plain_text_and_entity_hints() {
        let dir = tempfile::tempdir().unwrap();
        let router = OcrRouter::new(dir.path());
        let text = b"Case EXHIBIT-44 filed 2026-07-12 total $14,500.00 contact clerk@example.org";
        let ext = extract_document(text, "notes.txt", "text/plain", &router).unwrap();
        assert_eq!(ext.page_count, 1);
        assert!(ext.entity_hints.iter().any(|h| h.kind == "date"));
        assert!(ext.entity_hints.iter().any(|h| h.kind == "amount"));
        assert!(ext.entity_hints.iter().any(|h| h.kind == "email"));
    }

    #[test]
    fn document_intel_should_extract_docx_paragraphs() {
        let mut buf = Vec::new();
        {
            let mut zip = zip::ZipWriter::new(std::io::Cursor::new(&mut buf));
            let opts = zip::write::SimpleFileOptions::default();
            zip.start_file("word/document.xml", opts).unwrap();
            zip.write_all(
                br#"<?xml version="1.0"?><w:document><w:body><w:p><w:r><w:t>Northridge Witness Statement</w:t></w:r></w:p></w:body></w:document>"#,
            )
            .unwrap();
            zip.finish().unwrap();
        }
        let dir = tempfile::tempdir().unwrap();
        let router = OcrRouter::new(dir.path());
        let ext = extract_document(
            &buf,
            "statement.docx",
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            &router,
        )
        .unwrap();
        assert!(ext.pages[0]
            .full_text
            .contains("Northridge Witness Statement"));
    }

    #[test]
    fn probe_media_should_read_synthetic_mp4_when_ffmpeg_available() {
        let avail = detect_media_tools();
        if !avail.ffmpeg_available || !avail.ffprobe_available {
            return;
        }
        let dir = tempfile::tempdir().unwrap();
        let mp4 = dir.path().join("synthetic.mp4");
        let status = Command::new("ffmpeg")
            .args([
                "-y",
                "-loglevel",
                "error",
                "-f",
                "lavfi",
                "-i",
                "color=c=black:s=160x120:d=1",
                "-metadata",
                "creation_time=2024-01-01T00:00:00Z",
            ])
            .arg(&mp4)
            .status()
            .unwrap();
        assert!(status.success());
        let probe = probe_media(&mp4).unwrap();
        assert!(!probe.streams.is_empty());
        assert!(!probe.timestamps.is_empty());
        // Synthetic creation_time in 2024 vs current filesystem time should be flagged
        assert!(!probe.timestamp_conflicts.is_empty());
    }
}
