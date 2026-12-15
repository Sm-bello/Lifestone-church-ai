# Lifestone — Agent Engineering & Release Playbook

This file applies to every AI coding agent working anywhere inside `lifestone`. Follow this exact flow for every feature, fix, or version release so every existing app runner receives clean, automatic in-app **Smart Updates** after a push to `main`.

---

## 1. Mandatory Release & Smart-Update Flow

Whenever preparing a new release (`X.Y.Z`) to ship to Lifestone users:

### A. Version Bump Checklist (Keep All in Sync)
Bump the semantic version `X.Y.Z` across **all** of these files:
1. `package.json` (`"version"`)
2. `src-tauri/Cargo.toml` (`[package] version`)
3. `src-tauri/tauri.conf.json` (`"version"`)
4. `src/hooks/use-build-edition.ts` (`DEFAULT_EDITION_INFO.appVersion`)
5. `src/stores/update-store.ts` (`FALLBACK_VERSION`)
6. `src/stores/feedback-store.ts` (`appVersion` fields + `compareVersions(..., "X.Y.Z")`)
7. `src/components/controls/transport-bar.tsx` (`lifestone_vX_Y_Z_announcement_seen` + toast & Bell tooltips)
8. `src/components/update-dialog.tsx` (`vX.Y.Z` Feature Spotlight Card)
9. `src/components/command-center-dialog.tsx` (`releaseVersion` & `appVersion`)
10. `src/components/feedback-dialog.tsx` (`vX.Y.Z` badge)
11. `web/app/api/feedback/route.ts` (`LATEST_RELEASE_BROADCAST_NOTICE`: `id`, `releaseVersion`, `text`)
12. `web/app/_components/ui/download-button.tsx` (`CURRENT_VERSION` & `DEFAULT_URLS`)
13. `web/app/_components/sections/hero-section.tsx` (`NEW IN vX.Y.Z` banner)
14. `web/app/_components/seo/structured-data.tsx` (`downloadUrl`, `installUrl`, `softwareVersion`)

---

## 2. Non-Negotiable Smart Update & Edition Invariants

1. **Native CORS-Free Release Check:**
   - Desktop update checks (`src/stores/update-store.ts`) MUST call Tauri `check_latest_release` (`src-tauri/src/commands/updater.rs`) first using native `reqwest`.
   - The browser `fetch()` fallback MUST NEVER send non-safelisted CORS headers like `Cache-Control` or `Pragma` to `api.github.com` (WebView2 preflight `OPTIONS` gets rejected with `HTTP 403`).
   - Failed checks MUST populate `checkError` and show an error state — never silently report *"You are currently running the latest official release"*.

2. **Strict Standard vs. Lite Smart-Update Isolation (`selectSmartUpdateAsset`):**
   - **Standard GPU Edition** upgrades via `Lifestone_<ver>_x64-smart-update.exe` (~24 MB) ONLY when both `aiVaultReady` (`ai_models_vault`) and `bibleVaultReady` (`bible_vault/lifestone.db`) are true; otherwise it falls back to `Lifestone_<ver>_x64-setup.exe` (~317 MB).
   - **Lifestone Lite Edition** upgrades via `Lifestone.Lite_<ver>_x64-smart-update.exe` (~19 MB) ONLY when `bibleVaultReady` is true; otherwise it falls back to `Lifestone.Lite_<ver>_x64-setup.exe` (~47 MB).
   - NEVER cross-upgrade Standard runners onto Lite packages or Lite runners onto Standard packages.
   - Keep `"resources": []` in both `src-tauri/tauri.windows-smart-update.conf.json` and `src-tauri/tauri.windows-lite-smart-update.conf.json`.

3. **Website Download Safety (`web/app/_components/ui/download-button.tsx`):**
   - `resolveReleaseUrls()` MUST exclude `smart-update` for both Standard and Lite fresh web installers.
   - Windows Download triggers across Hero, Navbar, Pricing, and Final CTA open `<EditionDownloadModal />` so visitors always see the current Standard (~317 MB) vs. Lite (~47 MB) choice.

---

## 3. Security & Data Integrity Rules

- **NEVER commit secrets or local overrides:** Keep `.env.local` (e.g. `BIBLE_BRAIN_API_KEY`) and `data/lifestone.full.db` untracked. Always run `git grep` on staged diffs before committing and never use blind `git add .`.
- **NEVER alter default Bible data:** Keep `data/lifestone.db` and default translation IDs `1–11` untouched; World Mode packs live in isolated read-only SQLite files.

---

## 4. Required Verification & Post-Push Release Check

Before pushing to `main`:
1. `bun run typecheck` (0 errors)
2. `bunx vitest run` (all tests pass)
3. `bun run web:build` (static export succeeds)
4. Rust `cargo check` (clean build)

After `git push origin main`:
1. Monitor `.github/workflows/release.yml` (`publish`) and `.github/workflows/deploy-web.yml` (`Deploy web to GitHub Pages`) until both finish **`completed / success`** (`publish-macos` runs only on manual `workflow_dispatch`).
2. Verify `https://api.github.com/repos/calvaryarmies/Lifestone-church-ai/releases/latest` serves `tag_name: vX.Y.Z` with **all 7 assets** including:
   - `Lifestone_<ver>_x64-smart-update.exe` (~24 MB)
   - `Lifestone.Lite_<ver>_x64-smart-update.exe` (~19 MB)
   - `Lifestone_<ver>_x64-setup.exe` (~317 MB) & `.msi`
   - `Lifestone.Lite_<ver>_x64-setup.exe` (~47 MB)
   - Linux `.deb` & `.AppImage`
3. Only announce the update is ready for app runners once both `*-smart-update.exe` packages are verified live on `releases/latest`.
