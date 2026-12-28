use std::collections::{BTreeSet, HashMap};
use std::path::PathBuf;
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};

use investigate_core::{AiProviderConfig, CaseAuthContext, CoreResult};
use investigate_harness::HarnessOrchestrator;
use investigate_ocr::OcrRouter;
use investigate_storage::Storage;

/// Shared thread-safe application state managed by Tauri.
pub struct AppState {
    pub data_dir: PathBuf,
    pub storage: Storage,
    pub ocr_router: OcrRouter,
    pub orchestrator: HarnessOrchestrator,
    pub auth_ctx: Mutex<CaseAuthContext>,
    pub provider_config: Mutex<AiProviderConfig>,
    pub api_key: Mutex<Option<String>>,
    pub cancel_flags: Mutex<HashMap<String, Arc<AtomicBool>>>,
}

impl AppState {
    pub fn init(data_dir: PathBuf) -> CoreResult<Self> {
        let storage = Storage::open(&data_dir)?;
        let ocr_router = OcrRouter::new(data_dir.join("models"));
        let orchestrator = HarnessOrchestrator::new(storage.clone(), ocr_router.clone());

        let existing_cases: BTreeSet<String> =
            storage.db.list_cases()?.into_iter().map(|c| c.id).collect();
        let auth_ctx = CaseAuthContext::local_investigator("local-investigator", existing_cases);
        let provider_config = storage.db.get_provider_config()?;

        Ok(Self {
            data_dir,
            storage,
            ocr_router,
            orchestrator,
            auth_ctx: Mutex::new(auth_ctx),
            provider_config: Mutex::new(provider_config),
            api_key: Mutex::new(None),
            cancel_flags: Mutex::new(HashMap::new()),
        })
    }

    pub fn current_auth(&self) -> Result<CaseAuthContext, String> {
        self.auth_ctx
            .lock()
            .map(|g| g.clone())
            .map_err(|_| "auth context lock poisoned".to_string())
    }

    /// Snapshot the authorization context together with the current search policy epoch
    /// under the same mutex acquisition so they cannot skew relative to each other.
    pub fn current_auth_with_epoch(&self) -> Result<(CaseAuthContext, u64), String> {
        let guard = self
            .auth_ctx
            .lock()
            .map_err(|_| "auth context lock poisoned".to_string())?;
        let epoch = self.storage.search.policy_epoch();
        Ok((guard.clone(), epoch))
    }

    pub fn bump_policy_epoch_synchronized(&self) -> Result<u64, String> {
        let _guard = self
            .auth_ctx
            .lock()
            .map_err(|_| "auth context lock poisoned".to_string())?;
        Ok(self.storage.search.bump_policy_epoch())
    }

    pub fn grant_case_access(&self, case_id: &str) -> Result<(), String> {
        let mut guard = self
            .auth_ctx
            .lock()
            .map_err(|_| "auth context lock poisoned".to_string())?;
        guard.grant_case(case_id);
        self.storage.search.bump_policy_epoch();
        Ok(())
    }

    pub fn register_job_cancel(&self, job_id: &str) -> Result<Arc<AtomicBool>, String> {
        let flag = Arc::new(AtomicBool::new(false));
        let mut guard = self
            .cancel_flags
            .lock()
            .map_err(|_| "cancel registry lock poisoned".to_string())?;
        guard.insert(job_id.to_string(), Arc::clone(&flag));
        Ok(flag)
    }

    pub fn clear_job_cancel(&self, job_id: &str) {
        if let Ok(mut guard) = self.cancel_flags.lock() {
            guard.remove(job_id);
        }
    }
}
