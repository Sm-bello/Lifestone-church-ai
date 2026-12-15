mod commands;
mod events;
mod memstats;
mod state;

use std::sync::Mutex;

#[tauri::command]
#[expect(clippy::needless_pass_by_value, reason = "tauri command requires owned String")]
fn open_external_url(url: String) -> Result<(), String> {
    if !url.starts_with("https://") && !url.starts_with("http://") {
        return Err("Only http/https URLs are allowed".to_string());
    }

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;

        let mut chrome_paths = vec![
            std::path::PathBuf::from(r"C:\Program Files\Google\Chrome\Application\chrome.exe"),
            std::path::PathBuf::from(
                r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
            ),
        ];
        if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
            chrome_paths.push(
                std::path::PathBuf::from(local_app_data)
                    .join(r"Google\Chrome\Application\chrome.exe"),
            );
        }

        for chrome in chrome_paths {
            if chrome.exists()
                && std::process::Command::new(&chrome)
                    .arg(&url)
                    .spawn()
                    .is_ok()
            {
                return Ok(());
            }
        }

        std::process::Command::new("cmd")
            .args(["/C", "start", "", &url])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| e.to_string())?;
    }

    #[cfg(target_os = "macos")]
    {
        if !std::process::Command::new("open")
            .args(["-a", "Google Chrome", &url])
            .status()
            .is_ok_and(|s| s.success())
        {
            std::process::Command::new("open")
                .arg(&url)
                .spawn()
                .map_err(|e| e.to_string())?;
        }
    }

    #[cfg(target_os = "linux")]
    {
        if std::process::Command::new("google-chrome")
            .arg(&url)
            .spawn()
            .is_err()
        {
            std::process::Command::new("xdg-open")
                .arg(&url)
                .spawn()
                .map_err(|e| e.to_string())?;
        }
    }

    Ok(())
}

#[expect(clippy::too_many_lines, reason = "app setup is inherently complex")]
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(
            tauri_plugin_log::Builder::new()
                .level(tauri_plugin_log::log::LevelFilter::Info)
                .build(),
        )
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_store::Builder::new().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .manage(Mutex::new(state::AppState::new()))
        .manage(Mutex::new(lifestone_detection::DetectionPipeline::new()))
        .manage(Mutex::new(lifestone_broadcast::ndi::NdiRuntime::default()))
        .manage(Mutex::new(lifestone_detection::DirectDetector::new()))
        .manage(Mutex::new(lifestone_detection::DetectionMerger::new()))
        .manage(Mutex::new(lifestone_detection::ReadingMode::new()))
        .manage(Mutex::new(commands::remote::OscRuntime::new()))
        .manage(Mutex::new(commands::remote::HttpRuntime::new()))
        .invoke_handler(tauri::generate_handler![
            commands::bible::list_translations,
            commands::bible::list_books,
            commands::bible::get_chapter,
            commands::bible::get_verse,
            commands::bible::search_verses,
            commands::bible::get_translation_verses_for_search,
            commands::bible::get_cross_references,
            commands::bible::get_active_translation,
            commands::bible::set_active_translation,
            commands::bible::reload_bible_db,
            commands::detection::detect_verses,
            commands::detection::detection_status,
            commands::detection::semantic_search,
            commands::detection::toggle_paraphrase_detection,
            commands::detection::reading_mode_status,
            commands::detection::stop_reading_mode,
            commands::audio::get_audio_devices,
            commands::audio::get_audio_output_devices,
            commands::stt::start_transcription,
            commands::stt::stop_transcription,
            commands::broadcast::list_monitors,
            commands::broadcast::get_hdmi_display_diagnostics,
            commands::broadcast::set_windows_display_extend_mode,
            commands::broadcast::ensure_broadcast_window,
            commands::broadcast::open_broadcast_window,
            commands::broadcast::close_broadcast_window,
            commands::broadcast::start_ndi,
            commands::broadcast::stop_ndi,
            commands::broadcast::get_ndi_status,
            commands::broadcast::push_ndi_frame,
            commands::broadcast::push_to_ppt,
            commands::broadcast::clear_ppt_verse,
            commands::broadcast::get_ppt_status,
            commands::broadcast::import_theme_background_video,
            commands::broadcast::read_theme_background_video,
            commands::remote::start_osc,
            commands::remote::stop_osc,
            commands::remote::get_osc_status,
            commands::remote::start_http,
            commands::remote::stop_http,
            commands::remote::get_http_status,
            commands::remote::update_remote_status,
            commands::sessions::ensure_sessions_dir,
            commands::sessions::list_sessions,
            commands::sessions::save_session,
            commands::sessions::load_session,
            commands::sessions::delete_session,
            commands::world::world_get_state,
            commands::world::world_set_mode,
            commands::world::world_fetch_catalog,
            commands::world::world_get_cached_catalog,
            commands::world::world_list_installed_packs,
            commands::world::world_download_pack,
            commands::world::world_cancel_download,
            commands::world::world_inspect_import_file,
            commands::world::world_accept_import_pack,
            commands::world::world_reject_import_preview,
            commands::world::world_delete_pack,
            commands::updater::get_build_edition,
            commands::updater::check_latest_release,
            commands::updater::get_smart_update_disk_state,
            commands::updater::start_smart_update_download,
            commands::updater::cancel_smart_update_download,
            commands::updater::apply_smart_update,
            open_external_url,
        ])
        .setup(|app| {
            use tauri::Manager;

            memstats::spawn();

            let db_path = app
                .path()
                .resource_dir()
                .ok()
                .and_then(|p| {
                    // Prefer Tauri v2 bundled resource paths (`_up_/data/lifestone.db` and `data/lifestone.db`)
                    // before legacy root `lifestone.db` so upgrading users always load the newest bundled database.
                    let up_data = p.join("_up_").join("data").join("lifestone.db");
                    if up_data.is_file() {
                        return Some(up_data);
                    }
                    let data = p.join("data").join("lifestone.db");
                    if data.is_file() {
                        return Some(data);
                    }
                    let direct = p.join("lifestone.db");
                    if direct.is_file() {
                        return Some(direct);
                    }
                    None
                })
                .or_else(|| commands::updater::resolve_vaulted_bible_db(app.handle()))
                .or_else(state::find_bible_db_fallback);

            if let Some(path) = db_path {
                match lifestone_bible::BibleDb::open(&path) {
                    Ok(bible_db) => {
                        let managed_state = app.state::<Mutex<state::AppState>>();
                        let mut state = managed_state.lock().unwrap();
                        state.bible_db = Some(bible_db);
                        drop(state);
                        log::info!("Bible database loaded successfully from {}", path.display());
                    }
                    Err(e) => {
                        log::error!("Failed to open Bible database at {}: {e}", path.display());
                    }
                }
            } else {
                log::warn!("Bible database not found in resource dir or fallback paths");
            }

            if let Ok(app_data) = app.path().app_data_dir() {
                let world_dir = app_data.join("world_packs");
                let managed_state = app.state::<Mutex<state::AppState>>();
                let mut state = managed_state.lock().unwrap();
                state.set_world_packs_dir(world_dir.clone());
                match state.load_world_packs_from_dir(&world_dir) {
                    Ok(count) => log::info!("[WORLD] Loaded {count} installed World Mode pack(s) from {}", world_dir.display()),
                    Err(e) => log::warn!("[WORLD] Failed scanning World Mode packs: {e}"),
                }
            }

            // Asynchronously preserve bundled Bible DB (Lite & Standard) + AI models (Standard)
            // into persistent vaults so future Smart In-App Updates stay ~16–26 MB.
            {
                let vault_handle = app.handle().clone();
                std::thread::spawn(move || {
                    let (bible_ok, bible_bytes) = commands::updater::sync_bible_db_to_vault(&vault_handle);
                    let (ai_ok, ai_bytes) = commands::updater::sync_ai_models_to_vault(&vault_handle);
                    if bible_ok || ai_ok {
                        log::info!(
                            "[UPDATER] Smart Update Vault ready (Bible DB: {:.1} MB, AI models: {:.1} MB)",
                            bible_bytes as f64 / 1_048_576.0,
                            ai_bytes as f64 / 1_048_576.0
                        );
                    }
                });
            }

            #[cfg(feature = "onnx")]
            let base_dir = app
                .path()
                .resource_dir()
                .ok()
                .filter(|p| p.join("models").exists())
                .unwrap_or_else(|| {
                    std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..")
                });
            #[cfg(feature = "onnx")]
            let model_path = {
                let minilm = base_dir.join("models/minilm-onnx/onnx/model.onnx");
                if minilm.exists() {
                    log::info!("[ONNX] Using MiniLM embedding model: {}", minilm.display());
                    minilm
                } else if let Some(vault_minilm) = commands::updater::resolve_vaulted_onnx_model(app.handle()) {
                    log::info!("[ONNX] Using vaulted MiniLM embedding model: {}", vault_minilm.display());
                    vault_minilm
                } else {
                    let int8 = base_dir.join("models/qwen3-embedding-0.6b-int8/model_quantized.onnx");
                    let fp32 = base_dir.join("models/qwen3-embedding-0.6b/model.onnx");
                    if int8.exists() {
                        log::info!("[ONNX] Using INT8 quantized ONNX model");
                        int8
                    } else if fp32.exists() {
                        log::info!("[ONNX] Using FP32 ONNX model (INT8 not found)");
                        fp32
                    } else {
                        log::info!("[ONNX] Using FP32 ONNX model (INT8 not found)");
                        fp32
                    }
                }
            };
            #[cfg(feature = "onnx")]
            let tokenizer_path = base_dir.join("models/qwen3-embedding-0.6b/tokenizer.json");
            #[cfg(feature = "onnx")]
            let embeddings_path = base_dir.join("embeddings/kjv-qwen3-0.6b.bin");
            #[cfg(feature = "onnx")]
            let ids_path = base_dir.join("embeddings/kjv-qwen3-0.6b-ids.bin");

            #[cfg(feature = "onnx")]
            if model_path.exists() && tokenizer_path.exists() {
                use lifestone_detection::semantic::embedder::TextEmbedder;
                #[cfg(feature = "vector-search")]
                use lifestone_detection::semantic::index::VectorIndex;

                match lifestone_detection::OnnxEmbedder::load(&model_path, &tokenizer_path) {
                    Ok(embedder) => {
                        log::info!("ONNX embedding model loaded");
                        let managed_pipeline = app.state::<Mutex<lifestone_detection::DetectionPipeline>>();
                        let mut pipeline = managed_pipeline.lock().unwrap();

                        #[cfg(feature = "vector-search")]
                        if embeddings_path.exists() && ids_path.exists() {
                            let dim = embedder.dimension();
                            match lifestone_detection::HnswVectorIndex::load(&embeddings_path, &ids_path, dim) {
                                Ok(index) => {
                                    log::info!("Verse embeddings loaded ({} vectors)", index.len());
                                    pipeline.set_semantic(
                                        lifestone_detection::SemanticDetector::new(
                                            Box::new(embedder),
                                            Box::new(index),
                                        ),
                                    );
                                }
                                Err(e) => {
                                    log::warn!("Failed to load verse embeddings: {e}");
                                }
                            }
                        } else {
                            log::info!("No pre-computed verse embeddings found. Run 'bun run export:verses' then the precompute binary.");
                        }
                    }
                    Err(e) => {
                        log::warn!("Failed to load ONNX model: {e}");
                    }
                }
            } else {
                log::info!("ONNX model not found. Semantic search disabled. Run 'bun run download:model' to download.");
            }

            #[cfg(not(feature = "onnx"))]
            {
                log::info!("[DETECTION] Running in Lite / Compatibility mode: Direct high-speed scripture matching active.");
            }

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
