import { create } from "zustand"
import { invoke } from "@tauri-apps/api/core"
import { listen, type UnlistenFn } from "@tauri-apps/api/event"
import { load } from "@tauri-apps/plugin-store"
import { toast } from "sonner"
import { useBibleStore } from "./bible-store"
import { useBroadcastStore } from "./broadcast-store"
import { useTranscriptStore } from "./transcript-store"
import {
  getAvailablePackUpdates,
  isConnectionLikelyMetered,
  WORLD_CATALOG_AUTO_CHECK_INTERVAL_MS,
} from "@/lib/world-pack-updates"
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
  autoUpdateInstalledPacks: boolean
  lastCatalogCheckAt: number | null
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
  autoUpdateInstalledPacks: boolean
  lastCatalogCheckAt: number | null
  isAutoUpdatingPacks: boolean
  pendingIdleUpdateIds: string[]
  autoUpdateDeferredReason: "live" | "metered" | null

  setPickerOpen: (open: boolean) => void
  clearImportState: () => void
  toggleWorldMode: (enabled?: boolean) => Promise<void>
  selectCountry: (countryCode: string | null, defaultLanguage?: string | null) => Promise<void>
  selectLanguage: (languageCode: string | null) => Promise<void>
  selectActivePack: (packId: string | null) => Promise<void>
  fetchCatalog: (forceNetwork?: boolean) => Promise<void>
  downloadPack: (entry: WorldCatalogEntry) => Promise<WorldPackManifest | null>
  updatePackQuietly: (entry: WorldCatalogEntry) => Promise<WorldPackManifest | null>
  updateAllInstalledPacks: () => Promise<number>
  setAutoUpdateInstalledPacks: (enabled: boolean) => Promise<void>
  runQuietInstalledPackUpdates: (options?: {
    bypassLiveCheck?: boolean
    bypassMeteredCheck?: boolean
  }) => Promise<{ updated: WorldPackManifest[]; deferred: "live" | "metered" | null }>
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
      autoUpdateInstalledPacks: raw.autoUpdateInstalledPacks === true,
      lastCatalogCheckAt:
        typeof raw.lastCatalogCheckAt === "number" && Number.isFinite(raw.lastCatalogCheckAt)
          ? raw.lastCatalogCheckAt
          : null,
    }
  } catch {
    return null
  }
}

let progressUnlisten: UnlistenFn | null = null
let idleListenersInitialized = false
let startupCheckTimer: ReturnType<typeof setTimeout> | null = null

function isProjectionBusy(): boolean {
  try {
    const b = useBroadcastStore.getState()
    const t = useTranscriptStore.getState()
    return Boolean(b.isLive || b.liveVerse !== null || t.isTranscribing)
  } catch {
    return false
  }
}

export function initWorldIdleUpdateListener(): void {
  if (idleListenersInitialized) return
  idleListenersInitialized = true
  const maybeFlushDeferred = () => {
    const ws = useWorldStore.getState()
    if (
      ws.autoUpdateInstalledPacks &&
      ws.pendingIdleUpdateIds.length > 0 &&
      !ws.isAutoUpdatingPacks &&
      !isProjectionBusy()
    ) {
      void ws.runQuietInstalledPackUpdates()
    }
  }
  useBroadcastStore.subscribe(maybeFlushDeferred)
  useTranscriptStore.subscribe(maybeFlushDeferred)
}

function buildCurrentPrefs(override?: Partial<PersistedWorldPrefs>): PersistedWorldPrefs {
  const s = useWorldStore.getState()
  return {
    enabled: s.enabled,
    language: s.language,
    country: s.country,
    activePackId: s.activePackId,
    autoUpdateInstalledPacks: s.autoUpdateInstalledPacks,
    lastCatalogCheckAt: s.lastCatalogCheckAt,
    ...override,
  }
}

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
  initWorldIdleUpdateListener()
  try {
    const prefs = await loadPersistedWorldPrefs()
    const autoUpdateInstalledPacks = prefs?.autoUpdateInstalledPacks === true
    const lastCatalogCheckAt = prefs?.lastCatalogCheckAt ?? null
    useWorldStore.setState({ autoUpdateInstalledPacks, lastCatalogCheckAt })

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

    // Strict offline guarantee for Default Lifestone: ONLY run a periodic ETag check
    // when the user is actively using World Mode (or opted into auto-update) AND has
    // at least one pack installed AND at least 7 days have passed since the last check.
    const shouldScheduleCheck =
      (dto.enabled || autoUpdateInstalledPacks) &&
      dto.installedPacks.length > 0 &&
      (lastCatalogCheckAt === null ||
        Date.now() - lastCatalogCheckAt >= WORLD_CATALOG_AUTO_CHECK_INTERVAL_MS) &&
      (typeof navigator === "undefined" || navigator.onLine !== false)

    if (shouldScheduleCheck) {
      if (startupCheckTimer) clearTimeout(startupCheckTimer)
      startupCheckTimer = setTimeout(() => {
        startupCheckTimer = null
        if (typeof navigator !== "undefined" && navigator.onLine === false) return
        void useWorldStore.getState().fetchCatalog()
      }, 4000)
    }
  } catch {
    // Non-fatal in Vitest / web preview without Tauri
  }
}

async function applyWorldModeToBackend(
  next: Pick<PersistedWorldPrefs, "enabled" | "language" | "country" | "activePackId">
): Promise<WorldModeStateDto | null> {
  try {
    const dto = await invoke<WorldModeStateDto>("world_set_mode", {
      enabled: next.enabled,
      language: next.language,
      country: next.country,
      activePackId: next.activePackId,
    })
    useWorldStore.getState().syncFromDto(dto)
    await savePersistedWorldPrefs(
      buildCurrentPrefs({
        enabled: dto.enabled,
        language: dto.language,
        country: dto.country,
        activePackId: dto.activePackId,
      })
    )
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
  autoUpdateInstalledPacks: false,
  lastCatalogCheckAt: null,
  isAutoUpdatingPacks: false,
  pendingIdleUpdateIds: [],
  autoUpdateDeferredReason: null,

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
      const now = !res.fromCache ? Date.now() : get().lastCatalogCheckAt
      set({
        catalog: res.catalog,
        catalogFromCache: res.fromCache,
        catalogError: res.fromCache
          ? "Offline mode: showing cached translation catalog."
          : null,
        isCatalogLoading: false,
        lastCatalogCheckAt: now,
      })
      if (!res.fromCache && now !== null) {
        void savePersistedWorldPrefs(buildCurrentPrefs({ lastCatalogCheckAt: now }))
        if (get().autoUpdateInstalledPacks) {
          void get().runQuietInstalledPackUpdates()
        }
      }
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

  downloadPack: async (rawEntry) => {
    const entry = get().catalog?.packs.find((p) => p.id === rawEntry.id) ?? rawEntry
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

  updatePackQuietly: async (rawEntry) => {
    const entry = get().catalog?.packs.find((p) => p.id === rawEntry.id) ?? rawEntry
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
      const wasActivePack = get().enabled && get().activePackId === entry.id
      const manifest = await invoke<WorldPackManifest>("world_download_pack", {
        packId: entry.id,
        downloadUrl: entry.downloadUrl,
        sha256: entry.sha256,
        sizeBytes: entry.sizeBytes,
        packVersion: entry.packVersion,
        activate: false,
      })
      const dto = await invoke<WorldModeStateDto>("world_get_state")
      get().syncFromDto(dto)
      if (wasActivePack) {
        await get().refreshBibleViewsFromBackend()
      }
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

  updateAllInstalledPacks: async () => {
    const s = get()
    if (s.isAutoUpdatingPacks) return 0
    const updates = getAvailablePackUpdates(s.installedPacks, s.catalog)
    if (updates.length === 0) return 0
    set({ isAutoUpdatingPacks: true, autoUpdateDeferredReason: null })
    let count = 0
    try {
      for (const { latest } of updates) {
        const res = await get().updatePackQuietly(latest)
        if (res) count += 1
      }
    } finally {
      set({ isAutoUpdatingPacks: false, pendingIdleUpdateIds: [] })
    }
    return count
  },

  setAutoUpdateInstalledPacks: async (autoUpdateInstalledPacks) => {
    initWorldIdleUpdateListener()
    set({
      autoUpdateInstalledPacks,
      ...(autoUpdateInstalledPacks
        ? {}
        : { pendingIdleUpdateIds: [], autoUpdateDeferredReason: null }),
    })
    await savePersistedWorldPrefs(buildCurrentPrefs({ autoUpdateInstalledPacks }))
    if (autoUpdateInstalledPacks) {
      if (get().catalog && !get().catalogFromCache) {
        void get().runQuietInstalledPackUpdates()
      } else if (get().installedPacks.length > 0 && !get().isCatalogLoading) {
        void get().fetchCatalog()
      }
    }
  },

  runQuietInstalledPackUpdates: async (options) => {
    const s = get()
    if (!s.autoUpdateInstalledPacks || s.isAutoUpdatingPacks || s.installedPacks.length === 0) {
      return { updated: [], deferred: null }
    }
    const updates = getAvailablePackUpdates(s.installedPacks, s.catalog)
    if (updates.length === 0) {
      if (s.pendingIdleUpdateIds.length > 0 || s.autoUpdateDeferredReason !== null) {
        set({ pendingIdleUpdateIds: [], autoUpdateDeferredReason: null })
      }
      return { updated: [], deferred: null }
    }
    if (!options?.bypassMeteredCheck && isConnectionLikelyMetered()) {
      set({
        pendingIdleUpdateIds: updates.map((u) => u.latest.id),
        autoUpdateDeferredReason: "metered",
      })
      return { updated: [], deferred: "metered" }
    }
    if (!options?.bypassLiveCheck && isProjectionBusy()) {
      set({
        pendingIdleUpdateIds: updates.map((u) => u.latest.id),
        autoUpdateDeferredReason: "live",
      })
      return { updated: [], deferred: "live" }
    }

    set({ isAutoUpdatingPacks: true, autoUpdateDeferredReason: null, pendingIdleUpdateIds: [] })
    const updated: WorldPackManifest[] = []
    try {
      for (const { latest } of updates) {
        // Re-check before each pack in case the operator went Live mid-batch
        if (!options?.bypassLiveCheck && isProjectionBusy()) {
          const remaining = updates
            .filter((u) => !updated.some((done) => done.id === u.latest.id))
            .map((u) => u.latest.id)
          set({ pendingIdleUpdateIds: remaining, autoUpdateDeferredReason: "live" })
          return { updated, deferred: "live" }
        }
        const existingStatus = get().downloadProgressByPackId[latest.id]?.status
        if (existingStatus === "downloading" || existingStatus === "verifying") continue
        const manifest = await get().updatePackQuietly(latest)
        if (manifest) updated.push(manifest)
      }
    } finally {
      set({ isAutoUpdatingPacks: false })
    }

    if (updated.length > 0) {
      const label =
        updated.length === 1
          ? `${updated[0].abbreviation} v${updated[0].packVersion}`
          : `${updated.length} packs`
      toast.info(`Updated offline Bible pack${updated.length === 1 ? "" : "s"} (${label})`, {
        description: "Verified & saved quietly from eBible.org catalog — ready offline.",
      })
    }
    return { updated, deferred: null }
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
