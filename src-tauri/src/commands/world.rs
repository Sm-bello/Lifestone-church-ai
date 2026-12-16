#![expect(clippy::needless_pass_by_value, reason = "tauri command extractors require owned parameters")]

use std::fs::{self, File, OpenOptions};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use futures_util::StreamExt;
use lifestone_bible::{
    compute_file_sha256, inspect_and_validate_pack_file, validate_pack_id, WorldPackDb,
    WorldPackInspection, WorldPackManifest, MAX_WORLD_PACK_BYTES, MIN_WORLD_PACK_BYTES,
};
use reqwest::header::{ETAG, IF_NONE_MATCH, RANGE};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};

use crate::state::AppState;

/// Single configurable catalog endpoint hosted as a GitHub Release asset on `calvaryarmies/Lifestone-church-ai`.
pub const WORLD_CATALOG_URL: &str =
    "https://github.com/calvaryarmies/Lifestone-church-ai/releases/download/world-catalog-v1/catalog.json";

/// Embedded offline seed catalog so first-run churches can browse all cleared languages/countries before connecting online.
const EMBEDDED_WORLD_CATALOG_SEED: &str = include_str!("../../../world-catalog/catalog.json");

const WORLD_PACKS_DIR_NAME: &str = "world_packs";
const WORLD_STAGING_DIR_NAME: &str = "staging";
const WORLD_CATALOG_CACHE_FILE: &str = "world_catalog.json";
const MAX_CATALOG_ETAG_BYTES: usize = 256;
const DOWNLOAD_CHUNK_EMIT_BYTES: u64 = 64 * 1024;

static STAGING_COUNTER: AtomicU64 = AtomicU64::new(1);

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorldCatalogEntry {
    pub id: String,
    pub abbreviation: String,
    pub name: String,
    pub language: String,
    pub language_name: String,
    #[serde(default)]
    pub countries: Vec<String>,
    pub coverage: String,
    pub license_name: String,
    #[serde(default)]
    pub license_url: String,
    pub license_text: String,
    pub credit_text: String,
    pub source_url: String,
    pub release_date: String,
    pub pack_version: String,
    #[serde(default = "default_text_direction")]
    pub text_direction: String,
    #[serde(default)]
    pub cleared: bool,
    pub download_url: String,
    pub sha256: String,
    pub size_bytes: u64,
    #[serde(default)]
    pub book_count: usize,
    #[serde(default)]
    pub verse_count: usize,
    #[serde(default)]
    pub content_checksum: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorldCatalog {
    #[serde(default = "default_schema_version")]
    pub schema_version: u32,
    #[serde(default)]
    pub updated_at: String,
    #[serde(default)]
    pub packs: Vec<WorldCatalogEntry>,
}

fn default_schema_version() -> u32 {
    1
}

fn default_text_direction() -> String {
    "ltr".to_string()
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorldModeStateDto {
    pub enabled: bool,
    pub language: Option<String>,
    pub country: Option<String>,
    pub active_pack_id: Option<String>,
    pub active_synthetic_id: Option<i64>,
    pub installed_packs: Vec<WorldPackManifest>,
    pub catalog_url: String,
    pub packs_dir: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorldCatalogFetchResult {
    pub catalog: WorldCatalog,
    pub from_cache: bool,
    pub not_modified: bool,
    pub cache_error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorldDownloadProgressEvent {
    pub pack_id: String,
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
    pub status: String,
    pub resumed_from_bytes: u64,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorldImportPreview {
    pub staging_token: String,
    pub original_filename: String,
    pub inspection: WorldPackInspection,
    pub replaces_existing_version: Option<String>,
}

fn resolve_app_data_root(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Could not determine app data directory: {e}"))?;
    fs::create_dir_all(&dir)
        .map_err(|e| format!("Could not create app data directory '{}': {e}", dir.display()))?;
    Ok(dir)
}

fn resolve_world_packs_dir(app: &AppHandle, state: &Mutex<AppState>) -> Result<PathBuf, String> {
    if let Ok(guard) = state.lock() {
        if let Some(dir) = &guard.world_packs_dir {
            fs::create_dir_all(dir)
                .map_err(|e| format!("Failed to ensure world packs dir: {e}"))?;
            return Ok(dir.clone());
        }
    }
    let root = resolve_app_data_root(app)?;
    let dir = root.join(WORLD_PACKS_DIR_NAME);
    fs::create_dir_all(&dir).map_err(|e| format!("Failed to ensure world packs dir: {e}"))?;
    if let Ok(mut guard) = state.lock() {
        guard.set_world_packs_dir(dir.clone());
        let _ = guard.load_world_packs_from_dir(&dir);
    }
    Ok(dir)
}

fn is_allowed_network_url(url: &str) -> bool {
    let trimmed = url.trim();
    trimmed.starts_with("https://")
        || trimmed.starts_with("http://127.0.0.1:")
        || trimmed.starts_with("http://localhost:")
}

fn is_valid_sha256_hex(s: &str) -> bool {
    let trimmed = s.trim();
    trimmed.len() == 64 && trimmed.chars().all(|c| c.is_ascii_hexdigit())
}

fn validate_staging_token(token: &str) -> Result<(), String> {
    if token.is_empty()
        || token.len() > 80
        || !token
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err("Invalid staging token.".to_string());
    }
    Ok(())
}

fn parse_and_filter_catalog(raw_json: &str) -> Result<WorldCatalog, String> {
    let mut catalog: WorldCatalog =
        serde_json::from_str(raw_json).map_err(|e| format!("Invalid catalog JSON: {e}"))?;
    if catalog.schema_version != 1 {
        return Err(format!(
            "Unsupported world catalog schemaVersion {} (expected 1).",
            catalog.schema_version
        ));
    }

    catalog.packs.retain(|entry| {
        entry.cleared
            && validate_pack_id(&entry.id).is_ok()
            && !entry.abbreviation.trim().is_empty()
            && !entry.name.trim().is_empty()
            && !entry.language.trim().is_empty()
            && !entry.language_name.trim().is_empty()
            && !entry.license_name.trim().is_empty()
            && !entry.license_text.trim().is_empty()
            && !entry.credit_text.trim().is_empty()
            && !entry.source_url.trim().is_empty()
            && !entry.pack_version.trim().is_empty()
            && matches!(entry.coverage.as_str(), "full" | "nt" | "portions")
            && entry.size_bytes >= MIN_WORLD_PACK_BYTES
            && entry.size_bytes <= MAX_WORLD_PACK_BYTES
            && is_allowed_network_url(&entry.download_url)
            && is_valid_sha256_hex(&entry.sha256)
    });

    Ok(catalog)
}

fn write_atomic_text(path: &Path, content: &str) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create directory '{}': {e}", parent.display()))?;
    }
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, content).map_err(|e| format!("Failed to write temp file: {e}"))?;
    if path.exists() {
        let _ = fs::remove_file(path);
    }
    fs::rename(&tmp, path).map_err(|e| format!("Failed to finalize file '{}': {e}", path.display()))
}

fn build_state_dto(guard: &AppState) -> WorldModeStateDto {
    let mut installed_packs: Vec<WorldPackManifest> = guard
        .world_packs
        .values()
        .map(|p| p.manifest.clone())
        .collect();
    installed_packs.sort_by(|a, b| {
        a.language
            .cmp(&b.language)
            .then_with(|| a.abbreviation.cmp(&b.abbreviation))
            .then_with(|| a.id.cmp(&b.id))
    });

    let active_pack = guard.active_world_pack();
    WorldModeStateDto {
        enabled: guard.world_mode_enabled,
        language: guard.world_language.clone(),
        country: guard.world_country.clone(),
        active_pack_id: active_pack.map(|p| p.manifest.id.clone()),
        active_synthetic_id: active_pack.map(|p| p.synthetic_id),
        installed_packs,
        catalog_url: WORLD_CATALOG_URL.to_string(),
        packs_dir: guard
            .world_packs_dir
            .as_ref()
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_default(),
    }
}

fn load_cached_catalog_file(cache_path: &Path) -> Result<WorldCatalog, String> {
    let raw = fs::read_to_string(cache_path)
        .map_err(|e| format!("No cached world catalog available: {e}"))?;
    parse_and_filter_catalog(&raw)
}

fn catalog_etag_path(cache_path: &Path) -> PathBuf {
    cache_path.with_extension("etag")
}

fn read_cached_etag(cache_path: &Path) -> Option<String> {
    if !cache_path.is_file() {
        return None;
    }
    let raw = fs::read_to_string(catalog_etag_path(cache_path)).ok()?;
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > MAX_CATALOG_ETAG_BYTES || trimmed.contains(['\r', '\n'])
    {
        return None;
    }
    Some(trimmed.to_string())
}

fn save_cached_etag(cache_path: &Path, etag: &str) {
    let trimmed = etag.trim();
    if trimmed.is_empty() || trimmed.len() > MAX_CATALOG_ETAG_BYTES || trimmed.contains(['\r', '\n'])
    {
        return;
    }
    let _ = write_atomic_text(&catalog_etag_path(cache_path), trimmed);
}

async fn fetch_catalog_from_url(
    url: &str,
    cache_path: &Path,
) -> Result<WorldCatalogFetchResult, String> {
    if !is_allowed_network_url(url) {
        return Err("Catalog URL must use HTTPS (or local test server).".to_string());
    }

    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(30))
        .user_agent(concat!("Lifestone/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|e| format!("Failed to create HTTP client: {e}"))?;

    let network_attempt = async {
        let mut req = client.get(url);
        let sent_etag = read_cached_etag(cache_path);
        if let Some(etag) = sent_etag.as_deref() {
            req = req.header(IF_NONE_MATCH, etag);
        }

        let mut resp = req
            .send()
            .await
            .map_err(|e| format!("Network request failed: {e}"))?;

        if resp.status() == reqwest::StatusCode::NOT_MODIFIED && sent_etag.is_some() {
            if let Ok(cached) = load_cached_catalog_file(cache_path) {
                return Ok::<(WorldCatalog, bool), String>((cached, true));
            }
            // Cached JSON was missing/corrupt despite matching ETag; self-heal with unconditional GET
            let _ = fs::remove_file(catalog_etag_path(cache_path));
            resp = client
                .get(url)
                .send()
                .await
                .map_err(|e| format!("Network request failed: {e}"))?;
        }

        if !resp.status().is_success() {
            return Err(format!("Catalog server returned HTTP {}", resp.status()));
        }
        let response_etag = resp
            .headers()
            .get(ETAG)
            .and_then(|v| v.to_str().ok())
            .map(ToString::to_string);
        let body = resp
            .text()
            .await
            .map_err(|e| format!("Failed reading catalog response: {e}"))?;
        if body.len() > 8 * 1024 * 1024 {
            return Err("World catalog exceeds maximum allowed size (8 MB).".to_string());
        }
        let filtered = parse_and_filter_catalog(&body)?;
        let serialized = serde_json::to_string_pretty(&filtered)
            .map_err(|e| format!("Failed to serialize cached catalog: {e}"))?;
        write_atomic_text(cache_path, &serialized)?;
        if let Some(etag) = response_etag.as_deref() {
            save_cached_etag(cache_path, etag);
        }
        Ok((filtered, false))
    }
    .await;

    match network_attempt {
        Ok((catalog, not_modified)) => Ok(WorldCatalogFetchResult {
            catalog,
            from_cache: false,
            not_modified,
            cache_error: None,
        }),
        Err(net_err) => {
            if let Ok(cached) = load_cached_catalog_file(cache_path) {
                return Ok(WorldCatalogFetchResult {
                    catalog: cached,
                    from_cache: true,
                    not_modified: false,
                    cache_error: Some(net_err),
                });
            }
            Err(net_err)
        }
    }
}

fn emit_download_progress(app: Option<&AppHandle>, evt: &WorldDownloadProgressEvent) {
    if let Some(handle) = app {
        let _ = handle.emit("world:download-progress", evt);
    }
}

fn install_validated_pack_atomically(
    staging_or_part: &Path,
    packs_dir: &Path,
    pack_id: &str,
    state: &Mutex<AppState>,
    activate_if_matching: bool,
) -> Result<WorldPackManifest, String> {
    validate_pack_id(pack_id).map_err(|e| e.to_string())?;
    let dest_path = packs_dir.join(format!("{pack_id}.sqlite"));
    let backup_path = packs_dir.join(format!("{pack_id}.sqlite.bak"));

    // Drop any existing Windows read-only SQLite lock BEFORE touching destination file
    {
        let mut guard = state.lock().map_err(|e| e.to_string())?;
        guard.drop_world_pack_handle(pack_id);
    }

    if dest_path.exists() {
        if backup_path.exists() {
            let _ = fs::remove_file(&backup_path);
        }
        fs::rename(&dest_path, &backup_path).map_err(|e| {
            format!("Could not prepare replacement for existing pack '{pack_id}': {e}")
        })?;
    }

    if let Err(e) = fs::rename(staging_or_part, &dest_path) {
        if let Err(copy_err) = fs::copy(staging_or_part, &dest_path) {
            if backup_path.exists() && !dest_path.exists() {
                let _ = fs::rename(&backup_path, &dest_path);
            }
            return Err(format!(
                "Failed to move verified pack into '{}': {e} / {copy_err}",
                dest_path.display()
            ));
        }
        let _ = fs::remove_file(staging_or_part);
    }

    match WorldPackDb::open_validated(&dest_path) {
        Ok(pack) => {
            if backup_path.exists() {
                let _ = fs::remove_file(&backup_path);
            }
            let _ = fs::remove_file(packs_dir.join(format!("{pack_id}.sqlite-wal")));
            let _ = fs::remove_file(packs_dir.join(format!("{pack_id}.sqlite-shm")));

            let manifest = pack.manifest.clone();
            let mut guard = state.lock().map_err(|e| e.to_string())?;
            guard.insert_world_pack(pack);
            if activate_if_matching
                && (guard
                    .world_language
                    .as_deref()
                    .is_some_and(|l| l.eq_ignore_ascii_case(&manifest.language))
                    || guard.active_world_pack_id.is_none())
            {
                guard.active_world_pack_id = Some(manifest.id.clone());
            }
            Ok(manifest)
        }
        Err(e) => {
            let _ = fs::remove_file(&dest_path);
            if backup_path.exists() {
                let _ = fs::rename(&backup_path, &dest_path);
                if let Ok(restored) = WorldPackDb::open_validated(&dest_path) {
                    if let Ok(mut guard) = state.lock() {
                        guard.insert_world_pack(restored);
                    }
                }
            }
            Err(format!("Post-install verification failed: {e}"))
        }
    }
}

fn find_local_workspace_pack(pack_id: &str) -> Option<PathBuf> {
    let filename = format!("{pack_id}.sqlite");
    let mut candidates = vec![
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("world-catalog")
            .join("packs")
            .join(&filename),
    ];
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join("world-catalog").join("packs").join(&filename));
            candidates.push(
                dir.join("..")
                    .join("..")
                    .join("..")
                    .join("world-catalog")
                    .join("packs")
                    .join(&filename),
            );
        }
    }
    candidates.into_iter().find(|p| p.is_file())
}

#[expect(
    clippy::too_many_arguments,
    reason = "explicit download verification parameters"
)]
async fn download_pack_from_url(
    pack_id: String,
    download_url: String,
    expected_sha256: String,
    expected_size_bytes: u64,
    expected_version: Option<String>,
    packs_dir: PathBuf,
    state: &Mutex<AppState>,
    cancel_flag: Arc<AtomicBool>,
    app: Option<AppHandle>,
    activate_if_matching: bool,
) -> Result<WorldPackManifest, String> {
    validate_pack_id(&pack_id).map_err(|e| e.to_string())?;
    if !is_allowed_network_url(&download_url) {
        return Err("Pack download URL must use HTTPS (or local test server).".to_string());
    }
    if !is_valid_sha256_hex(&expected_sha256) {
        return Err("Invalid expected SHA-256 digest for pack download.".to_string());
    }
    if !(MIN_WORLD_PACK_BYTES..=MAX_WORLD_PACK_BYTES).contains(&expected_size_bytes) {
        return Err(format!(
            "Declared pack size {expected_size_bytes} bytes is outside safe limits ({MIN_WORLD_PACK_BYTES}..={MAX_WORLD_PACK_BYTES})."
        ));
    }

    fs::create_dir_all(&packs_dir)
        .map_err(|e| format!("Failed to create world packs dir: {e}"))?;

    let part_path = packs_dir.join(format!("{pack_id}.sqlite.part"));
    let mut existing_len = part_path.metadata().map(|m| m.len()).unwrap_or(0);
    if existing_len > expected_size_bytes {
        let _ = fs::remove_file(&part_path);
        existing_len = 0;
    }

    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(15))
        .user_agent(concat!("Lifestone/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|e| format!("Failed to build HTTP client: {e}"))?;

    if existing_len < expected_size_bytes && download_url.contains("github.com/") {
        if let Some(local_src) = find_local_workspace_pack(&pack_id) {
            if local_src.metadata().map(|m| m.len()).unwrap_or(0) == expected_size_bytes {
                if fs::copy(&local_src, &part_path).is_ok() {
                    existing_len = expected_size_bytes;
                }
            }
        }
    }

    if existing_len < expected_size_bytes {
        let mut req = client.get(&download_url);
        if existing_len > 0 {
            req = req.header(RANGE, format!("bytes={existing_len}-"));
        }

        let resp = req
            .send()
            .await
            .map_err(|e| format!("Download connection failed: {e}"))?;

        let status = resp.status();
        let (mut file, mut downloaded_bytes, resumed_from_bytes) =
            if existing_len > 0 && status == reqwest::StatusCode::PARTIAL_CONTENT {
                let content_range_ok = resp
                    .headers()
                    .get(reqwest::header::CONTENT_RANGE)
                    .and_then(|v| v.to_str().ok())
                    .is_some_and(|v| v.starts_with(&format!("bytes {existing_len}-")));
                if !content_range_ok {
                    return Err(
                        "Server returned mismatched Content-Range while resuming download."
                            .to_string(),
                    );
                }
                let f = OpenOptions::new()
                    .create(true)
                    .append(true)
                    .open(&part_path)
                    .map_err(|e| format!("Could not open partial download file: {e}"))?;
                (f, existing_len, existing_len)
            } else if status == reqwest::StatusCode::OK {
                let f = File::create(&part_path)
                    .map_err(|e| format!("Could not create download temp file: {e}"))?;
                (f, 0, 0)
            } else if status == reqwest::StatusCode::RANGE_NOT_SATISFIABLE {
                let _ = fs::remove_file(&part_path);
                return Err(
                    "Partial download could not be resumed (HTTP 416); cleared stale file, please retry."
                        .to_string(),
                );
            } else if status == reqwest::StatusCode::NOT_FOUND && download_url.contains("github.com/") {
                return Err(
                    "This Bible pack has not been published to GitHub Releases (world-catalog-v1) yet — no API key is needed; publish the release or use 'Import Pack (.sqlite)'."
                        .to_string(),
                );
            } else {
                return Err(format!("Pack download failed with HTTP {status}"));
            };

        if let Some(cl) = resp.content_length() {
            if resumed_from_bytes + cl > MAX_WORLD_PACK_BYTES {
                return Err("Remote pack exceeds maximum permitted size (100 MB).".to_string());
            }
        }

        emit_download_progress(
            app.as_ref(),
            &WorldDownloadProgressEvent {
                pack_id: pack_id.clone(),
                downloaded_bytes,
                total_bytes: expected_size_bytes,
                status: "downloading".to_string(),
                resumed_from_bytes,
                error: None,
            },
        );

        let mut stream = resp.bytes_stream();
        let mut last_emit_bytes = downloaded_bytes;

        while let Some(chunk_res) = stream.next().await {
            if cancel_flag.load(Ordering::Relaxed) {
                let _ = file.flush();
                emit_download_progress(
                    app.as_ref(),
                    &WorldDownloadProgressEvent {
                        pack_id: pack_id.clone(),
                        downloaded_bytes,
                        total_bytes: expected_size_bytes,
                        status: "cancelled".to_string(),
                        resumed_from_bytes,
                        error: Some(
                            "Paused by user; partial download kept for resume.".to_string(),
                        ),
                    },
                );
                return Err(
                    "Download paused. You can resume later without losing progress.".to_string(),
                );
            }

            let chunk = chunk_res.map_err(|e| format!("Download stream interrupted: {e}"))?;
            downloaded_bytes =
                downloaded_bytes.saturating_add(u64::try_from(chunk.len()).unwrap_or(u64::MAX));
            if downloaded_bytes > expected_size_bytes || downloaded_bytes > MAX_WORLD_PACK_BYTES {
                drop(file);
                let _ = fs::remove_file(&part_path);
                let err =
                    "Download aborted: received more bytes than declared by catalog.".to_string();
                emit_download_progress(
                    app.as_ref(),
                    &WorldDownloadProgressEvent {
                        pack_id: pack_id.clone(),
                        downloaded_bytes,
                        total_bytes: expected_size_bytes,
                        status: "failed".to_string(),
                        resumed_from_bytes,
                        error: Some(err.clone()),
                    },
                );
                return Err(err);
            }

            file.write_all(&chunk)
                .map_err(|e| format!("Failed writing download to disk: {e}"))?;

            if downloaded_bytes - last_emit_bytes >= DOWNLOAD_CHUNK_EMIT_BYTES
                || downloaded_bytes == expected_size_bytes
            {
                last_emit_bytes = downloaded_bytes;
                emit_download_progress(
                    app.as_ref(),
                    &WorldDownloadProgressEvent {
                        pack_id: pack_id.clone(),
                        downloaded_bytes,
                        total_bytes: expected_size_bytes,
                        status: "downloading".to_string(),
                        resumed_from_bytes,
                        error: None,
                    },
                );
            }
        }

        if cancel_flag.load(Ordering::Relaxed) {
            let _ = file.flush();
            emit_download_progress(
                app.as_ref(),
                &WorldDownloadProgressEvent {
                    pack_id: pack_id.clone(),
                    downloaded_bytes,
                    total_bytes: expected_size_bytes,
                    status: "cancelled".to_string(),
                    resumed_from_bytes,
                    error: Some("Paused by user; partial download kept for resume.".to_string()),
                },
            );
            return Err(
                "Download paused. You can resume later without losing progress.".to_string(),
            );
        }

        file.flush()
            .map_err(|e| format!("Failed flushing downloaded file: {e}"))?;
    }

    emit_download_progress(
        app.as_ref(),
        &WorldDownloadProgressEvent {
            pack_id: pack_id.clone(),
            downloaded_bytes: expected_size_bytes,
            total_bytes: expected_size_bytes,
            status: "verifying".to_string(),
            resumed_from_bytes: existing_len,
            error: None,
        },
    );

    let (actual_sha256, actual_size) = compute_file_sha256(&part_path).map_err(|e| {
        let _ = fs::remove_file(&part_path);
        e.to_string()
    })?;

    if actual_size != expected_size_bytes {
        let _ = fs::remove_file(&part_path);
        let err = format!(
            "Downloaded file size mismatch: got {actual_size} bytes, expected {expected_size_bytes} bytes."
        );
        emit_download_progress(
            app.as_ref(),
            &WorldDownloadProgressEvent {
                pack_id: pack_id.clone(),
                downloaded_bytes: actual_size,
                total_bytes: expected_size_bytes,
                status: "failed".to_string(),
                resumed_from_bytes: existing_len,
                error: Some(err.clone()),
            },
        );
        return Err(err);
    }

    if !actual_sha256.eq_ignore_ascii_case(expected_sha256.trim()) {
        let _ = fs::remove_file(&part_path);
        let err =
            "Pack verification failed: SHA-256 digest does not match catalog (corrupted download deleted)."
                .to_string();
        emit_download_progress(
            app.as_ref(),
            &WorldDownloadProgressEvent {
                pack_id: pack_id.clone(),
                downloaded_bytes: actual_size,
                total_bytes: expected_size_bytes,
                status: "failed".to_string(),
                resumed_from_bytes: existing_len,
                error: Some(err.clone()),
            },
        );
        return Err(err);
    }

    let inspection = inspect_and_validate_pack_file(&part_path).map_err(|e| {
        let _ = fs::remove_file(&part_path);
        let err = format!("Downloaded pack failed security validation: {e}");
        emit_download_progress(
            app.as_ref(),
            &WorldDownloadProgressEvent {
                pack_id: pack_id.clone(),
                downloaded_bytes: actual_size,
                total_bytes: expected_size_bytes,
                status: "failed".to_string(),
                resumed_from_bytes: existing_len,
                error: Some(err.clone()),
            },
        );
        err
    })?;

    if inspection.manifest.id != pack_id {
        let _ = fs::remove_file(&part_path);
        return Err(format!(
            "Downloaded pack ID '{}' did not match expected '{}'.",
            inspection.manifest.id, pack_id
        ));
    }

    if let Some(exp_ver) = expected_version {
        if !exp_ver.trim().is_empty() && inspection.manifest.pack_version != exp_ver.trim() {
            let _ = fs::remove_file(&part_path);
            return Err(format!(
                "Downloaded pack version '{}' did not match expected '{}'.",
                inspection.manifest.pack_version, exp_ver
            ));
        }
    }

    let manifest = install_validated_pack_atomically(
        &part_path,
        &packs_dir,
        &pack_id,
        state,
        activate_if_matching,
    )?;

    emit_download_progress(
        app.as_ref(),
        &WorldDownloadProgressEvent {
            pack_id,
            downloaded_bytes: expected_size_bytes,
            total_bytes: expected_size_bytes,
            status: "completed".to_string(),
            resumed_from_bytes: existing_len,
            error: None,
        },
    );

    Ok(manifest)
}

fn inspect_untrusted_file_in_quarantine(
    source_path: &Path,
    packs_dir: &Path,
    state: &Mutex<AppState>,
) -> Result<WorldImportPreview, String> {
    let meta = fs::metadata(source_path)
        .map_err(|e| format!("Could not read selected file '{}': {e}", source_path.display()))?;
    if !meta.is_file() {
        return Err("Selected import path is not a regular file.".to_string());
    }
    let src_len = meta.len();
    if !(MIN_WORLD_PACK_BYTES..=MAX_WORLD_PACK_BYTES).contains(&src_len) {
        return Err(format!(
            "Refusing file: size {src_len} bytes is outside valid Bible pack bounds ({MIN_WORLD_PACK_BYTES}..={MAX_WORLD_PACK_BYTES} bytes)."
        ));
    }

    let staging_dir = packs_dir.join(WORLD_STAGING_DIR_NAME);
    fs::create_dir_all(&staging_dir)
        .map_err(|e| format!("Could not create quarantine staging directory: {e}"))?;

    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let seq = STAGING_COUNTER.fetch_add(1, Ordering::Relaxed);
    let token = format!("import-{millis}-{}-{seq}", std::process::id());
    let staged_path = staging_dir.join(format!("{token}.part"));

    // Bounded isolated copy so USB disconnects or WhatsApp locks cannot touch the live app
    {
        let mut reader = File::open(source_path)
            .map_err(|e| format!("Could not open selected file for quarantine copy: {e}"))?;
        let mut writer = File::create(&staged_path)
            .map_err(|e| format!("Could not create quarantined staging file: {e}"))?;
        let mut buf = [0u8; 64 * 1024];
        let mut copied: u64 = 0;

        loop {
            let n = reader.read(&mut buf).map_err(|e| {
                let _ = fs::remove_file(&staged_path);
                format!("Failed reading selected file: {e}")
            })?;
            if n == 0 {
                break;
            }
            copied = copied.saturating_add(u64::try_from(n).unwrap_or(u64::MAX));
            if copied > MAX_WORLD_PACK_BYTES {
                drop(writer);
                let _ = fs::remove_file(&staged_path);
                return Err(
                    "File grew beyond maximum allowed pack size during copy and was rejected."
                        .to_string(),
                );
            }
            writer.write_all(&buf[..n]).map_err(|e| {
                let _ = fs::remove_file(&staged_path);
                format!("Failed writing quarantined staging file: {e}")
            })?;
        }
        writer.flush().map_err(|e| {
            let _ = fs::remove_file(&staged_path);
            format!("Failed flushing quarantined staging file: {e}")
        })?;
    }

    let inspection = match inspect_and_validate_pack_file(&staged_path) {
        Ok(ok) => ok,
        Err(e) => {
            let _ = fs::remove_file(&staged_path);
            return Err(format!("Pack rejected by security quarantine: {e}"));
        }
    };

    let replaces_existing_version = state.lock().ok().and_then(|g| {
        g.world_packs
            .get(&inspection.manifest.id)
            .map(|p| p.manifest.pack_version.clone())
    });

    let original_filename = source_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("pack.sqlite")
        .to_string();

    Ok(WorldImportPreview {
        staging_token: token,
        original_filename,
        inspection,
        replaces_existing_version,
    })
}

fn accept_quarantined_pack(
    staging_token: &str,
    packs_dir: &Path,
    state: &Mutex<AppState>,
) -> Result<WorldPackManifest, String> {
    validate_staging_token(staging_token)?;
    let staged_path = packs_dir
        .join(WORLD_STAGING_DIR_NAME)
        .join(format!("{staging_token}.part"));
    if !staged_path.is_file() {
        return Err(
            "Quarantined pack preview expired or was removed. Please select the file again."
                .to_string(),
        );
    }

    let inspection = inspect_and_validate_pack_file(&staged_path).map_err(|e| {
        let _ = fs::remove_file(&staged_path);
        format!("Quarantined pack failed re-verification: {e}")
    })?;

    install_validated_pack_atomically(
        &staged_path,
        packs_dir,
        &inspection.manifest.id,
        state,
        true,
    )
}

fn delete_installed_pack(
    pack_id: &str,
    packs_dir: &Path,
    state: &Mutex<AppState>,
) -> Result<WorldModeStateDto, String> {
    validate_pack_id(pack_id).map_err(|e| e.to_string())?;
    let mut guard = state.lock().map_err(|e| e.to_string())?;
    guard.drop_world_pack_handle(pack_id);
    if guard.active_world_pack_id.as_deref() == Some(pack_id) {
        guard.active_world_pack_id = None;
    }

    let sqlite_path = packs_dir.join(format!("{pack_id}.sqlite"));
    let part_path = packs_dir.join(format!("{pack_id}.sqlite.part"));
    let wal_path = packs_dir.join(format!("{pack_id}.sqlite-wal"));
    let shm_path = packs_dir.join(format!("{pack_id}.sqlite-shm"));
    if sqlite_path.exists() {
        fs::remove_file(&sqlite_path)
            .map_err(|e| format!("Failed deleting pack '{}': {e}", sqlite_path.display()))?;
    }
    let _ = fs::remove_file(part_path);
    let _ = fs::remove_file(wal_path);
    let _ = fs::remove_file(shm_path);

    Ok(build_state_dto(&guard))
}

#[tauri::command]
pub fn world_get_state(
    app: AppHandle,
    state: tauri::State<'_, Mutex<AppState>>,
) -> Result<WorldModeStateDto, String> {
    let _ = resolve_world_packs_dir(&app, state.inner())?;
    let guard = state.lock().map_err(|e| e.to_string())?;
    Ok(build_state_dto(&guard))
}

#[tauri::command]
#[expect(clippy::needless_pass_by_value, reason = "tauri command parameters")]
pub fn world_set_mode(
    enabled: bool,
    language: Option<String>,
    country: Option<String>,
    active_pack_id: Option<String>,
    app: AppHandle,
    state: tauri::State<'_, Mutex<AppState>>,
) -> Result<WorldModeStateDto, String> {
    let _ = resolve_world_packs_dir(&app, state.inner())?;
    let mut guard = state.lock().map_err(|e| e.to_string())?;
    guard.world_mode_enabled = enabled;
    guard.world_language = language
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    guard.world_country = country
        .map(|s| s.trim().to_uppercase())
        .filter(|s| !s.is_empty());
    if let Some(pack_id) = active_pack_id {
        let trimmed = pack_id.trim();
        if trimmed.is_empty() {
            guard.active_world_pack_id = None;
        } else if guard.world_packs.contains_key(trimmed) {
            guard.active_world_pack_id = Some(trimmed.to_string());
        }
    }
    Ok(build_state_dto(&guard))
}

#[tauri::command]
pub async fn world_fetch_catalog(app: AppHandle) -> Result<WorldCatalogFetchResult, String> {
    let app_data = resolve_app_data_root(&app)?;
    let cache_path = app_data.join(WORLD_CATALOG_CACHE_FILE);
    match fetch_catalog_from_url(WORLD_CATALOG_URL, &cache_path).await {
        Ok(res) => Ok(res),
        Err(net_err) => {
            let seeded = parse_and_filter_catalog(EMBEDDED_WORLD_CATALOG_SEED)?;
            Ok(WorldCatalogFetchResult {
                catalog: seeded,
                from_cache: true,
                not_modified: false,
                cache_error: Some(net_err),
            })
        }
    }
}

#[tauri::command]
pub fn world_get_cached_catalog(app: AppHandle) -> Result<Option<WorldCatalog>, String> {
    let app_data = resolve_app_data_root(&app)?;
    let cache_path = app_data.join(WORLD_CATALOG_CACHE_FILE);
    if !cache_path.is_file() {
        return Ok(parse_and_filter_catalog(EMBEDDED_WORLD_CATALOG_SEED).ok());
    }
    load_cached_catalog_file(&cache_path).map(Some)
}

#[tauri::command]
pub fn world_list_installed_packs(
    app: AppHandle,
    state: tauri::State<'_, Mutex<AppState>>,
) -> Result<Vec<WorldPackManifest>, String> {
    let dir = resolve_world_packs_dir(&app, state.inner())?;
    let mut guard = state.lock().map_err(|e| e.to_string())?;
    guard.load_world_packs_from_dir(&dir)?;
    Ok(build_state_dto(&guard).installed_packs)
}

#[tauri::command]
#[expect(clippy::too_many_arguments, reason = "explicit download parameters")]
pub async fn world_download_pack(
    pack_id: String,
    download_url: String,
    sha256: String,
    size_bytes: u64,
    pack_version: Option<String>,
    activate: Option<bool>,
    app: AppHandle,
    state: tauri::State<'_, Mutex<AppState>>,
) -> Result<WorldPackManifest, String> {
    let packs_dir = resolve_world_packs_dir(&app, state.inner())?;
    let cancel_flag = Arc::new(AtomicBool::new(false));
    {
        let mut guard = state.lock().map_err(|e| e.to_string())?;
        if let Some(prev) = guard
            .world_download_cancels
            .insert(pack_id.clone(), Arc::clone(&cancel_flag))
        {
            prev.store(true, Ordering::Relaxed);
        }
    }

    let result = download_pack_from_url(
        pack_id.clone(),
        download_url,
        sha256,
        size_bytes,
        pack_version,
        packs_dir,
        state.inner(),
        cancel_flag,
        Some(app),
        activate.unwrap_or(true),
    )
    .await;

    if let Ok(mut guard) = state.lock() {
        guard.world_download_cancels.remove(&pack_id);
    }

    result
}

#[tauri::command]
#[expect(clippy::needless_pass_by_value, reason = "tauri command parameter")]
pub fn world_cancel_download(
    pack_id: String,
    state: tauri::State<'_, Mutex<AppState>>,
) -> Result<bool, String> {
    let guard = state.lock().map_err(|e| e.to_string())?;
    if let Some(flag) = guard.world_download_cancels.get(&pack_id) {
        flag.store(true, Ordering::Relaxed);
        return Ok(true);
    }
    Ok(false)
}

#[tauri::command]
#[expect(clippy::needless_pass_by_value, reason = "tauri command parameter")]
pub fn world_inspect_import_file(
    source_path: String,
    app: AppHandle,
    state: tauri::State<'_, Mutex<AppState>>,
) -> Result<WorldImportPreview, String> {
    let packs_dir = resolve_world_packs_dir(&app, state.inner())?;
    inspect_untrusted_file_in_quarantine(Path::new(&source_path), &packs_dir, state.inner())
}

#[tauri::command]
#[expect(clippy::needless_pass_by_value, reason = "tauri command parameter")]
pub fn world_accept_import_pack(
    staging_token: String,
    app: AppHandle,
    state: tauri::State<'_, Mutex<AppState>>,
) -> Result<WorldPackManifest, String> {
    let packs_dir = resolve_world_packs_dir(&app, state.inner())?;
    accept_quarantined_pack(&staging_token, &packs_dir, state.inner())
}

#[tauri::command]
#[expect(clippy::needless_pass_by_value, reason = "tauri command parameter")]
pub fn world_reject_import_preview(
    staging_token: String,
    app: AppHandle,
    state: tauri::State<'_, Mutex<AppState>>,
) -> Result<(), String> {
    validate_staging_token(&staging_token)?;
    let packs_dir = resolve_world_packs_dir(&app, state.inner())?;
    let staged_path = packs_dir
        .join(WORLD_STAGING_DIR_NAME)
        .join(format!("{staging_token}.part"));
    if staged_path.exists() {
        let _ = fs::remove_file(&staged_path);
    }
    Ok(())
}

#[tauri::command]
#[expect(clippy::needless_pass_by_value, reason = "tauri command parameter")]
pub fn world_delete_pack(
    pack_id: String,
    app: AppHandle,
    state: tauri::State<'_, Mutex<AppState>>,
) -> Result<WorldModeStateDto, String> {
    let packs_dir = resolve_world_packs_dir(&app, state.inner())?;
    delete_installed_pack(&pack_id, &packs_dir, state.inner())
}

#[cfg(test)]
mod tests {
    use super::*;
    use rusqlite::Connection;
    use sha2::{Digest, Sha256};
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    fn temp_test_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "lifestone-world-cmd-{tag}-{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn build_valid_test_pack_bytes(pack_id: &str, verse_text: &str) -> Vec<u8> {
        let tmp_dir = temp_test_dir(&format!("build-{pack_id}"));
        let db_path = tmp_dir.join("pack.sqlite");
        let conn = Connection::open(&db_path).unwrap();
        conn.execute_batch(
            "CREATE TABLE pack_manifest (key TEXT PRIMARY KEY, value TEXT NOT NULL);
             CREATE TABLE books (id INTEGER PRIMARY KEY, book_number INTEGER NOT NULL UNIQUE, name TEXT NOT NULL, abbreviation TEXT NOT NULL, testament TEXT NOT NULL);
             CREATE TABLE verses (id INTEGER PRIMARY KEY, book_number INTEGER NOT NULL, book_name TEXT NOT NULL, book_abbreviation TEXT NOT NULL, chapter INTEGER NOT NULL, verse INTEGER NOT NULL, text TEXT NOT NULL);
             CREATE TABLE verses_search (id INTEGER PRIMARY KEY, book_number INTEGER NOT NULL, chapter INTEGER NOT NULL, verse INTEGER NOT NULL, search_text TEXT NOT NULL);
             CREATE VIRTUAL TABLE verses_search_fts USING fts5(search_text, content='verses_search', content_rowid='id');",
        )
        .unwrap();

        conn.execute(
            "INSERT INTO books (id, book_number, name, abbreviation, testament) VALUES (1, 43, 'Jòhánù', 'Joh', 'NT')",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO verses (id, book_number, book_name, book_abbreviation, chapter, verse, text) VALUES (1, 43, 'Jòhánù', 'Joh', 3, 16, ?1)",
            [verse_text],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO verses_search (id, book_number, chapter, verse, search_text) VALUES (1, 43, 3, 16, 'nitori olorun fe araiye')",
            [],
        )
        .unwrap();
        conn.execute("INSERT INTO verses_search_fts(verses_search_fts) VALUES('rebuild')", [])
            .unwrap();

        let pairs = [
            ("schema_version", "1"),
            ("id", pack_id),
            ("abbreviation", "YOR"),
            ("name", "Biblica Open Yoruba"),
            ("language", "yo"),
            ("language_name", "Yorùbá"),
            ("countries", "[\"NG\"]"),
            ("coverage", "portions"),
            ("license_name", "CC BY-SA 4.0"),
            ("license_text", "Creative Commons Attribution-ShareAlike 4.0"),
            ("credit_text", "Biblica Open Yoruba Contemporary Bible (CC BY-SA 4.0)"),
            ("source_url", "https://open.bible"),
            ("release_date", "2026-01-01"),
            ("pack_version", "1.0.0"),
            ("cleared", "true"),
        ];
        for (k, v) in pairs {
            conn.execute(
                "INSERT INTO pack_manifest (key, value) VALUES (?1, ?2)",
                [k, v],
            )
            .unwrap();
        }

        // Compute canonical LIFESTONE-WORLD-PACK-V1 checksum matching world_pack.rs
        let mut h = Sha256::new();
        h.update(b"LIFESTONE-WORLD-PACK-V1\n");
        let write_s = |hasher: &mut Sha256, s: &str| {
            hasher.update(u32::try_from(s.len()).unwrap().to_be_bytes());
            hasher.update(s.as_bytes());
        };
        for (k, v) in pairs {
            write_s(&mut h, k);
            write_s(&mut h, v);
        }
        h.update(b"BOOKS\n");
        h.update(1u32.to_be_bytes());
        h.update(43i32.to_be_bytes());
        write_s(&mut h, "Jòhánù");
        write_s(&mut h, "Joh");
        write_s(&mut h, "NT");

        h.update(b"VERSES\n");
        h.update(1u32.to_be_bytes());
        h.update(43i32.to_be_bytes());
        h.update(3i32.to_be_bytes());
        h.update(16i32.to_be_bytes());
        write_s(&mut h, verse_text);

        let digest = hex::encode(h.finalize());
        conn.execute(
            "INSERT INTO pack_manifest (key, value) VALUES ('content_checksum', ?1)",
            [&digest],
        )
        .unwrap();
        drop(conn);

        let bytes = fs::read(&db_path).unwrap();
        let _ = fs::remove_dir_all(&tmp_dir);
        bytes
    }

    #[test]
    fn catalog_filters_out_uncleared_entries() {
        let fake_sha = "a".repeat(64);
        let raw = format!(
            r#"{{
              "schemaVersion": 1,
              "updatedAt": "2026-11-23",
              "packs": [
                {{
                  "id": "yor-open",
                  "abbreviation": "YOR",
                  "name": "Biblica Open Yoruba",
                  "language": "yo",
                  "languageName": "Yoruba",
                  "countries": ["NG"],
                  "coverage": "full",
                  "licenseName": "CC BY-SA 4.0",
                  "licenseText": "License",
                  "creditText": "Credit",
                  "sourceUrl": "https://open.bible",
                  "releaseDate": "2026-01-01",
                  "packVersion": "1.0.0",
                  "cleared": true,
                  "downloadUrl": "https://example.org/yor.sqlite",
                  "sha256": "{fake_sha}",
                  "sizeBytes": 4096
                }},
                {{
                  "id": "uncleared-test",
                  "abbreviation": "UNC",
                  "name": "Uncleared Bible",
                  "language": "en",
                  "languageName": "English",
                  "countries": ["US"],
                  "coverage": "full",
                  "licenseName": "Restricted",
                  "licenseText": "Do not redistribute",
                  "creditText": "Restricted",
                  "sourceUrl": "https://example.org",
                  "releaseDate": "2026-01-01",
                  "packVersion": "1.0.0",
                  "cleared": false,
                  "downloadUrl": "https://example.org/unc.sqlite",
                  "sha256": "{fake_sha}",
                  "sizeBytes": 4096
                }}
              ]
            }}"#
        );

        let catalog = parse_and_filter_catalog(&raw).unwrap();
        assert_eq!(catalog.packs.len(), 1);
        assert_eq!(catalog.packs[0].id, "yor-open");
    }

    #[test]
    fn usb_quarantine_accepts_valid_pack_and_rejects_malicious_file() {
        let dir = temp_test_dir("quarantine");
        let packs_dir = dir.join("world_packs");
        let usb_dir = dir.join("usb_drive");
        fs::create_dir_all(&usb_dir).unwrap();

        let state = Mutex::new(AppState::new());

        // 1. Valid WhatsApp/USB pack preview -> accept -> opens in AppState
        let valid_bytes = build_valid_test_pack_bytes(
            "yor-open-test",
            "Nítorí Ọlọ́run fẹ́ aráyé tó bẹ́ẹ̀ gẹ́...",
        );
        let valid_usb = usb_dir.join("yoruba-via-whatsapp.sqlite");
        fs::write(&valid_usb, &valid_bytes).unwrap();

        let preview =
            inspect_untrusted_file_in_quarantine(&valid_usb, &packs_dir, &state).unwrap();
        assert_eq!(preview.inspection.manifest.id, "yor-open-test");
        assert!(preview.inspection.manifest.credit_text.contains("CC BY-SA 4.0"));

        // Source USB file can even disappear before user accepts because staging holds an isolated copy
        fs::remove_file(&valid_usb).unwrap();

        let installed =
            accept_quarantined_pack(&preview.staging_token, &packs_dir, &state).unwrap();
        assert_eq!(installed.id, "yor-open-test");
        assert!(packs_dir.join("yor-open-test.sqlite").is_file());
        {
            let guard = state.lock().unwrap();
            assert!(guard.world_packs.contains_key("yor-open-test"));
        }

        // 2. Malicious EXE disguised as .sqlite must be rejected and staging file deleted
        let evil_usb = usb_dir.join("malicious.sqlite");
        fs::write(&evil_usb, vec![0x4D, 0x5A, 0x90, 0x00].repeat(300)).unwrap();
        let err = inspect_untrusted_file_in_quarantine(&evil_usb, &packs_dir, &state).unwrap_err();
        assert!(err.contains("security quarantine"));

        // Ensure staging folder is empty (rejected file cleaned up)
        let staging_leftovers: Vec<_> = fs::read_dir(packs_dir.join(WORLD_STAGING_DIR_NAME))
            .unwrap()
            .collect();
        assert!(staging_leftovers.is_empty());

        let _ = fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn download_supports_http_range_resume_and_rejects_corrupt_checksum() {
        let dir = temp_test_dir("download-resume");
        let packs_dir = dir.join("world_packs");
        fs::create_dir_all(&packs_dir).unwrap();

        let bytes = build_valid_test_pack_bytes(
            "yor-resume-test",
            "Nítorí Ọlọ́run fẹ́ aráyé tó bẹ́ẹ̀ gẹ́ [àṣẹ].",
        );
        let total_len = u64::try_from(bytes.len()).unwrap();
        let expected_sha256 = hex::encode(Sha256::digest(&bytes));

        // Seed a partial `.part` file containing the first half (simulating interrupted download)
        let split_at = bytes.len() / 2;
        let part_path = packs_dir.join("yor-resume-test.sqlite.part");
        fs::write(&part_path, &bytes[..split_at]).unwrap();

        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let bytes_for_server = bytes.clone();

        let server = tokio::spawn(async move {
            // Serve 2 requests: 1) resumed pack download (206), 2) catalog JSON (200)
            for _ in 0..2 {
                let (mut sock, _) = listener.accept().await.unwrap();
                let mut req_buf = vec![0u8; 4096];
                let n = sock.read(&mut req_buf).await.unwrap();
                let req_str = String::from_utf8_lossy(&req_buf[..n]);

                if req_str.contains("GET /pack.sqlite") {
                    let range_start = req_str
                        .lines()
                        .find(|l| l.to_ascii_lowercase().starts_with("range:"))
                        .and_then(|l| l.split("bytes=").nth(1))
                        .and_then(|r| r.split('-').next())
                        .and_then(|num| num.trim().parse::<usize>().ok());

                    if let Some(start) = range_start {
                        let slice = &bytes_for_server[start..];
                        let header = format!(
                            "HTTP/1.1 206 Partial Content\r\nContent-Length: {}\r\nContent-Range: bytes {}-{}/{}\r\nConnection: close\r\n\r\n",
                            slice.len(),
                            start,
                            bytes_for_server.len() - 1,
                            bytes_for_server.len()
                        );
                        sock.write_all(header.as_bytes()).await.unwrap();
                        sock.write_all(slice).await.unwrap();
                    } else {
                        let header = format!(
                            "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                            bytes_for_server.len()
                        );
                        sock.write_all(header.as_bytes()).await.unwrap();
                        sock.write_all(&bytes_for_server).await.unwrap();
                    }
                } else if req_str.contains("GET /corrupt.sqlite") {
                    let mut bad = bytes_for_server.clone();
                    if let Some(last) = bad.last_mut() {
                        *last ^= 0xFF;
                    }
                    let header = format!(
                        "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                        bad.len()
                    );
                    sock.write_all(header.as_bytes()).await.unwrap();
                    sock.write_all(&bad).await.unwrap();
                }
            }
        });

        let state = Mutex::new(AppState::new());

        // Test 1: Interrupted partial download resumes via HTTP 206 & installs cleanly
        let manifest = download_pack_from_url(
            "yor-resume-test".to_string(),
            format!("http://{addr}/pack.sqlite"),
            expected_sha256.clone(),
            total_len,
            Some("1.0.0".to_string()),
            packs_dir.clone(),
            &state,
            Arc::new(AtomicBool::new(false)),
            None,
            true,
        )
        .await
        .expect("resumed download must verify and install");

        assert_eq!(manifest.id, "yor-resume-test");
        assert!(packs_dir.join("yor-resume-test.sqlite").is_file());
        assert!(!part_path.exists());

        // Test 2: Corrupted byte in download MUST be rejected and `.part` deleted
        let corrupt_err = download_pack_from_url(
            "yor-corrupt-test".to_string(),
            format!("http://{addr}/corrupt.sqlite"),
            expected_sha256,
            total_len,
            Some("1.0.0".to_string()),
            packs_dir.clone(),
            &state,
            Arc::new(AtomicBool::new(false)),
            None,
            true,
        )
        .await
        .unwrap_err();
        assert!(corrupt_err.contains("SHA-256"));
        assert!(!packs_dir.join("yor-corrupt-test.sqlite").exists());
        assert!(!packs_dir.join("yor-corrupt-test.sqlite.part").exists());

        server.await.unwrap();
        let _ = fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn catalog_offline_cache_fallback_works_after_initial_fetch() {
        let dir = temp_test_dir("catalog-cache");
        let cache_path = dir.join("world_catalog.json");
        let fake_sha = "b".repeat(64);
        let body = format!(
            r#"{{"schemaVersion":1,"updatedAt":"2026-11-23","packs":[{{"id":"yor-open","abbreviation":"YOR","name":"Biblica Open Yoruba","language":"yo","languageName":"Yoruba","countries":["NG"],"coverage":"full","licenseName":"CC BY-SA 4.0","licenseText":"License","creditText":"Credit","sourceUrl":"https://open.bible","releaseDate":"2026-01-01","packVersion":"1.0.0","cleared":true,"downloadUrl":"https://example.org/yor.sqlite","sha256":"{fake_sha}","sizeBytes":4096}}]}}"#
        );

        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let body_srv = body.clone();
        let server = tokio::spawn(async move {
            let (mut sock, _) = listener.accept().await.unwrap();
            let mut req_buf = [0u8; 1024];
            let _ = sock.read(&mut req_buf).await;
            let resp = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                body_srv.len(),
                body_srv
            );
            sock.write_all(resp.as_bytes()).await.unwrap();
        });

        let online = fetch_catalog_from_url(&format!("http://{addr}/catalog.json"), &cache_path)
            .await
            .unwrap();
        assert!(!online.from_cache);
        assert_eq!(online.catalog.packs.len(), 1);
        server.await.unwrap();

        // Server is now closed ("offline"): same call falls back cleanly to local cache!
        let offline = fetch_catalog_from_url(&format!("http://{addr}/catalog.json"), &cache_path)
            .await
            .unwrap();
        assert!(offline.from_cache);
        assert_eq!(offline.catalog.packs.len(), 1);
        assert!(offline.cache_error.is_some());

        let _ = fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn catalog_etag_not_modified_reuses_cached_copy() {
        let dir = temp_test_dir("catalog-etag");
        let cache_path = dir.join("world_catalog.json");
        let fake_sha = "c".repeat(64);
        let body = format!(
            r#"{{"schemaVersion":1,"updatedAt":"2026-12-16","packs":[{{"id":"hausa","abbreviation":"HAUSA","name":"Biblica Hausa","language":"ha","languageName":"Hausa","countries":["NG"],"coverage":"full","licenseName":"CC BY-SA 4.0","licenseText":"License","creditText":"Credit","sourceUrl":"https://ebible.org/find/details.php?id=hausa","releaseDate":"2026-12-16","packVersion":"2026.12.16","cleared":true,"downloadUrl":"https://example.org/hausa.sqlite","sha256":"{fake_sha}","sizeBytes":4096}}]}}"#
        );

        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let body_srv = body.clone();
        let server = tokio::spawn(async move {
            let (mut sock1, _) = listener.accept().await.unwrap();
            let mut req1 = [0u8; 2048];
            let _ = sock1.read(&mut req1).await;
            let resp1 = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nETag: \"v1-cat\"\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                body_srv.len(),
                body_srv
            );
            sock1.write_all(resp1.as_bytes()).await.unwrap();

            let (mut sock2, _) = listener.accept().await.unwrap();
            let mut req2 = [0u8; 2048];
            let n2 = sock2.read(&mut req2).await.unwrap();
            let req2_text = String::from_utf8_lossy(&req2[..n2]).to_ascii_lowercase();
            assert!(
                req2_text.contains("if-none-match: \"v1-cat\""),
                "expected If-None-Match header, got: {req2_text}"
            );
            let resp2 = "HTTP/1.1 304 Not Modified\r\nETag: \"v1-cat\"\r\nConnection: close\r\n\r\n";
            sock2.write_all(resp2.as_bytes()).await.unwrap();
        });

        let first = fetch_catalog_from_url(&format!("http://{addr}/catalog.json"), &cache_path)
            .await
            .unwrap();
        assert!(!first.from_cache);
        assert!(!first.not_modified);
        assert_eq!(first.catalog.packs.len(), 1);
        assert!(catalog_etag_path(&cache_path).is_file());

        let second = fetch_catalog_from_url(&format!("http://{addr}/catalog.json"), &cache_path)
            .await
            .unwrap();
        assert!(!second.from_cache);
        assert!(second.not_modified);
        assert_eq!(second.catalog.packs.len(), 1);
        assert_eq!(second.catalog.packs[0].id, "hausa");

        server.await.unwrap();
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn sample_ebible_packs_pass_rust_quarantine_and_search() {
        let repo_root = Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap();
        let catalog_path = repo_root.join("world-catalog/catalog.json");
        let raw_catalog = fs::read_to_string(&catalog_path).unwrap();
        let catalog = parse_and_filter_catalog(&raw_catalog).unwrap();
        assert!(catalog.packs.len() >= 2);
        assert!(catalog.packs.iter().all(|p| p.cleared));

        let yor_path = repo_root.join("world-catalog/packs/yor-open.sqlite");
        if yor_path.is_file() {
            let yor = WorldPackDb::open_validated(&yor_path).unwrap();
            assert_eq!(yor.manifest.id, "yor-open");
            assert_eq!(yor.manifest.coverage, "full");
            assert_eq!(yor.list_books().unwrap().len(), 66);
            let john316 = yor.get_verse(43, 3, 16).unwrap().unwrap();
            assert!(john316.text.contains("Ọlọ́run"));
            let search_hits = yor.search_verses("Olorun", 10).unwrap();
            assert!(!search_hits.is_empty());
        }

        let por_path = repo_root.join("world-catalog/packs/por-blt.sqlite");
        if por_path.is_file() {
            let por = WorldPackDb::open_validated(&por_path).unwrap();
            assert_eq!(por.manifest.id, "por-blt");
            assert_eq!(por.manifest.coverage, "nt");
            assert_eq!(por.list_books().unwrap().len(), 27);
            // Genesis absent from NT-only pack -> clean Ok(None), never crashes
            assert!(por.get_verse(1, 1, 1).unwrap().is_none());
            let john316 = por.get_verse(43, 3, 16).unwrap().unwrap();
            assert!(john316.text.contains("Deus"));
        }
    }
}
