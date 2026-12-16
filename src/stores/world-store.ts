import { create } from "zustand"
import { invoke } from "@tauri-apps/api/core"
import { listen, type UnlistenFn } from "@tauri-apps/api/event"
import { load } from "@tauri-apps/plugin-store"
import { useBibleStore } from "./bible-store"
import type { Translation } from "@/types"
import type {
  WorldCatalog,
  WorldCatalogEntry,
  WorldCatalogFetchResult,
  WorldDownloadProgressEvent,
  WorldImportPreview,
  WorldModeStateDto,
  WorldPackManifest,
} from "@/types/world"

interface PersistedWorldPrefs {
  enabled: boolean
  language: string | null
  country: string | null
  activePackId: string | null
}

interface WorldStoreState {
  enabled: boolean
  language: string | null
  country: string | null
  activePackId: string | null
  activeSyntheticId: number | null
  installedPacks: WorldPackManifest[]
  catalog: WorldCatalog | null
  catalogFromCache: boolean
  catalogError: string | null
  isCatalogLoading: boolean
  isPickerOpen: boolean
  downloadProgressByPackId: Record<string, WorldDownloadProgressEvent>
  importPreview: WorldImportPreview | null
  importError: string | null
  isInspectingImport: boolean
  packsDir: string

  setPickerOpen: (open: boolean) => void
  clearImportState: () => void
  toggleWorldMode: (enabled?: boolean) => Promise<void>
  selectCountry: (countryCode: string | null, defaultLanguage?: string | null) => Promise<void>
  selectLanguage: (languageCode: string | null) => Promise<void>
  selectActivePack: (packId: string | null) => Promise<void>
  fetchCatalog: (forceNetwork?: boolean) => Promise<void>
  downloadPack: (entry: WorldCatalogEntry) => Promise<WorldPackManifest | null>
  cancelDownload: (packId: string) => Promise<void>
  inspectImportFile: (sourcePath: string) => Promise<WorldImportPreview | null>
  acceptImportPack: () => Promise<WorldPackManifest | null>
  rejectImportPreview: () => Promise<void>
  deletePack: (packId: string) => Promise<void>
  refreshBibleViewsFromBackend: () => Promise<void>
  syncFromDto: (dto: WorldModeStateDto) => void
  getActiveWorldPack: () => WorldPackManifest | null
  getWorldPackBySyntheticId: (syntheticId: number) => WorldPackManifest | null
}

const STORE_FILE = "world-mode.json"

async function savePersistedWorldPrefs(prefs: PersistedWorldPrefs): Promise<void> {
  try {
    const store = await load(STORE_FILE, { autoSave: false })
    await store.set("prefs", prefs)
    await store.save()
  } catch {
    // Non-fatal outside Tauri runtime (e.g. unit tests)
  }
}

async function loadPersistedWorldPrefs(): Promise<PersistedWorldPrefs | null> {
  try {
    const store = await load(STORE_FILE, { autoSave: false })
    const raw = await store.get<Partial<PersistedWorldPrefs>>("prefs")
    if (!raw || typeof raw !== "object") return null
    return {
      enabled: raw.enabled === true,
      language: typeof raw.language === "string" && raw.language.trim() ? raw.language.trim() : null,
      country: typeof raw.country === "string" && raw.country.trim() ? raw.country.trim().toUpperCase() : null,
      activePackId:
        typeof raw.activePackId === "string" && raw.activePackId.trim()
          ? raw.activePackId.trim()
          : null,
    }
  } catch {
    return null
  }
}

let progressUnlisten: UnlistenFn | null = null

export async function initWorldDownloadProgressListener(): Promise<void> {
  if (progressUnlisten) return
  try {
    progressUnlisten = await listen<WorldDownloadProgressEvent>(
      "world:download-progress",
      (event) => {
        const payload = event.payload
        useWorldStore.setState((s) => ({
          downloadProgressByPackId: {
            ...s.downloadProgressByPackId,
            [payload.packId]: payload,
          },
        }))
      }
    )
  } catch {
    // Running outside Tauri
  }
}

export async function hydrateWorldStore(): Promise<void> {
  await initWorldDownloadProgressListener()
  try {
    const prefs = await loadPersistedWorldPrefs()
    let dto: WorldModeStateDto
    if (prefs) {
      dto = await invoke<WorldModeStateDto>("world_set_mode", {
        enabled: prefs.enabled,
        language: prefs.language,
        country: prefs.country,
        activePackId: prefs.activePackId,
      })
    } else {
      dto = await invoke<WorldModeStateDto>("world_get_state")
    }
    useWorldStore.getState().syncFromDto(dto)

    const cached = await invoke<WorldCatalog | null>("world_get_cached_catalog").catch(() => null)
    if (cached) {
      useWorldStore.setState({ catalog: cached, catalogFromCache: true })
    }
  } catch {
    // Non-fatal in Vitest / web preview without Tauri
  }
}

async function applyWorldModeToBackend(next: PersistedWorldPrefs): Promise<WorldModeStateDto | null> {
  try {
    const dto = await invoke<WorldModeStateDto>("world_set_mode", {
      enabled: next.enabled,
      language: next.language,
      country: next.country,
      activePackId: next.activePackId,
    })
    useWorldStore.getState().syncFromDto(dto)
    await savePersistedWorldPrefs({
      enabled: dto.enabled,
      language: dto.language,
      country: dto.country,
      activePackId: dto.activePackId,
    })
    await useWorldStore.getState().refreshBibleViewsFromBackend()
    return dto
  } catch (err) {
    console.warn("[world] Failed updating World Mode state:", err)
    return null
  }
}

export const useWorldStore = create<WorldStoreState>((set, get) => ({
  enabled: false,
  language: null,
  country: null,
  activePackId: null,
  activeSyntheticId: null,
  installedPacks: [],
  catalog: null,
  catalogFromCache: false,
  catalogError: null,
  isCatalogLoading: false,
  isPickerOpen: false,
  downloadProgressByPackId: {},
  importPreview: null,
  importError: null,
  isInspectingImport: false,
  packsDir: "",

  setPickerOpen: (isPickerOpen) => {
    set({ isPickerOpen })
    if (isPickerOpen && (!get().catalog || get().catalogFromCache) && !get().isCatalogLoading) {
      void get().fetchCatalog()
    }
  },

  clearImportState: () => set({ importPreview: null, importError: null, isInspectingImport: false }),

  syncFromDto: (dto) =>
    set({
      enabled: dto.enabled,
      language: dto.language,
      country: dto.country,
      activePackId: dto.activePackId,
      activeSyntheticId: dto.activeSyntheticId,
      installedPacks: dto.installedPacks,
      packsDir: dto.packsDir,
    }),

  getActiveWorldPack: () => {
    const s = get()
    if (!s.enabled) return null
    if (s.activePackId) {
      const exact = s.installedPacks.find((p) => p.id === s.activePackId)
      if (exact) return exact
    }
    if (s.language) {
      return (
        s.installedPacks.find(
          (p) => p.language.toLowerCase() === s.language?.toLowerCase()
        ) ?? null
      )
    }
    return s.installedPacks[0] ?? null
  },

  getWorldPackBySyntheticId: (syntheticId) => {
    const s = get()
    if (s.activeSyntheticId === syntheticId && s.activePackId) {
      return s.installedPacks.find((p) => p.id === s.activePackId) ?? null
    }
    return s.getActiveWorldPack()
  },

  refreshBibleViewsFromBackend: async () => {
    const bible = useBibleStore.getState()
    const [translations, activeId] = await Promise.all([
      invoke<Translation[]>("list_translations"),
      invoke<number>("get_active_translation"),
    ])

    bible.setTranslations(translations)

    const resolvedId =
      translations.some((t) => t.id === activeId)
        ? activeId
        : translations[0]?.id ?? activeId

    bible.setActiveTranslation(resolvedId)

    if (resolvedId !== activeId && resolvedId > 0) {
      await invoke("set_active_translation", { translationId: resolvedId }).catch(() => {})
    }

    if (resolvedId <= 0 || translations.length === 0) {
      bible.setBooks([])
      bible.setCurrentChapter([])
      bible.selectVerse(null)
      bible.setSearchResults([])
    } else {
      bible.setSearchResults([])
    }
  },

  toggleWorldMode: async (forceValue) => {
    const s = get()
    const nextEnabled = typeof forceValue === "boolean" ? forceValue : !s.enabled
    const openPickerOnEnable = nextEnabled && s.installedPacks.length === 0
    await applyWorldModeToBackend({
      enabled: nextEnabled,
      language: s.language,
      country: s.country,
      activePackId: s.activePackId,
    })
    if (nextEnabled) {
      if (openPickerOnEnable || !s.language) {
        set({ isPickerOpen: true })
      }
      if ((!get().catalog || get().catalogFromCache) && !get().isCatalogLoading) {
        void get().fetchCatalog()
      }
    }
  },

  selectCountry: async (countryCode, suggestedLanguage) => {
    const s = get()
    const nextCountry = countryCode ? countryCode.toUpperCase() : null
    // Country is a helpful shortcut that suggests a language if none selected or if requested
    const nextLang =
      suggestedLanguage !== undefined ? suggestedLanguage : s.language
    const matchingPack = nextLang
      ? s.installedPacks.find((p) => p.language.toLowerCase() === nextLang.toLowerCase())?.id ?? null
      : s.activePackId
    await applyWorldModeToBackend({
      enabled: s.enabled,
      language: nextLang,
      country: nextCountry,
      activePackId: matchingPack,
    })
  },

  selectLanguage: async (languageCode) => {
    const s = get()
    const nextLang = languageCode ? languageCode.trim().toLowerCase() : null
    const matchingPack = nextLang
      ? s.installedPacks.find((p) => p.language.toLowerCase() === nextLang)?.id ?? null
      : s.activePackId
    await applyWorldModeToBackend({
      enabled: s.enabled,
      language: nextLang,
      country: s.country,
      activePackId: matchingPack,
    })
  },

  selectActivePack: async (packId) => {
    const s = get()
    const pack = s.installedPacks.find((p) => p.id === packId)
    await applyWorldModeToBackend({
      enabled: s.enabled,
      language: pack ? pack.language : s.language,
      country: s.country,
      activePackId: packId,
    })
  },

  fetchCatalog: async () => {
    set({ isCatalogLoading: true, catalogError: null })
    try {
      const res = await invoke<WorldCatalogFetchResult>("world_fetch_catalog")
      set({
        catalog: res.catalog,
        catalogFromCache: res.fromCache,
        catalogError: res.fromCache
          ? "Offline mode: showing cached translation catalog."
          : null,
        isCatalogLoading: false,
      })
    } catch (err) {
      const cached = await invoke<WorldCatalog | null>("world_get_cached_catalog").catch(
        () => null
      )
      set({
        catalog: cached,
        catalogFromCache: Boolean(cached),
        catalogError: err instanceof Error ? err.message : String(err),
        isCatalogLoading: false,
      })
    }
  },

  downloadPack: async (entry) => {
    set((s) => ({
      downloadProgressByPackId: {
        ...s.downloadProgressByPackId,
        [entry.id]: {
          packId: entry.id,
          downloadedBytes: 0,
          totalBytes: entry.sizeBytes,
          status: "downloading",
          resumedFromBytes: 0,
          error: null,
        },
      },
    }))

    try {
      const manifest = await invoke<WorldPackManifest>("world_download_pack", {
        packId: entry.id,
        downloadUrl: entry.downloadUrl,
        sha256: entry.sha256,
        sizeBytes: entry.sizeBytes,
        packVersion: entry.packVersion,
      })
      const dto = await invoke<WorldModeStateDto>("world_get_state")
      get().syncFromDto(dto)
      await applyWorldModeToBackend({
        enabled: true,
        language: manifest.language,
        country: get().country,
        activePackId: manifest.id,
      })
      return manifest
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      set((s) => {
        const prev = s.downloadProgressByPackId[entry.id]
        return {
          downloadProgressByPackId: {
            ...s.downloadProgressByPackId,
            [entry.id]: {
              packId: entry.id,
              downloadedBytes: prev?.downloadedBytes ?? 0,
              totalBytes: entry.sizeBytes,
              status: msg.toLowerCase().includes("paused") ? "cancelled" : "failed",
              resumedFromBytes: prev?.resumedFromBytes ?? 0,
              error: msg,
            },
          },
        }
      })
      return null
    }
  },

  cancelDownload: async (packId) => {
    await invoke<boolean>("world_cancel_download", { packId }).catch(() => false)
  },

  inspectImportFile: async (sourcePath) => {
    set({ isInspectingImport: true, importError: null, importPreview: null })
    try {
      const preview = await invoke<WorldImportPreview>("world_inspect_import_file", {
        sourcePath,
      })
      set({ importPreview: preview, isInspectingImport: false, importError: null })
      return preview
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      set({ importPreview: null, isInspectingImport: false, importError: msg })
      return null
    }
  },

  acceptImportPack: async () => {
    const preview = get().importPreview
    if (!preview) return null
    try {
      const manifest = await invoke<WorldPackManifest>("world_accept_import_pack", {
        stagingToken: preview.stagingToken,
      })
      set({ importPreview: null, importError: null })
      const dto = await invoke<WorldModeStateDto>("world_get_state")
      get().syncFromDto(dto)
      await applyWorldModeToBackend({
        enabled: true,
        language: manifest.language,
        country: get().country,
        activePackId: manifest.id,
      })
      return manifest
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      set({ importError: msg })
      return null
    }
  },

  rejectImportPreview: async () => {
    const preview = get().importPreview
    set({ importPreview: null, importError: null })
    if (preview) {
      await invoke("world_reject_import_preview", {
        stagingToken: preview.stagingToken,
      }).catch(() => {})
    }
  },

  deletePack: async (packId) => {
    const dto = await invoke<WorldModeStateDto>("world_delete_pack", { packId })
    get().syncFromDto(dto)
    if (get().enabled) {
      await get().refreshBibleViewsFromBackend()
    }
  },
}))
