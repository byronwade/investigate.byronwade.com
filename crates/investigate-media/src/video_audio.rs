use std::fs;
use std::path::Path;
use std::process::Command;

use chrono::{DateTime, Utc};
use investigate_core::{CoreError, CoreResult};
use serde::{Deserialize, Serialize};

/// Availability status for external multimedia tools (`ffprobe` / `ffmpeg`).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaToolAvailability {
    pub ffprobe_available: bool,
    pub ffmpeg_available: bool,
    pub ffprobe_version: Option<String>,
    pub ffmpeg_version: Option<String>,
}

/// Separate timestamp source preserved without silent normalization (Master Prompt §9).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TimestampSource {
    pub source: String,
    pub value: String,
}

/// Individual media stream metadata (video / audio / subtitle).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaStreamInfo {
    pub index: u32,
    pub codec_type: String,
    pub codec_name: String,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub frame_rate: Option<String>,
    pub sample_rate: Option<String>,
    pub channels: Option<u32>,
    pub creation_time: Option<String>,
}

/// Complete forensic probe output for a video or audio recording.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaProbeResult {
    pub format_name: String,
    pub duration_seconds: Option<f64>,
    pub bit_rate: Option<u64>,
    pub byte_size: u64,
    pub streams: Vec<MediaStreamInfo>,
    pub timestamps: Vec<TimestampSource>,
    pub timestamp_conflicts: Vec<String>,
}

#[must_use]
pub fn detect_media_tools() -> MediaToolAvailability {
    let ffprobe_version = first_line_version("ffprobe", "-version");
    let ffmpeg_version = first_line_version("ffmpeg", "-version");
    MediaToolAvailability {
        ffprobe_available: ffprobe_version.is_some(),
        ffmpeg_available: ffmpeg_version.is_some(),
        ffprobe_version,
        ffmpeg_version,
    }
}

fn first_line_version(bin: &str, arg: &str) -> Option<String> {
    let out = Command::new(bin).arg(arg).output().ok()?;
    if !out.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&out.stdout);
    text.lines().next().map(|l| l.trim().to_string())
}

/// Probe a video or audio file via `ffprobe` and flag conflicting timestamps without normalizing.
pub fn probe_media(path: &Path) -> CoreResult<MediaProbeResult> {
    let meta = fs::metadata(path)?;
    let output = Command::new("ffprobe")
        .args([
            "-v",
            "quiet",
            "-print_format",
            "json",
            "-show_format",
            "-show_streams",
        ])
        .arg(path)
        .output()
        .map_err(|e| CoreError::Unavailable(format!("ffprobe unavailable: {e}")))?;

    if !output.status.success() {
        return Err(CoreError::Validation(format!(
            "ffprobe failed on file: {}",
            String::from_utf8_lossy(&output.stderr)
        )));
    }

    let json: serde_json::Value = serde_json::from_slice(&output.stdout)?;
    let format = json.get("format");
    let format_name = format
        .and_then(|f| f.get("format_name"))
        .and_then(serde_json::Value::as_str)
        .unwrap_or("unknown")
        .to_string();
    let duration_seconds = format
        .and_then(|f| f.get("duration"))
        .and_then(serde_json::Value::as_str)
        .and_then(|s| s.parse::<f64>().ok());
    let bit_rate = format
        .and_then(|f| f.get("bit_rate"))
        .and_then(serde_json::Value::as_str)
        .and_then(|s| s.parse::<u64>().ok());

    let mut timestamps = Vec::new();
    let mut parsed_times: Vec<(String, DateTime<Utc>)> = Vec::new();

    if let Some(created_tag) = format
        .and_then(|f| f.get("tags"))
        .and_then(|t| t.get("creation_time"))
        .and_then(serde_json::Value::as_str)
    {
        timestamps.push(TimestampSource {
            source: "container_creation_time".to_string(),
            value: created_tag.to_string(),
        });
        if let Ok(dt) = DateTime::parse_from_rfc3339(created_tag) {
            parsed_times.push((
                "container_creation_time".to_string(),
                dt.with_timezone(&Utc),
            ));
        }
    }

    if let Ok(fs_created) = meta.created() {
        let dt: DateTime<Utc> = fs_created.into();
        timestamps.push(TimestampSource {
            source: "filesystem_created_at".to_string(),
            value: dt.to_rfc3339(),
        });
        parsed_times.push(("filesystem_created_at".to_string(), dt));
    }
    if let Ok(fs_mod) = meta.modified() {
        let dt: DateTime<Utc> = fs_mod.into();
        timestamps.push(TimestampSource {
            source: "filesystem_modified_at".to_string(),
            value: dt.to_rfc3339(),
        });
        parsed_times.push(("filesystem_modified_at".to_string(), dt));
    }

    let mut streams = Vec::new();
    if let Some(arr) = json.get("streams").and_then(serde_json::Value::as_array) {
        for s in arr {
            let idx = s
                .get("index")
                .and_then(serde_json::Value::as_u64)
                .unwrap_or(0) as u32;
            let creation_time = s
                .get("tags")
                .and_then(|t| t.get("creation_time"))
                .and_then(serde_json::Value::as_str)
                .map(ToString::to_string);
            if let Some(ref ct) = creation_time {
                let src = format!("stream_{idx}_creation_time");
                timestamps.push(TimestampSource {
                    source: src.clone(),
                    value: ct.clone(),
                });
                if let Ok(dt) = DateTime::parse_from_rfc3339(ct) {
                    parsed_times.push((src, dt.with_timezone(&Utc)));
                }
            }
            streams.push(MediaStreamInfo {
                index: idx,
                codec_type: s
                    .get("codec_type")
                    .and_then(serde_json::Value::as_str)
                    .unwrap_or("unknown")
                    .to_string(),
                codec_name: s
                    .get("codec_name")
                    .and_then(serde_json::Value::as_str)
                    .unwrap_or("unknown")
                    .to_string(),
                width: s
                    .get("width")
                    .and_then(serde_json::Value::as_u64)
                    .map(|v| v as u32),
                height: s
                    .get("height")
                    .and_then(serde_json::Value::as_u64)
                    .map(|v| v as u32),
                frame_rate: s
                    .get("r_frame_rate")
                    .and_then(serde_json::Value::as_str)
                    .map(ToString::to_string),
                sample_rate: s
                    .get("sample_rate")
                    .and_then(serde_json::Value::as_str)
                    .map(ToString::to_string),
                channels: s
                    .get("channels")
                    .and_then(serde_json::Value::as_u64)
                    .map(|v| v as u32),
                creation_time,
            });
        }
    }

    // Explicitly flag skew > 60 seconds between any two documented timestamps.
    let mut timestamp_conflicts = Vec::new();
    for i in 0..parsed_times.len() {
        for j in (i + 1)..parsed_times.len() {
            let (ref src_a, dt_a) = parsed_times[i];
            let (ref src_b, dt_b) = parsed_times[j];
            let diff_sec = (dt_a - dt_b).num_seconds().abs();
            if diff_sec > 60 {
                timestamp_conflicts.push(format!(
                    "{src_a} differs from {src_b} by {diff_sec} seconds"
                ));
            }
        }
    }

    Ok(MediaProbeResult {
        format_name,
        duration_seconds,
        bit_rate,
        byte_size: meta.len(),
        streams,
        timestamps,
        timestamp_conflicts,
    })
}

/// Extract evenly spaced keyframes into `out_dir` using `ffmpeg` (strict argv, no shell).
pub fn extract_keyframes(
    path: &Path,
    out_dir: &Path,
    max_frames: u32,
) -> CoreResult<Vec<std::path::PathBuf>> {
    fs::create_dir_all(out_dir)?;
    let limit = max_frames.clamp(1, 24).to_string();
    let pattern = out_dir.join("frame_%03d.png");
    let status = Command::new("ffmpeg")
        .args(["-y", "-loglevel", "error", "-i"])
        .arg(path)
        .args([
            "-vf",
            "select=eq(pict_type\\,I)",
            "-vsync",
            "vfr",
            "-frames:v",
        ])
        .arg(&limit)
        .arg(&pattern)
        .status()
        .map_err(|e| CoreError::Unavailable(format!("ffmpeg unavailable: {e}")))?;

    if !status.success() {
        return Err(CoreError::Internal(
            "ffmpeg keyframe extraction failed".to_string(),
        ));
    }

    let mut frames = Vec::new();
    for entry in fs::read_dir(out_dir)? {
        let entry = entry?;
        let p = entry.path();
        if p.extension().and_then(|e| e.to_str()) == Some("png") {
            frames.push(p);
        }
    }
    frames.sort();
    Ok(frames)
}

/// Export an evidence clip window without re-encoding (`-c copy`) using strict argv.
pub fn export_clip(source: &Path, start_sec: f64, end_sec: f64, out_path: &Path) -> CoreResult<()> {
    if end_sec <= start_sec || start_sec < 0.0 {
        return Err(CoreError::Validation("invalid clip time range".to_string()));
    }
    let duration = end_sec - start_sec;
    let status = Command::new("ffmpeg")
        .args(["-y", "-loglevel", "error", "-ss"])
        .arg(format!("{start_sec:.3}"))
        .arg("-i")
        .arg(source)
        .args(["-t", &format!("{duration:.3}"), "-c", "copy"])
        .arg(out_path)
        .status()
        .map_err(|e| CoreError::Unavailable(format!("ffmpeg unavailable: {e}")))?;
    if !status.success() {
        return Err(CoreError::Internal("ffmpeg clip export failed".to_string()));
    }
    Ok(())
}
