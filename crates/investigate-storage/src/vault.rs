use std::fs::{self, File, OpenOptions};
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};

use investigate_core::{CoreError, CoreResult};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use uuid::Uuid;

const HASH_CHUNK_BYTES: usize = 64 * 1024;

/// Output of storing an immutable original or derived artifact in the vault.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultWriteResult {
    pub rel_path: String,
    pub byte_size: u64,
    pub blake3_hex: String,
    pub sha256_hex: String,
    pub deduplicated: bool,
}

/// Cryptographic integrity verification result for one stored evidence file.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IntegrityCheckItem {
    pub evidence_id: String,
    pub original_filename: String,
    pub ok: bool,
    pub expected_blake3: String,
    pub actual_blake3: Option<String>,
    pub expected_sha256: String,
    pub actual_sha256: Option<String>,
    pub detail: String,
}

/// Content-addressed immutable evidence vault on the local filesystem.
#[derive(Debug, Clone)]
pub struct EvidenceVault {
    root: PathBuf,
    originals_dir: PathBuf,
    derived_dir: PathBuf,
    tmp_dir: PathBuf,
}

impl EvidenceVault {
    pub fn open(root: impl Into<PathBuf>) -> CoreResult<Self> {
        let root = root.into();
        let originals_dir = root.join("originals");
        let derived_dir = root.join("derived");
        let tmp_dir = root.join("tmp");
        fs::create_dir_all(&originals_dir)?;
        fs::create_dir_all(&derived_dir)?;
        fs::create_dir_all(&tmp_dir)?;
        let canonical_root = fs::canonicalize(&root)?;
        Ok(Self {
            originals_dir: canonical_root.join("originals"),
            derived_dir: canonical_root.join("derived"),
            tmp_dir: canonical_root.join("tmp"),
            root: canonical_root,
        })
    }

    #[must_use]
    pub fn root(&self) -> &Path {
        &self.root
    }

    /// Resolve a vault-relative path safely, blocking traversal outside `vault_root`.
    pub fn resolve_vault_path(&self, rel_path: &str) -> CoreResult<PathBuf> {
        let rel = Path::new(rel_path);
        if rel.is_absolute() {
            return Err(CoreError::Validation(
                "vault path must be relative".to_string(),
            ));
        }
        for comp in rel.components() {
            match comp {
                Component::Normal(_) | Component::CurDir => {}
                Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                    return Err(CoreError::Validation(format!(
                        "unsafe vault path rejected: '{rel_path}'"
                    )));
                }
            }
        }
        let joined = self.root.join(rel);
        let canonical = fs::canonicalize(&joined)?;
        if !canonical.starts_with(&self.root) {
            return Err(CoreError::Validation(format!(
                "vault path escapes root: '{rel_path}'"
            )));
        }
        Ok(canonical)
    }

    /// Single-pass streaming ingest computing BLAKE3 + SHA-256 simultaneously.
    ///
    /// Writes atomically via temp file + rename and marks the stored original read-only.
    /// Existing originals with the same content hash are NEVER overwritten.
    pub fn ingest_file(&self, source_path: &Path) -> CoreResult<VaultWriteResult> {
        let mut reader = File::open(source_path)?;
        self.ingest_reader(&mut reader)
    }

    /// Ingest in-memory bytes as an immutable original.
    pub fn ingest_bytes(&self, bytes: &[u8]) -> CoreResult<VaultWriteResult> {
        let mut cursor = std::io::Cursor::new(bytes);
        self.ingest_reader(&mut cursor)
    }

    fn ingest_reader<R: Read>(&self, reader: &mut R) -> CoreResult<VaultWriteResult> {
        let tmp_name = format!("{}.part", Uuid::new_v4());
        let tmp_path = self.tmp_dir.join(tmp_name);
        let mut tmp_file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&tmp_path)?;

        let mut b3_hasher = blake3::Hasher::new();
        let mut sha_hasher = Sha256::new();
        let mut buf = vec![0_u8; HASH_CHUNK_BYTES];
        let mut total_bytes: u64 = 0;

        let read_result = (|| -> CoreResult<()> {
            loop {
                let n = reader.read(&mut buf)?;
                if n == 0 {
                    break;
                }
                let slice = &buf[..n];
                b3_hasher.update(slice);
                sha_hasher.update(slice);
                tmp_file.write_all(slice)?;
                total_bytes = total_bytes.saturating_add(n as u64);
            }
            tmp_file.sync_all()?;
            Ok(())
        })();

        drop(tmp_file);
        if let Err(err) = read_result {
            let _ = fs::remove_file(&tmp_path);
            return Err(err);
        }

        let b3_hex = b3_hasher.finalize().to_hex().to_string();
        let sha_hex = hex::encode(sha_hasher.finalize());
        let shard = &b3_hex[..2];
        let rel_path = format!("originals/{shard}/{b3_hex}");
        let shard_dir = self.originals_dir.join(shard);
        fs::create_dir_all(&shard_dir)?;
        let target_path = shard_dir.join(&b3_hex);

        if target_path.exists() {
            // Never overwrite an immutable original file.
            let _ = fs::remove_file(&tmp_path);
            return Ok(VaultWriteResult {
                rel_path,
                byte_size: total_bytes,
                blake3_hex: b3_hex,
                sha256_hex: sha_hex,
                deduplicated: true,
            });
        }

        if let Err(err) = fs::rename(&tmp_path, &target_path) {
            let _ = fs::remove_file(&tmp_path);
            if target_path.exists() {
                return Ok(VaultWriteResult {
                    rel_path,
                    byte_size: total_bytes,
                    blake3_hex: b3_hex,
                    sha256_hex: sha_hex,
                    deduplicated: true,
                });
            }
            return Err(CoreError::Io(err));
        }

        let mut perms = fs::metadata(&target_path)?.permissions();
        perms.set_readonly(true);
        fs::set_permissions(&target_path, perms)?;

        Ok(VaultWriteResult {
            rel_path,
            byte_size: total_bytes,
            blake3_hex: b3_hex,
            sha256_hex: sha_hex,
            deduplicated: false,
        })
    }

    /// Store a derived artifact (enhanced image, redacted copy, exported clip, etc.).
    /// Derived files live strictly under `derived/` and never mutate `originals/`.
    pub fn store_derived_bytes(
        &self,
        bytes: &[u8],
        extension: &str,
    ) -> CoreResult<VaultWriteResult> {
        let clean_ext = extension
            .trim()
            .trim_start_matches('.')
            .chars()
            .filter(|c| c.is_ascii_alphanumeric())
            .collect::<String>();
        let filename = if clean_ext.is_empty() {
            Uuid::new_v4().to_string()
        } else {
            format!("{}.{}", Uuid::new_v4(), clean_ext.to_ascii_lowercase())
        };
        let target_path = self.derived_dir.join(&filename);
        let rel_path = format!("derived/{filename}");
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&target_path)?;
        file.write_all(bytes)?;
        file.sync_all()?;
        drop(file);

        let mut perms = fs::metadata(&target_path)?.permissions();
        perms.set_readonly(true);
        fs::set_permissions(&target_path, perms)?;

        let (blake3_hex, sha256_hex) = investigate_core::dual_hash_bytes(bytes);
        Ok(VaultWriteResult {
            rel_path,
            byte_size: bytes.len() as u64,
            blake3_hex,
            sha256_hex,
            deduplicated: false,
        })
    }

    /// Read raw bytes from a validated vault-relative path.
    pub fn read_bytes(&self, rel_path: &str) -> CoreResult<Vec<u8>> {
        let full = self.resolve_vault_path(rel_path)?;
        Ok(fs::read(full)?)
    }

    /// Re-hash an evidence file on disk and compare against recorded BLAKE3 and SHA-256 digests.
    pub fn verify_file_integrity(
        &self,
        evidence_id: &str,
        original_filename: &str,
        rel_path: &str,
        expected_blake3: &str,
        expected_sha256: &str,
    ) -> IntegrityCheckItem {
        let full = match self.resolve_vault_path(rel_path) {
            Ok(p) => p,
            Err(err) => {
                return IntegrityCheckItem {
                    evidence_id: evidence_id.to_string(),
                    original_filename: original_filename.to_string(),
                    ok: false,
                    expected_blake3: expected_blake3.to_string(),
                    actual_blake3: None,
                    expected_sha256: expected_sha256.to_string(),
                    actual_sha256: None,
                    detail: format!("file resolution failed: {err}"),
                };
            }
        };

        let mut file = match File::open(&full) {
            Ok(f) => f,
            Err(err) => {
                return IntegrityCheckItem {
                    evidence_id: evidence_id.to_string(),
                    original_filename: original_filename.to_string(),
                    ok: false,
                    expected_blake3: expected_blake3.to_string(),
                    actual_blake3: None,
                    expected_sha256: expected_sha256.to_string(),
                    actual_sha256: None,
                    detail: format!("cannot open vault file: {err}"),
                };
            }
        };

        let mut b3_hasher = blake3::Hasher::new();
        let mut sha_hasher = Sha256::new();
        let mut buf = vec![0_u8; HASH_CHUNK_BYTES];
        loop {
            match file.read(&mut buf) {
                Ok(0) => break,
                Ok(n) => {
                    b3_hasher.update(&buf[..n]);
                    sha_hasher.update(&buf[..n]);
                }
                Err(err) => {
                    return IntegrityCheckItem {
                        evidence_id: evidence_id.to_string(),
                        original_filename: original_filename.to_string(),
                        ok: false,
                        expected_blake3: expected_blake3.to_string(),
                        actual_blake3: None,
                        expected_sha256: expected_sha256.to_string(),
                        actual_sha256: None,
                        detail: format!("read error while hashing: {err}"),
                    };
                }
            }
        }

        let actual_b3 = b3_hasher.finalize().to_hex().to_string();
        let actual_sha = hex::encode(sha_hasher.finalize());
        let ok = actual_b3 == expected_blake3 && actual_sha == expected_sha256;
        let detail = if ok {
            "BLAKE3 and SHA-256 verified against sealed original".to_string()
        } else {
            "digest mismatch detected — possible tampering or storage corruption".to_string()
        };

        IntegrityCheckItem {
            evidence_id: evidence_id.to_string(),
            original_filename: original_filename.to_string(),
            ok,
            expected_blake3: expected_blake3.to_string(),
            actual_blake3: Some(actual_b3),
            expected_sha256: expected_sha256.to_string(),
            actual_sha256: Some(actual_sha),
            detail,
        }
    }
}
