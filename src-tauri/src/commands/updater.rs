#![expect(clippy::needless_pass_by_value, reason = "tauri command extractors require owned parameters")]

use std::fs::{self, OpenOptions};
use std::io::Write;
#[cfg(target_os = "windows")]
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

use futures_util::StreamExt;
use reqwest::header::{ACCEPT, RANGE};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};

const GITHUB_RELEASES_LATEST_URL: &str =
    "https://api.github.com/repos/calvaryarmies/Lifestone-church-ai/releases/latest";

const AI_VAULT_DIR_NAME: &str = "ai_models_vault";
const BIBLE_VAULT_DIR_NAME: &str = "bible_vault";
const SMART_UPDATES_DIR_NAME: &str = "smart_updates";
const EVENT_UPDATER_PROGRESS: &str = "updater:download-progress";
const CHUNK_EMIT_INTERVAL_BYTES: u64 = 128 * 1024;
const MIN_VALID_INSTALLER_BYTES: u64 = 5 * 1024 * 1024; // 5 MB minimum sanity check
const MIN_VALID_BIBLE_DB_BYTES: u64 = 10 * 1024 * 1024; // 10 MB sanity check for lifestone.db

const ALLOWED_UPDATE_URL_PREFIXES: &[&str] = &[
    "https://github.com/calvaryarmies/Lifestone-church-ai/releases/download/",
    "https://github.com/Sm-bello/Lifestone-church-ai/releases/download/",
    "https://objects.githubusercontent.com/",
];

static ACTIVE_UPDATE_CANCEL: OnceLock<Mutex<Option<Arc<AtomicBool>>>> = OnceLock::new();

fn cancel_slot() -> &'static Mutex<Option<Arc<AtomicBool>>> {
    ACTIVE_UPDATE_CANCEL.get_or_init(|| Mutex::new(None))
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BuildEditionDto {
    pub edition: &'static str,
    pub has_local_whisper: bool,
    pub has_local_onnx: bool,
    pub app_version: &'static str,
    pub platform: &'static str,
    pub ai_vault_ready: bool,
    pub ai_vault_saved_bytes: u64,
    pub bible_vault_ready: bool,
    pub bible_vault_saved_bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SmartUpdateProgressPayload {
    pub version: String,
    pub asset_name: String,
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
    pub percent: f64,
    pub status: String, // "downloading" | "completed" | "cancelled" | "error"
    pub installer_path: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SmartUpdateDiskStateDto {
    pub status: &'static str, // "ready-to-install" | "paused" | "idle"
    pub installer_path: Option<String>,
    pub downloaded_bytes: u64,
}

/// Strip Windows extended-length verbatim path prefixes (`\\?\C:\...` or `\\?\UNC\...`)
/// produced by `std::fs::canonicalize()` so Windows Shell / NSIS installers never reject the path.
pub fn strip_windows_verbatim_prefix(path: &Path) -> PathBuf {
    let raw = path.to_string_lossy();
    if let Some(unc_tail) = raw.strip_prefix(r"\\?\UNC\") {
        PathBuf::from(format!(r"\\{unc_tail}"))
    } else if let Some(drive_tail) = raw.strip_prefix(r"\\?\") {
        PathBuf::from(drive_tail)
    } else {
        path.to_path_buf()
    }
}

fn parse_semver_tuple(ver: &str) -> Option<(u32, u32, u32)> {
    let trimmed = ver.trim().trim_start_matches(['v', 'V']);
    let core = trimmed.split(['-', '+']).next()?;
    let mut parts = core.split('.');
    let major = parts.next()?.parse::<u32>().ok()?;
    let minor = parts.next()?.parse::<u32>().ok()?;
    let patch = parts.next()?.parse::<u32>().ok()?;
    Some((major, minor, patch))
}

fn extract_semver_from_asset_name(filename: &str) -> Option<(u32, u32, u32)> {
    // Matches `Lifestone_1.3.4_x64-smart-update.exe` and `Lifestone.Lite_1.3.4_x64-setup.exe`
    filename.split('_').find_map(parse_semver_tuple)
}

fn cleanup_installed_smart_updates(app: &AppHandle) {
    let Some(current_ver) = parse_semver_tuple(env!("CARGO_PKG_VERSION")) else {
        return;
    };
    let Ok(updates_dir) = smart_updates_dir(app) else {
        return;
    };
    let Ok(entries) = fs::read_dir(&updates_dir) else {
        return;
    };

    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        if name.eq_ignore_ascii_case("apply-smart-update.ps1") {
            let _ = fs::remove_file(&path);
            continue;
        }
        if let Some(pkg_ver) = extract_semver_from_asset_name(name) {
            if pkg_ver <= current_ver {
                let _ = fs::remove_file(&path);
            }
        }
    }
}

/// Persistent root outside `$INSTDIR` so vaulted AI models and downloaded smart updates
/// survive NSIS uninstallation/replacement of `%LOCALAPPDATA%\Lifestone`.
pub fn persistent_local_root(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_local_data_dir()
        .or_else(|_| app.path().app_data_dir())
        .map_err(|e| format!("Failed to resolve local data directory: {e}"))
}

pub fn ai_vault_dir(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(persistent_local_root(app)?.join(AI_VAULT_DIR_NAME))
}

pub fn bible_vault_db_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(persistent_local_root(app)?
        .join(BIBLE_VAULT_DIR_NAME)
        .join("lifestone.db"))
}

pub fn smart_updates_dir(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(persistent_local_root(app)?.join(SMART_UPDATES_DIR_NAME))
}

/// Resolve the vaulted `lifestone.db` preserved outside `$INSTDIR` so ~16–24 MB
/// Smart-Update packages (both Lite & Standard) never need to re-download the 106 MB Bible DB.
pub fn resolve_vaulted_bible_db(app: &AppHandle) -> Option<PathBuf> {
    let candidate = bible_vault_db_path(app).ok()?;
    if candidate.is_file()
        && fs::metadata(&candidate)
            .map(|m| m.len() >= MIN_VALID_BIBLE_DB_BYTES)
            .unwrap_or(false)
    {
        Some(candidate)
    } else {
        None
    }
}

/// Resolve a vaulted Whisper model (`ggml-base.bin` or `ggml-tiny.bin`) if preserved in the AI Model Vault.
pub fn resolve_vaulted_whisper_model(app: &AppHandle, filename: &str) -> Option<PathBuf> {
    let vault = ai_vault_dir(app).ok()?;
    let candidate = vault.join("whisper").join(filename);
    if candidate.is_file() && fs::metadata(&candidate).map(|m| m.len() > 1_000_000).unwrap_or(false) {
        Some(candidate)
    } else {
        None
    }
}

/// Resolve the vaulted MiniLM ONNX model (`model.onnx`) if preserved in the AI Model Vault.
pub fn resolve_vaulted_onnx_model(app: &AppHandle) -> Option<PathBuf> {
    let vault = ai_vault_dir(app).ok()?;
    let candidate = vault.join("minilm-onnx").join("onnx").join("model.onnx");
    if candidate.is_file() && fs::metadata(&candidate).map(|m| m.len() > 1_000_000).unwrap_or(false) {
        Some(candidate)
    } else {
        None
    }
}

fn find_existing_bundled_whisper(app: &AppHandle, filename: &str) -> Option<PathBuf> {
    let dev_base = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..");
    let exe_dir = std::env::current_exe().ok().and_then(|e| e.parent().map(Path::to_path_buf));
    let res_dir = app.path().resource_dir().ok();

    let candidates = [
        res_dir.as_ref().map(|p| p.join("models").join("whisper").join(filename)),
        res_dir.as_ref().map(|p| p.join("_up_").join("models").join("whisper").join(filename)),
        res_dir.as_ref().map(|p| p.join(filename)),
        exe_dir.as_ref().map(|p| p.join("models").join("whisper").join(filename)),
        exe_dir.as_ref().map(|p| p.join("resources").join("models").join("whisper").join(filename)),
        exe_dir.as_ref().map(|p| p.join(filename)),
        Some(dev_base.join("models").join("whisper").join(filename)),
    ];

    candidates
        .into_iter()
        .flatten()
        .find(|p| p.is_file() && fs::metadata(p).map(|m| m.len() > 1_000_000).unwrap_or(false))
}

fn find_existing_bundled_bible_db(app: &AppHandle) -> Option<PathBuf> {
    let dev_base = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..");
    let exe_dir = std::env::current_exe().ok().and_then(|e| e.parent().map(Path::to_path_buf));
    let res_dir = app.path().resource_dir().ok();

    let candidates = [
        res_dir.as_ref().map(|p| p.join("_up_").join("data").join("lifestone.db")),
        res_dir.as_ref().map(|p| p.join("data").join("lifestone.db")),
        res_dir.as_ref().map(|p| p.join("lifestone.db")),
        exe_dir.as_ref().map(|p| p.join("_up_").join("data").join("lifestone.db")),
        exe_dir.as_ref().map(|p| p.join("data").join("lifestone.db")),
        exe_dir.as_ref().map(|p| p.join("resources").join("_up_").join("data").join("lifestone.db")),
        exe_dir.as_ref().map(|p| p.join("resources").join("data").join("lifestone.db")),
        exe_dir.as_ref().map(|p| p.join("resources").join("lifestone.db")),
        exe_dir.as_ref().map(|p| p.join("lifestone.db")),
        Some(dev_base.join("data").join("lifestone.db")),
    ];

    candidates.into_iter().flatten().find(|p| {
        p.is_file()
            && fs::metadata(p)
                .map(|m| m.len() >= MIN_VALID_BIBLE_DB_BYTES)
                .unwrap_or(false)
    })
}

fn find_existing_bundled_onnx(app: &AppHandle) -> Option<PathBuf> {
    let dev_base = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..");
    let exe_dir = std::env::current_exe().ok().and_then(|e| e.parent().map(Path::to_path_buf));
    let res_dir = app.path().resource_dir().ok();

    let candidates = [
        res_dir.as_ref().map(|p| p.join("models").join("minilm-onnx").join("onnx").join("model.onnx")),
        res_dir.as_ref().map(|p| p.join("_up_").join("models").join("minilm-onnx").join("onnx").join("model.onnx")),
        exe_dir.as_ref().map(|p| p.join("models").join("minilm-onnx").join("onnx").join("model.onnx")),
        Some(dev_base.join("models").join("minilm-onnx").join("onnx").join("model.onnx")),
    ];

    candidates
        .into_iter()
        .flatten()
        .find(|p| p.is_file() && fs::metadata(p).map(|m| m.len() > 1_000_000).unwrap_or(false))
}

fn vault_single_file(src: &Path, dest: &Path) -> Result<u64, String> {
    let src_len = fs::metadata(src)
        .map_err(|e| format!("Failed reading {}: {e}", src.display()))?
        .len();

    if let Ok(dest_meta) = fs::metadata(dest) {
        if dest_meta.is_file() && dest_meta.len() == src_len {
            return Ok(src_len);
        }
        let _ = fs::remove_file(dest);
    }

    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed creating vault directory {}: {e}", parent.display()))?;
    }

    // Prefer NTFS hard-link first (0 extra bytes of disk usage, <5ms, survives $INSTDIR uninstall).
    // Fall back to regular file copy if cross-volume.
    if fs::hard_link(src, dest).is_err() {
        fs::copy(src, dest).map_err(|e| {
            format!(
                "Failed vaulting model {} -> {}: {e}",
                src.display(),
                dest.display()
            )
        })?;
    }

    Ok(src_len)
}

/// Preserve `lifestone.db` in the persistent Bible Vault outside `$INSTDIR`
/// so both Lite and Standard Smart Updates reuse the 106.5 MB Bible database without re-downloading it.
pub fn sync_bible_db_to_vault(app: &AppHandle) -> (bool, u64) {
    let Ok(vault_dest) = bible_vault_db_path(app) else {
        return (false, 0);
    };

    if let Some(src) = find_existing_bundled_bible_db(app) {
        if let Ok(bytes) = vault_single_file(&src, &vault_dest) {
            return (bytes >= MIN_VALID_BIBLE_DB_BYTES, bytes);
        }
    }

    if let Ok(meta) = fs::metadata(&vault_dest) {
        if meta.is_file() && meta.len() >= MIN_VALID_BIBLE_DB_BYTES {
            return (true, meta.len());
        }
    }

    (false, 0)
}

fn inspect_bible_vault_status(app: &AppHandle) -> (bool, u64) {
    if let Some(p) = resolve_vaulted_bible_db(app).or_else(|| find_existing_bundled_bible_db(app)) {
        if let Ok(m) = fs::metadata(p) {
            return (m.len() >= MIN_VALID_BIBLE_DB_BYTES, m.len());
        }
    }
    (false, 0)
}

/// Synchronize bundled AI models and `lifestone.db` into persistent vaults outside `$INSTDIR`
/// so future Smart In-App Updates stay ~16–26 MB across both Lite and Standard editions.
pub fn sync_ai_models_to_vault(app: &AppHandle) -> (bool, u64) {
    let (_, _) = sync_bible_db_to_vault(app);

    if !cfg!(feature = "whisper") {
        // Lite edition does not use heavy local AI weights
        return (true, 0);
    }

    let Ok(vault_root) = ai_vault_dir(app) else {
        return (false, 0);
    };

    let mut total_bytes: u64 = 0;
    let mut has_whisper_model = false;

    for whisper_file in ["ggml-base.bin", "ggml-tiny.bin"] {
        let vault_dest = vault_root.join("whisper").join(whisper_file);
        if let Some(src) = find_existing_bundled_whisper(app, whisper_file) {
            if let Ok(bytes) = vault_single_file(&src, &vault_dest) {
                total_bytes += bytes;
                has_whisper_model = true;
                continue;
            }
        }
        if let Ok(meta) = fs::metadata(&vault_dest) {
            if meta.is_file() && meta.len() > 1_000_000 {
                total_bytes += meta.len();
                has_whisper_model = true;
            }
        }
    }

    let onnx_dest = vault_root.join("minilm-onnx").join("onnx").join("model.onnx");
    if let Some(src) = find_existing_bundled_onnx(app) {
        if let Ok(bytes) = vault_single_file(&src, &onnx_dest) {
            total_bytes += bytes;
        }
    } else if let Ok(meta) = fs::metadata(&onnx_dest) {
        if meta.is_file() && meta.len() > 1_000_000 {
            total_bytes += meta.len();
        }
    }

    (has_whisper_model, total_bytes)
}

fn inspect_vault_status(app: &AppHandle) -> (bool, u64) {
    if !cfg!(feature = "whisper") {
        return (true, 0);
    }

    let mut total_bytes = 0u64;
    let mut has_whisper = false;

    for whisper_file in ["ggml-base.bin", "ggml-tiny.bin"] {
        if let Some(p) = resolve_vaulted_whisper_model(app, whisper_file)
            .or_else(|| find_existing_bundled_whisper(app, whisper_file))
        {
            if let Ok(m) = fs::metadata(p) {
                total_bytes += m.len();
                has_whisper = true;
            }
        }
    }

    if let Some(p) = resolve_vaulted_onnx_model(app).or_else(|| find_existing_bundled_onnx(app)) {
        if let Ok(m) = fs::metadata(p) {
            total_bytes += m.len();
        }
    }

    (has_whisper, total_bytes)
}

#[tauri::command]
pub fn get_build_edition(app: AppHandle) -> BuildEditionDto {
    cleanup_installed_smart_updates(&app);
    let (ai_vault_ready, ai_vault_saved_bytes) = inspect_vault_status(&app);
    let (bible_vault_ready, bible_vault_saved_bytes) = inspect_bible_vault_status(&app);
    let platform = if cfg!(target_os = "windows") {
        "windows"
    } else if cfg!(target_os = "macos") {
        "macos"
    } else {
        "linux"
    };

    BuildEditionDto {
        edition: if cfg!(feature = "whisper") {
            "standard"
        } else {
            "lite"
        },
        has_local_whisper: cfg!(feature = "whisper"),
        has_local_onnx: cfg!(feature = "onnx"),
        app_version: env!("CARGO_PKG_VERSION"),
        platform,
        ai_vault_ready,
        ai_vault_saved_bytes,
        bible_vault_ready,
        bible_vault_saved_bytes,
    }
}

fn sanitize_asset_filename(name: &str) -> Result<String, String> {
    let clean: String = name
        .trim()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
        .collect();
    if clean.is_empty() || clean.contains("..") {
        return Err("Invalid update asset filename.".to_string());
    }
    Ok(clean)
}

fn validate_update_url(url: &str) -> Result<(), String> {
    if ALLOWED_UPDATE_URL_PREFIXES
        .iter()
        .any(|prefix| url.starts_with(prefix))
    {
        Ok(())
    } else {
        Err("Update URL must originate from the official Lifestone GitHub Releases repository.".to_string())
    }
}

fn verify_downloaded_installer(path: &Path, expected_size: Option<u64>) -> Result<(), String> {
    let meta = fs::metadata(path).map_err(|e| format!("Downloaded installer missing: {e}"))?;
    if meta.len() < MIN_VALID_INSTALLER_BYTES {
        return Err(format!(
            "Downloaded package is too small ({} bytes) — incomplete download.",
            meta.len()
        ));
    }
    if let Some(exp) = expected_size {
        if exp > 0 && meta.len() != exp {
            return Err(format!(
                "Downloaded size mismatch (expected {exp} bytes, got {} bytes).",
                meta.len()
            ));
        }
    }

    #[cfg(target_os = "windows")]
    {
        if path
            .extension()
            .and_then(|e| e.to_str())
            .map(|s| s.eq_ignore_ascii_case("exe"))
            .unwrap_or(false)
        {
            let mut f = fs::File::open(path)
                .map_err(|e| format!("Cannot open downloaded installer: {e}"))?;
            let mut magic = [0u8; 2];
            f.read_exact(&mut magic)
                .map_err(|e| format!("Cannot verify Windows executable header: {e}"))?;
            if &magic != b"MZ" {
                return Err("Downloaded file is not a valid Windows executable (MZ check failed).".to_string());
            }
        }
    }

    Ok(())
}

#[tauri::command]
pub async fn start_smart_update_download(
    app: AppHandle,
    version: String,
    asset_name: String,
    download_url: String,
    expected_size: Option<u64>,
) -> Result<String, String> {
    validate_update_url(&download_url)?;
    let safe_name = sanitize_asset_filename(&asset_name)?;
    let updates_dir = smart_updates_dir(&app)?;
    fs::create_dir_all(&updates_dir)
        .map_err(|e| format!("Failed creating smart_updates directory: {e}"))?;

    let final_path = updates_dir.join(&safe_name);
    let part_path = updates_dir.join(format!("{safe_name}.part"));

    // Ensure AI models are vaulted right away before or during download
    let _ = sync_ai_models_to_vault(&app);

    // If final installer already exists and passes verification, reuse immediately (0 extra MB!)
    if final_path.is_file() && verify_downloaded_installer(&final_path, expected_size).is_ok() {
        let len = fs::metadata(&final_path).map(|m| m.len()).unwrap_or(0);
        let final_str = strip_windows_verbatim_prefix(&final_path)
            .to_string_lossy()
            .into_owned();
        let _ = app.emit(
            EVENT_UPDATER_PROGRESS,
            SmartUpdateProgressPayload {
                version,
                asset_name: safe_name,
                downloaded_bytes: len,
                total_bytes: len,
                percent: 100.0,
                status: "completed".to_string(),
                installer_path: Some(final_str.clone()),
                error: None,
            },
        );
        return Ok(final_str);
    }

    // Cancel any previous in-flight download before starting a new one
    let cancel_flag = Arc::new(AtomicBool::new(false));
    {
        let mut guard = cancel_slot().lock().map_err(|e| e.to_string())?;
        if let Some(prev) = guard.take() {
            prev.store(true, Ordering::SeqCst);
        }
        *guard = Some(cancel_flag.clone());
    }

    let mut existing_bytes = fs::metadata(&part_path)
        .ok()
        .filter(|m| m.is_file())
        .map(|m| m.len())
        .unwrap_or(0);

    if let Some(exp) = expected_size {
        if existing_bytes > exp && exp > 0 {
            let _ = fs::remove_file(&part_path);
            existing_bytes = 0;
        }
    }

    let client = reqwest::Client::builder()
        .user_agent(format!("Lifestone-Desktop-SmartUpdater/{}", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(20))
        .build()
        .map_err(|e| format!("Failed initializing HTTP client: {e}"))?;

    let mut req = client.get(&download_url);
    if existing_bytes > 0 {
        req = req.header(RANGE, format!("bytes={existing_bytes}-"));
    }

    let resp = req.send().await.map_err(|e| format!("Network error starting update download: {e}"))?;
    let status = resp.status();
    if !status.is_success() && status.as_u16() != 206 {
        // If HTTP 416 Range Not Satisfiable, reset partial file
        if status.as_u16() == 416 {
            let _ = fs::remove_file(&part_path);
        }
        return Err(format!("Update server returned HTTP {}", status.as_u16()));
    }

    let is_resumed = status.as_u16() == 206 && existing_bytes > 0;
    if !is_resumed && existing_bytes > 0 {
        existing_bytes = 0;
    }

    let total_bytes = expected_size
        .filter(|&s| s > 0)
        .or_else(|| resp.content_length().map(|cl| cl + existing_bytes))
        .unwrap_or(0);

    let mut file = if is_resumed {
        OpenOptions::new()
            .create(true)
            .append(true)
            .open(&part_path)
            .map_err(|e| format!("Failed opening partial update file: {e}"))?
    } else {
        OpenOptions::new()
            .create(true)
            .write(true)
            .truncate(true)
            .open(&part_path)
            .map_err(|e| format!("Failed creating partial update file: {e}"))?
    };

    let mut downloaded = existing_bytes;
    let mut last_emitted = downloaded;

    let initial_pct = if total_bytes > 0 {
        ((downloaded as f64 / total_bytes as f64) * 100.0).clamp(0.0, 99.9)
    } else {
        0.0
    };
    let _ = app.emit(
        EVENT_UPDATER_PROGRESS,
        SmartUpdateProgressPayload {
            version: version.clone(),
            asset_name: safe_name.clone(),
            downloaded_bytes: downloaded,
            total_bytes,
            percent: initial_pct,
            status: "downloading".to_string(),
            installer_path: None,
            error: None,
        },
    );

    let mut stream = resp.bytes_stream();
    while let Some(chunk_res) = stream.next().await {
        if cancel_flag.load(Ordering::SeqCst) {
            let _ = file.flush();
            let _ = app.emit(
                EVENT_UPDATER_PROGRESS,
                SmartUpdateProgressPayload {
                    version: version.clone(),
                    asset_name: safe_name.clone(),
                    downloaded_bytes: downloaded,
                    total_bytes,
                    percent: if total_bytes > 0 {
                        (downloaded as f64 / total_bytes as f64) * 100.0
                    } else {
                        0.0
                    },
                    status: "cancelled".to_string(),
                    installer_path: None,
                    error: None,
                },
            );
            return Err("Smart update download paused/cancelled.".to_string());
        }

        let chunk = match chunk_res {
            Ok(c) => c,
            Err(e) => {
                let _ = file.flush();
                let err_msg = format!("Connection interrupted at {:.1} MB (progress saved — click Resume anytime): {e}", downloaded as f64 / 1_048_576.0);
                let _ = app.emit(
                    EVENT_UPDATER_PROGRESS,
                    SmartUpdateProgressPayload {
                        version: version.clone(),
                        asset_name: safe_name.clone(),
                        downloaded_bytes: downloaded,
                        total_bytes,
                        percent: if total_bytes > 0 {
                            (downloaded as f64 / total_bytes as f64) * 100.0
                        } else {
                            0.0
                        },
                        status: "error".to_string(),
                        installer_path: None,
                        error: Some(err_msg.clone()),
                    },
                );
                return Err(err_msg);
            }
        };

        file.write_all(&chunk)
            .map_err(|e| format!("Disk write error during update: {e}"))?;
        downloaded += chunk.len() as u64;

        if downloaded - last_emitted >= CHUNK_EMIT_INTERVAL_BYTES {
            last_emitted = downloaded;
            let pct = if total_bytes > 0 {
                ((downloaded as f64 / total_bytes as f64) * 100.0).clamp(0.0, 99.9)
            } else {
                0.0
            };
            let _ = app.emit(
                EVENT_UPDATER_PROGRESS,
                SmartUpdateProgressPayload {
                    version: version.clone(),
                    asset_name: safe_name.clone(),
                    downloaded_bytes: downloaded,
                    total_bytes,
                    percent: pct,
                    status: "downloading".to_string(),
                    installer_path: None,
                    error: None,
                },
            );
        }
    }

    file.flush()
        .map_err(|e| format!("Failed flushing update package: {e}"))?;
    drop(file);

    if let Err(err_msg) = verify_downloaded_installer(&part_path, expected_size) {
        let _ = fs::remove_file(&part_path);
        let _ = app.emit(
            EVENT_UPDATER_PROGRESS,
            SmartUpdateProgressPayload {
                version: version.clone(),
                asset_name: safe_name.clone(),
                downloaded_bytes: downloaded,
                total_bytes,
                percent: 0.0,
                status: "error".to_string(),
                installer_path: None,
                error: Some(err_msg.clone()),
            },
        );
        return Err(err_msg);
    }

    if final_path.exists() {
        let _ = fs::remove_file(&final_path);
    }
    fs::rename(&part_path, &final_path)
        .map_err(|e| format!("Failed finalizing update installer: {e}"))?;

    let final_str = strip_windows_verbatim_prefix(&final_path)
        .to_string_lossy()
        .into_owned();
    let _ = app.emit(
        EVENT_UPDATER_PROGRESS,
        SmartUpdateProgressPayload {
            version,
            asset_name: safe_name,
            downloaded_bytes: downloaded,
            total_bytes: downloaded.max(total_bytes),
            percent: 100.0,
            status: "completed".to_string(),
            installer_path: Some(final_str.clone()),
            error: None,
        },
    );

    Ok(final_str)
}

/// Inspect `%LOCALAPPDATA%\com.lifestone.church\smart_updates` so an already-downloaded
/// (or partially downloaded `.part`) Smart Update package is immediately recognized
/// across app restarts without asking the user to download it again.
#[tauri::command]
pub fn get_smart_update_disk_state(
    app: AppHandle,
    asset_name: String,
    expected_size: Option<u64>,
) -> Result<SmartUpdateDiskStateDto, String> {
    let safe_name = sanitize_asset_filename(&asset_name)?;
    let updates_dir = smart_updates_dir(&app)?;
    let final_path = updates_dir.join(&safe_name);

    if final_path.is_file() && verify_downloaded_installer(&final_path, expected_size).is_ok() {
        let len = fs::metadata(&final_path).map(|m| m.len()).unwrap_or(0);
        let clean = strip_windows_verbatim_prefix(&final_path)
            .to_string_lossy()
            .into_owned();
        return Ok(SmartUpdateDiskStateDto {
            status: "ready-to-install",
            installer_path: Some(clean),
            downloaded_bytes: len,
        });
    }

    let part_path = updates_dir.join(format!("{safe_name}.part"));
    if let Ok(meta) = fs::metadata(&part_path) {
        if meta.is_file() && meta.len() > 0 {
            let valid_partial = expected_size
                .map(|exp| exp == 0 || meta.len() <= exp)
                .unwrap_or(true);
            if valid_partial {
                return Ok(SmartUpdateDiskStateDto {
                    status: "paused",
                    installer_path: None,
                    downloaded_bytes: meta.len(),
                });
            }
        }
    }

    Ok(SmartUpdateDiskStateDto {
        status: "idle",
        installer_path: None,
        downloaded_bytes: 0,
    })
}

#[tauri::command]
pub fn cancel_smart_update_download() -> Result<(), String> {
    let mut guard = cancel_slot().lock().map_err(|e| e.to_string())?;
    if let Some(flag) = guard.take() {
        flag.store(true, Ordering::SeqCst);
    }
    Ok(())
}

#[tauri::command]
pub fn apply_smart_update(app: AppHandle, installer_path: String) -> Result<(), String> {
    let updates_dir = smart_updates_dir(&app)?;
    let target = PathBuf::from(installer_path.trim());

    let canon_dir = updates_dir
        .canonicalize()
        .map_err(|e| format!("Smart updates folder missing: {e}"))?;
    let canon_target = target
        .canonicalize()
        .map_err(|e| format!("Downloaded installer not found: {e}"))?;

    if !canon_target.starts_with(&canon_dir) {
        return Err("Refusing to execute installer outside Lifestone's verified smart_updates directory.".to_string());
    }

    verify_downloaded_installer(&canon_target, None)?;

    // Ensure local Bible DB (both editions) and AI models (Standard only) are safely vaulted before NSIS touches $INSTDIR
    let is_delta_pkg = canon_target
        .file_name()
        .and_then(|n| n.to_str())
        .map(|s| s.to_ascii_lowercase().contains("smart-update"))
        .unwrap_or(false);

    let (bible_ok, _) = sync_bible_db_to_vault(&app);
    if is_delta_pkg && !bible_ok {
        return Err("Offline Bible database could not be vaulted; please use the full installer instead.".to_string());
    }

    if cfg!(feature = "whisper") {
        let (ai_ok, _) = sync_ai_models_to_vault(&app);
        if is_delta_pkg && !ai_ok {
            return Err("Local AI models could not be vaulted; please use the full Standard installer instead.".to_string());
        }
    }

    #[cfg(target_os = "windows")]
    {
        use std::process::Stdio;

        // Strip `\\?\` extended-length device prefix from `canonicalize()` so Windows CreateProcess /
        // ShellExecute and NSIS never reject the path, and launch the visible interactive Windows
        // NSIS Setup Wizard (`/UPDATE` preserves existing `$INSTDIR` vaults & app data while showing
        // Welcome -> Next -> Install -> Finish [x] Run Lifestone).
        let clean_dir = strip_windows_verbatim_prefix(&canon_dir);
        let clean_target = strip_windows_verbatim_prefix(&canon_target);

        let spawn_result = std::process::Command::new(&clean_target)
            .arg("/UPDATE")
            .current_dir(&clean_dir)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn();

        if let Err(primary_err) = spawn_result {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;

            let clean_target_str = clean_target.to_string_lossy().into_owned();
            std::process::Command::new("cmd.exe")
                .args(["/C", "start", "", &clean_target_str, "/UPDATE"])
                .current_dir(&clean_dir)
                .creation_flags(CREATE_NO_WINDOW)
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .spawn()
                .map_err(|fallback_err| {
                    format!(
                        "Failed launching Windows Setup Wizard ({primary_err}; fallback: {fallback_err})"
                    )
                })?;
        }

        let app_for_exit = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(180));
            app_for_exit.exit(0);
        });
        return Ok(());
    }

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&canon_target)
            .spawn()
            .map_err(|e| format!("Failed opening macOS update package: {e}"))?;
        return Ok(());
    }

    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("xdg-open")
            .arg(&canon_target)
            .spawn()
            .map_err(|e| format!("Failed opening Linux update package: {e}"))?;
        return Ok(());
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReleaseAssetDto {
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub browser_download_url: String,
    #[serde(default)]
    pub size: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LatestReleaseDto {
    #[serde(default)]
    pub tag_name: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub body: String,
    #[serde(default)]
    pub published_at: String,
    #[serde(default)]
    pub html_url: String,
    #[serde(default)]
    pub assets: Vec<ReleaseAssetDto>,
}

pub fn parse_github_release_json(body: &str) -> Result<LatestReleaseDto, String> {
    let parsed: LatestReleaseDto = serde_json::from_str(body)
        .map_err(|e| format!("Invalid GitHub release payload: {e}"))?;
    if parsed.tag_name.trim().is_empty() {
        return Err("GitHub release payload is missing tag_name.".to_string());
    }
    Ok(parsed)
}

/// Fetch the latest official Lifestone GitHub release directly from Rust so
/// desktop WebView2 CORS preflight restrictions (`403` on custom headers) never
/// block update checks or Smart Delta detection.
#[tauri::command]
pub async fn check_latest_release() -> Result<LatestReleaseDto, String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .user_agent(format!("Lifestone-Church-AI/{}", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|e| format!("Failed initializing update client: {e}"))?;

    let response = client
        .get(GITHUB_RELEASES_LATEST_URL)
        .header(ACCEPT, "application/vnd.github+json")
        .send()
        .await
        .map_err(|e| format!("Could not reach GitHub Releases: {e}"))?;

    let status = response.status();
    if !status.is_success() {
        return Err(format!("GitHub Releases returned HTTP {status}"));
    }

    let body = response
        .text()
        .await
        .map_err(|e| format!("Failed reading GitHub Releases response: {e}"))?;
    parse_github_release_json(&body)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_sanitize_asset_filename_blocks_traversal() {
        assert_eq!(
            sanitize_asset_filename("Lifestone_1.3.0_x64-smart-update.exe").unwrap(),
            "Lifestone_1.3.0_x64-smart-update.exe"
        );
        assert!(sanitize_asset_filename("../../../evil.exe").is_err());
        assert!(sanitize_asset_filename("   ").is_err());
    }

    #[test]
    fn test_validate_update_url_enforces_official_releases() {
        assert!(validate_update_url(
            "https://github.com/calvaryarmies/Lifestone-church-ai/releases/download/v1.3.0/Lifestone_1.3.0_x64-smart-update.exe"
        )
        .is_ok());
        assert!(validate_update_url("https://evil.example.com/Lifestone_1.3.0_x64-setup.exe").is_err());
        assert!(validate_update_url("http://github.com/calvaryarmies/Lifestone-church-ai/releases/download/v1.3.0/a.exe").is_err());
    }

    #[test]
    fn test_parse_github_release_json_maps_fields_and_assets() {
        let sample = r#"{
            "tag_name": "v1.3.3",
            "name": "Lifestone v1.3.3",
            "body": "Release notes",
            "published_at": "2026-12-14T22:00:00Z",
            "html_url": "https://github.com/calvaryarmies/Lifestone-church-ai/releases/tag/v1.3.3",
            "assets": [
                {
                    "name": "Lifestone_1.3.3_x64-smart-update.exe",
                    "browser_download_url": "https://github.com/calvaryarmies/Lifestone-church-ai/releases/download/v1.3.3/Lifestone_1.3.3_x64-smart-update.exe",
                    "size": 25165824
                }
            ]
        }"#;
        let dto = parse_github_release_json(sample).unwrap();
        assert_eq!(dto.tag_name, "v1.3.3");
        assert_eq!(dto.assets.len(), 1);
        assert_eq!(dto.assets[0].size, 25_165_824);
        assert!(parse_github_release_json("{}").is_err());
    }

    #[test]
    fn strip_windows_verbatim_prefix_converts_drive_and_unc_paths() {
        let verbatim_drive = Path::new(
            r"\\?\C:\Users\User\AppData\Local\com.lifestone.church\smart_updates\Lifestone_1.3.4_x64-smart-update.exe",
        );
        assert_eq!(
            strip_windows_verbatim_prefix(verbatim_drive),
            PathBuf::from(
                r"C:\Users\User\AppData\Local\com.lifestone.church\smart_updates\Lifestone_1.3.4_x64-smart-update.exe"
            )
        );

        let verbatim_unc = Path::new(r"\\?\UNC\fileserver\share\Lifestone_1.3.4_x64-setup.exe");
        assert_eq!(
            strip_windows_verbatim_prefix(verbatim_unc),
            PathBuf::from(r"\\fileserver\share\Lifestone_1.3.4_x64-setup.exe")
        );

        let clean_path = Path::new(r"C:\Users\User\Lifestone.exe");
        assert_eq!(
            strip_windows_verbatim_prefix(clean_path),
            PathBuf::from(r"C:\Users\User\Lifestone.exe")
        );
    }

    #[test]
    fn extract_semver_from_asset_name_parses_standard_and_lite_packages() {
        assert_eq!(
            extract_semver_from_asset_name("Lifestone_1.3.4_x64-smart-update.exe"),
            Some((1, 3, 4))
        );
        assert_eq!(
            extract_semver_from_asset_name("Lifestone.Lite_1.3.5_x64-smart-update.exe"),
            Some((1, 3, 5))
        );
        assert_eq!(extract_semver_from_asset_name("apply-smart-update.ps1"), None);
    }
}
