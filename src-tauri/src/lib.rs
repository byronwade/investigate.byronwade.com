pub mod commands;
pub mod state;

use tauri::Manager;
use tracing_subscriber::EnvFilter;

use crate::state::AppState;

/// Bootstrap the Tauri v2 desktop application with native Rust storage, OCR, media & AI harness.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let _ = tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info")),
        )
        .try_init();

    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let app_data_dir = app
                .path()
                .app_data_dir()
                .map_err(|e| std::io::Error::other(e.to_string()))?;
            let state =
                AppState::init(app_data_dir).map_err(|e| std::io::Error::other(e.to_string()))?;
            app.manage(state);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_system_status,
            commands::run_ocr_benchmark,
            commands::update_provider_config,
            commands::update_treg_config,
            commands::run_treg_research,
            commands::list_cases,
            commands::create_case,
            commands::list_subjects,
            commands::create_subject,
            commands::list_evidence,
            commands::ingest_evidence_files,
            commands::run_batch_ocr,
            commands::cancel_job,
            commands::get_evidence_detail,
            commands::get_evidence_preview_data_url,
            commands::inspect_image_evidence,
            commands::apply_image_enhancement,
            commands::find_near_duplicates,
            commands::probe_video_evidence,
            commands::verify_case_integrity,
            commands::export_custody_manifest,
            commands::export_case_uco_jsonld,
            commands::record_human_review,
            commands::list_case_findings,
            commands::evaluate_temporal_alibi_cmd,
            commands::evaluate_ach_matrix_cmd,
            commands::resolve_entity_mentions_cmd,
            commands::list_custody_events,
            commands::list_audit_records,
            commands::search_case_index,
            commands::list_conversations,
            commands::create_conversation,
            commands::get_conversation_messages,
            commands::send_harness_message,
            commands::list_workspace_artifacts,
            commands::save_artifact_annotation,
            commands::list_artifact_annotations,
            commands::open_artifact_for_evidence,
        ]);

    if let Err(err) = builder.run(tauri::generate_context!()) {
        tracing::error!(error = %err, "fatal error while running Investigate desktop app");
        std::process::exit(1);
    }
}
