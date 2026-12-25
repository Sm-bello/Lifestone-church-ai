use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use std::sync::Arc;

use lifestone_bible::{BibleDb, Translation, WorldPackDb, WORLD_TRANSLATION_ID_BASE};

pub struct AppState {
    pub bible_db: Option<BibleDb>,
    pub active_translation_id: i64,
    pub audio_active: Arc<AtomicBool>,
    pub stt_active: Arc<AtomicBool>,
    #[expect(dead_code, reason = "reserved for future Deepgram key injection")]
    pub deepgram_api_key: Option<String>,
    // World Mode isolation state: keeps bundled lifestone.db (IDs 1..=11) strictly untouched.
    pub world_mode_enabled: bool,
    pub world_language: Option<String>,
    pub world_country: Option<String>,
    pub active_world_pack_id: Option<String>,
    pub world_packs_dir: Option<PathBuf>,
    pub world_packs: HashMap<String, WorldPackDb>,
    pub world_pack_id_by_synthetic_id: HashMap<i64, String>,
    pub world_download_cancels: HashMap<String, Arc<AtomicBool>>,
}

impl AppState {
    pub fn new() -> Self {
        Self {
            bible_db: None,
            active_translation_id: 1, // Default to first translation (KJV)
            audio_active: Arc::new(AtomicBool::new(false)),
            stt_active: Arc::new(AtomicBool::new(false)),
            deepgram_api_key: None,
            world_mode_enabled: false,
            world_language: None,
            world_country: None,
            active_world_pack_id: None,
            world_packs_dir: None,
            world_packs: HashMap::new(),
            world_pack_id_by_synthetic_id: HashMap::new(),
            world_download_cancels: HashMap::new(),
        }
    }

    pub fn set_world_packs_dir(&mut self, dir: PathBuf) {
        self.world_packs_dir = Some(dir);
    }

    /// Scan `dir` for `.sqlite` World Mode packs, validate each safely, and load into memory.
    /// Malformed or tampered packs are skipped and logged without disrupting startup.
    pub fn load_world_packs_from_dir(&mut self, dir: &Path) -> Result<usize, String> {
        std::fs::create_dir_all(dir)
            .map_err(|e| format!("Failed to create world packs directory '{}': {e}", dir.display()))?;

        // Clean up any abandoned staging imports on startup
        let staging_dir = dir.join("staging");
        if staging_dir.is_dir() {
            if let Ok(entries) = std::fs::read_dir(&staging_dir) {
                for entry in entries.flatten() {
                    let _ = std::fs::remove_file(entry.path());
                }
            }
        }

        self.world_packs.clear();
        self.world_pack_id_by_synthetic_id.clear();

        let entries = std::fs::read_dir(dir)
            .map_err(|e| format!("Failed to read world packs directory '{}': {e}", dir.display()))?;

        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            let is_sqlite = path
                .extension()
                .and_then(|e| e.to_str())
                .is_some_and(|e| e.eq_ignore_ascii_case("sqlite"));
            if !is_sqlite {
                continue;
            }

            match WorldPackDb::open_validated(&path) {
                Ok(pack) => {
                    let id = pack.manifest.id.clone();
                    let synthetic = pack.synthetic_id;
                    if let Some(existing) = self.world_pack_id_by_synthetic_id.get(&synthetic) {
                        if existing != &id {
                            log::warn!(
                                "[WORLD] Skipping pack '{id}' at {} due to synthetic ID collision with '{existing}'",
                                path.display()
                            );
                            continue;
                        }
                    }
                    log::info!(
                        "[WORLD] Loaded pack '{}' ({}, {}) as synthetic translation ID {}",
                        id,
                        pack.manifest.abbreviation,
                        pack.manifest.language,
                        synthetic
                    );
                    self.world_pack_id_by_synthetic_id.insert(synthetic, id.clone());
                    self.world_packs.insert(id, pack);
                }
                Err(e) => {
                    log::warn!(
                        "[WORLD] Ignored invalid or tampered pack '{}': {e}",
                        path.display()
                    );
                }
            }
        }

        if let Some(active_id) = &self.active_world_pack_id {
            if !self.world_packs.contains_key(active_id) {
                self.active_world_pack_id = None;
            }
        }

        Ok(self.world_packs.len())
    }

    pub fn insert_world_pack(&mut self, pack: WorldPackDb) {
        let id = pack.manifest.id.clone();
        let synthetic_id = pack.synthetic_id;
        self.world_pack_id_by_synthetic_id
            .insert(synthetic_id, id.clone());
        self.world_packs.insert(id, pack);
    }

    pub fn drop_world_pack_handle(&mut self, pack_id: &str) {
        if let Some(removed) = self.world_packs.remove(pack_id) {
            self.world_pack_id_by_synthetic_id
                .remove(&removed.synthetic_id);
        }
    }

    pub fn is_world_mode(&self) -> bool {
        self.world_mode_enabled
    }

    pub fn world_pack_by_synthetic_id(&self, translation_id: i64) -> Option<&WorldPackDb> {
        if translation_id < WORLD_TRANSLATION_ID_BASE {
            return None;
        }
        let pack_id = self.world_pack_id_by_synthetic_id.get(&translation_id)?;
        self.world_packs.get(pack_id)
    }

    pub fn world_translations_for_active_language(&self) -> Vec<Translation> {
        let mut packs: Vec<&WorldPackDb> = self
            .world_packs
            .values()
            .filter(|pack| match self.world_language.as_deref() {
                Some(lang) if !lang.trim().is_empty() => {
                    pack.manifest.language.eq_ignore_ascii_case(lang.trim())
                }
                _ => true,
            })
            .collect();

        packs.sort_by(|a, b| {
            a.manifest
                .abbreviation
                .cmp(&b.manifest.abbreviation)
                .then_with(|| a.manifest.id.cmp(&b.manifest.id))
        });

        packs.into_iter().map(WorldPackDb::to_translation).collect()
    }

    pub fn active_world_pack(&self) -> Option<&WorldPackDb> {
        let lang_matches = |pack: &WorldPackDb| -> bool {
            match self.world_language.as_deref() {
                Some(lang) if !lang.trim().is_empty() => {
                    pack.manifest.language.eq_ignore_ascii_case(lang.trim())
                }
                _ => true,
            }
        };

        if let Some(active_id) = &self.active_world_pack_id {
            if let Some(pack) = self.world_packs.get(active_id) {
                if lang_matches(pack) {
                    return Some(pack);
                }
            }
        }

        let mut matching: Vec<&WorldPackDb> = self
            .world_packs
            .values()
            .filter(|pack| lang_matches(pack))
            .collect();
        matching.sort_by(|a, b| a.manifest.id.cmp(&b.manifest.id));
        matching.into_iter().next()
    }

    pub fn resolve_verse_in_active_mode(
        &self,
        book_number: i32,
        chapter: i32,
        verse: i32,
        fallback_verse_id: Option<i64>,
    ) -> Option<lifestone_bible::Verse> {
        if self.world_mode_enabled {
            let pack = self.active_world_pack()?;
            if book_number > 0 && chapter > 0 && verse > 0 {
                return pack.get_verse(book_number, chapter, verse).ok().flatten();
            }
            return None;
        }

        let db = self.bible_db.as_ref()?;
        if let Some(id) = fallback_verse_id {
            if let Ok(Some(v)) = db.get_verse_by_id(id) {
                return Some(v);
            }
        }
        if book_number > 0 && chapter > 0 && verse > 0 {
            if let Ok(Some(v)) = db.get_verse(self.active_translation_id, book_number, chapter, verse) {
                return Some(v);
            }
        }
        None
    }

    pub fn resolve_chapter_in_active_mode(
        &self,
        book_number: i32,
        chapter: i32,
    ) -> Option<Vec<lifestone_bible::Verse>> {
        if self.world_mode_enabled {
            return self
                .active_world_pack()
                .and_then(|pack| pack.get_chapter(book_number, chapter).ok());
        }
        self.bible_db
            .as_ref()
            .and_then(|db| db.get_chapter(self.active_translation_id, book_number, chapter).ok())
    }

    /// Retrieve a reference to the loaded Bible database, or attempt lazy discovery if not yet loaded.
    pub fn get_or_load_bible_db(&mut self) -> Result<&BibleDb, String> {
        if self.bible_db.is_none() {
            if let Some(path) = find_bible_db_fallback() {
                match BibleDb::open(&path) {
                    Ok(db) => {
                        log::info!("[BIBLE] Bible database lazily opened from {}", path.display());
                        self.bible_db = Some(db);
                    }
                    Err(e) => {
                        log::error!("[BIBLE] Failed to lazily open Bible database at {}: {e}", path.display());
                    }
                }
            }
        }
        self.bible_db
            .as_ref()
            .ok_or_else(|| "Bible database not loaded. Please ensure lifestone.db is available.".to_string())
    }
}

/// Fallback candidate path finder for `lifestone.db`.
/// Checks executable directory, bundled resource paths, and standard AppData locations.
pub fn find_bible_db_fallback() -> Option<std::path::PathBuf> {
    let mut candidates = Vec::new();

    // 1. Executable parent directory & subdirectories (prefer Tauri v2 bundled `_up_/data/lifestone.db` over legacy root copy)
    if let Ok(current_exe) = std::env::current_exe() {
        if let Some(exe_dir) = current_exe.parent() {
            candidates.push(exe_dir.join("_up_").join("data").join("lifestone.db"));
            candidates.push(exe_dir.join("data").join("lifestone.db"));
            candidates.push(exe_dir.join("resources").join("_up_").join("data").join("lifestone.db"));
            candidates.push(exe_dir.join("resources").join("data").join("lifestone.db"));
            candidates.push(exe_dir.join("resources").join("lifestone.db"));
            candidates.push(exe_dir.join("lifestone.db"));
            // macOS `.app/Contents/MacOS/<bin>` -> `../Resources/...`
            if let Some(contents_dir) = exe_dir.parent() {
                let res = contents_dir.join("Resources");
                candidates.push(res.join("_up_").join("data").join("lifestone.db"));
                candidates.push(res.join("data").join("lifestone.db"));
                candidates.push(res.join("lifestone.db"));
            }
        }
    }

    // 2. User Local AppData on Windows (vaulted Bible DB from Smart Updates + bundled paths)
    if let Ok(local_appdata) = std::env::var("LOCALAPPDATA") {
        let vault_db = std::path::PathBuf::from(&local_appdata)
            .join("com.lifestone.church")
            .join("bible_vault")
            .join("lifestone.db");
        candidates.push(vault_db);

        let p = std::path::PathBuf::from(local_appdata).join("Lifestone");
        candidates.push(p.join("_up_").join("data").join("lifestone.db"));
        candidates.push(p.join("data").join("lifestone.db"));
        candidates.push(p.join("lifestone.db"));
    }

    // 3. User Roaming AppData on Windows
    if let Ok(appdata) = std::env::var("APPDATA") {
        let p1 = std::path::PathBuf::from(&appdata).join("com.lifestone.church");
        candidates.push(p1.join("lifestone.db"));
        let p2 = std::path::PathBuf::from(&appdata).join("Lifestone");
        candidates.push(p2.join("lifestone.db"));
    }

    // 4. macOS Application Support & Linux XDG data directories
    if let Ok(home) = std::env::var("HOME") {
        let mac_support = std::path::PathBuf::from(&home)
            .join("Library")
            .join("Application Support")
            .join("com.lifestone.church");
        candidates.push(mac_support.join("bible_vault").join("lifestone.db"));
        candidates.push(mac_support.join("lifestone.db"));

        let xdg_base = std::env::var("XDG_DATA_HOME")
            .map(std::path::PathBuf::from)
            .unwrap_or_else(|_| std::path::PathBuf::from(&home).join(".local").join("share"));
        let linux_data = xdg_base.join("com.lifestone.church");
        candidates.push(linux_data.join("bible_vault").join("lifestone.db"));
        candidates.push(linux_data.join("lifestone.db"));
    }

    // 5. Development workspace fallback
    candidates.push(
        std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../data/lifestone.db")
    );

    for candidate in candidates {
        if candidate.is_file() {
            return Some(candidate);
        }
    }

    None
}
