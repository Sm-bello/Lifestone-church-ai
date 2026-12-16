import { create } from "zustand"
import { load } from "@tauri-apps/plugin-store"
import type { VerseRenderData } from "@/types/broadcast"
import type {
  AudioBibleDetail,
  AudioBibleSummary,
  AudioChapterBundle,
  AudioCopyrightInfo,
  AudioLanguageEntry,
  AudioScriptureProvider,
} from "@/types/audio-mode"
import {
  BIBLE_BRAIN_SOURCE_CREDIT,
  BibleBrainProvider,
  findActiveVerseIndexAtTime,
  resolveBuildTimeBibleBrainKey,
} from "@/lib/bible-brain-provider"
import { resolveScriptTypography } from "@/lib/scripture-typography"
import {
  loadSavedOfflineChapterKeys,
  makeAudioChapterKey,
  readPermittedAudioChapter,
  removePermittedAudioChapter,
  revokeCachedOfflineBlobUrls,
  savePermittedAudioChapter,
} from "@/lib/audio-mode-offline"
import { useSettingsStore } from "./settings-store"
import { useBroadcastStore } from "./broadcast-store"
import { useHymnStore } from "./hymn-store"

const STORE_FILE = "audio-mode.json"
const LANGUAGE_CACHE_FILE = "audio-catalog-cache.json"
const LANGUAGE_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000

let languageSearchDebounceTimer: ReturnType<typeof setTimeout> | null = null
let chapterLoadSeq = 0

function mergeLanguageLists(
  base: AudioLanguageEntry[],
  incoming: AudioLanguageEntry[]
): AudioLanguageEntry[] {
  const map = new Map<string, AudioLanguageEntry>()
  for (const l of base) {
    if (l.code) map.set(l.code.toLowerCase(), l)
  }
  for (const l of incoming) {
    if (l.code) {
      const code = l.code.toLowerCase()
      const prev = map.get(code)
      map.set(code, {
        code,
        name: l.name || prev?.name || code.toUpperCase(),
        autonym: l.autonym || prev?.autonym || l.name || code.toUpperCase(),
        biblesCount: l.biblesCount ?? prev?.biblesCount,
      })
    }
  }
  return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name))
}

async function loadCachedLanguageDirectory(): Promise<AudioLanguageEntry[] | null> {
  try {
    const store = await load(LANGUAGE_CACHE_FILE, { autoSave: false })
    const savedAt = await store.get<number>("savedAt")
    const entries = await store.get<AudioLanguageEntry[]>("languages")
    if (!Array.isArray(entries) || entries.length === 0) return null
    if (typeof savedAt === "number" && Date.now() - savedAt > LANGUAGE_CACHE_TTL_MS) {
      return null
    }
    return entries
  } catch {
    return null
  }
}

async function saveCachedLanguageDirectory(languages: AudioLanguageEntry[]): Promise<void> {
  try {
    if (languages.length === 0) return
    const store = await load(LANGUAGE_CACHE_FILE, { autoSave: false })
    await store.set("savedAt", Date.now())
    await store.set("languages", languages)
    await store.save()
  } catch {
    // Non-fatal outside Tauri runtime
  }
}

interface PersistedAudioPrefs {
  hasAcknowledgedDataWarning: boolean
  volume: number
  playbackRate: number
  overrideLiveScreen: boolean
}

async function loadAudioPrefs(): Promise<PersistedAudioPrefs | null> {
  try {
    const store = await load(STORE_FILE, { autoSave: false })
    const raw = await store.get<Partial<PersistedAudioPrefs>>("prefs")
    if (!raw || typeof raw !== "object") return null
    return {
      hasAcknowledgedDataWarning: raw.hasAcknowledgedDataWarning === true,
      volume: typeof raw.volume === "number" ? Math.min(1, Math.max(0, raw.volume)) : 0.9,
      playbackRate:
        typeof raw.playbackRate === "number" && raw.playbackRate >= 0.5 && raw.playbackRate <= 2
          ? raw.playbackRate
          : 1,
      overrideLiveScreen: raw.overrideLiveScreen !== false,
    }
  } catch {
    return null
  }
}

async function saveAudioPrefs(prefs: PersistedAudioPrefs): Promise<void> {
  try {
    const store = await load(STORE_FILE, { autoSave: false })
    await store.set("prefs", prefs)
    await store.save()
  } catch {
    // Non-fatal outside Tauri runtime
  }
}

function createDefaultProvider(): AudioScriptureProvider {
  return new BibleBrainProvider({
    getApiKey: () => {
      const settings = useSettingsStore.getState()
      const override = settings.bibleBrainApiKey?.trim()
      if (override) return override
      if (settings.allowBundledAudioKey) {
        return resolveBuildTimeBibleBrainKey()
      }
      return ""
    },
  })
}

let activeProvider: AudioScriptureProvider = createDefaultProvider()

export function getAudioScriptureProvider(): AudioScriptureProvider {
  return activeProvider
}

export function setAudioScriptureProvider(provider: AudioScriptureProvider): void {
  activeProvider = provider
}

export function resetDefaultAudioScriptureProvider(): void {
  activeProvider = createDefaultProvider()
}

export interface AudioModeState {
  enabled: boolean
  isConsoleOpen: boolean
  hasAcknowledgedDataWarning: boolean
  pendingPlayConfirmation: boolean
  overrideLiveScreen: boolean
  isLiveTakeover: boolean
  returnToAudioAfterKeyAllow: boolean
  isSavingOffline: boolean
  savedOfflineKeys: Record<string, true>

  // Catalog & selection
  isLoadingLanguages: boolean
  languages: AudioLanguageEntry[]
  languageSearch: string
  selectedLanguageCode: string | null
  isLoadingBibles: boolean
  bibles: AudioBibleSummary[]
  selectedBible: AudioBibleDetail | null
  copyright: AudioCopyrightInfo | null
  selectedBookId: string | null
  selectedChapter: number

  // Active chapter playback & fallbacks
  isLoadingChapter: boolean
  chapterBundle: AudioChapterBundle | null
  activeSegmentIndex: number
  activeVerseIndex: number
  lastProjectedVerse: VerseRenderData | null
  isPlaying: boolean
  currentTimeSec: number
  durationSec: number
  playbackRate: number
  volume: number
  seekRequestSec: number | null

  // Error & network-drop resilience
  errorMessage: string | null
  isOfflineDrop: boolean
  offlineRetryBookId: string | null
  offlineRetryChapter: number | null

  // Actions
  isProviderConfigured: () => boolean
  hasBundledKeyPendingConsent: () => boolean
  setConsoleOpen: (open: boolean) => void
  setReturnToAudioAfterKeyAllow: (flag: boolean) => void
  setOverrideLiveScreen: (override: boolean) => void
  seedLanguagesIfEmpty: () => void
  setLanguageSearch: (q: string) => void
  toggleAudioMode: (force?: boolean) => Promise<void>
  loadLanguages: (forceSpinner?: boolean, bypassCache?: boolean) => Promise<void>
  prefetchNextChapter: () => void
  selectLanguage: (languageCode: string, bypassCache?: boolean) => Promise<void>
  selectBible: (bibleId: string, bypassCache?: boolean) => Promise<void>
  loadChapter: (
    bookId: string,
    chapter: number,
    options?: { autoPlay?: boolean; bypassCache?: boolean }
  ) => Promise<void>
  sendToLive: (options?: { startPlayback?: boolean }) => boolean
  saveCurrentChapterOffline: () => Promise<boolean>
  removeCurrentChapterOffline: () => Promise<void>
  requestPlay: () => void
  confirmDataWarningAndPlay: () => Promise<void>
  cancelPlayConfirmation: () => void
  pause: () => void
  setVolume: (volume: number) => void
  setPlaybackRate: (rate: number) => void
  clearSeekRequest: () => void
  onAudioTimeUpdate: (currentTimeSec: number, durationSec?: number) => void
  onChapterEnded: () => Promise<void>
  selectVerseManually: (index: number) => void
  prevVerse: () => void
  nextVerse: () => void
  prevChapter: () => Promise<void>
  nextChapter: (autoPlay?: boolean) => Promise<void>
  handleNetworkDrop: (reason?: string) => void
  handlePlaybackUnsupported: (message: string) => void
  retryAfterReconnect: () => Promise<void>
  deriveCurrentVerseRenderData: () => VerseRenderData | null
}

function syncAudioVerseToBroadcastIfActive(forceOverrideLive = false): void {
  const state = useAudioModeStore.getState()
  if (!state.enabled) return
  const broadcast = useBroadcastStore.getState()
  const shouldOverride =
    state.overrideLiveScreen && (state.isPlaying || state.isLiveTakeover || forceOverrideLive)

  if (shouldOverride) {
    if (broadcast.currentMedia) {
      broadcast.setCurrentMedia(null)
    }
    if (useHymnStore.getState().activeStanzaId) {
      useHymnStore.setState({ activeStanzaId: null })
    }
    if (!broadcast.isLive) {
      broadcast.setLive(true)
    }
  }

  if (broadcast.isLive || shouldOverride) {
    const verseData = state.deriveCurrentVerseRenderData()
    if (verseData) {
      broadcast.setLiveVerse(verseData)
    }
  }
}

export const useAudioModeStore = create<AudioModeState>((set, get) => ({
  enabled: false,
  isConsoleOpen: false,
  hasAcknowledgedDataWarning: false,
  pendingPlayConfirmation: false,
  overrideLiveScreen: true,
  isLiveTakeover: false,
  returnToAudioAfterKeyAllow: false,
  isSavingOffline: false,
  savedOfflineKeys: loadSavedOfflineChapterKeys(),

  isLoadingLanguages: false,
  languages: [],
  languageSearch: "",
  selectedLanguageCode: null,
  isLoadingBibles: false,
  bibles: [],
  selectedBible: null,
  copyright: null,
  selectedBookId: null,
  selectedChapter: 1,

  isLoadingChapter: false,
  chapterBundle: null,
  activeSegmentIndex: 0,
  activeVerseIndex: 0,
  lastProjectedVerse: null,
  isPlaying: false,
  currentTimeSec: 0,
  durationSec: 0,
  playbackRate: 1,
  volume: 0.9,
  seekRequestSec: null,

  errorMessage: null,
  isOfflineDrop: false,
  offlineRetryBookId: null,
  offlineRetryChapter: null,

  isProviderConfigured: () => activeProvider.isConfigured(),

  hasBundledKeyPendingConsent: () => {
    const settings = useSettingsStore.getState()
    return (
      !settings.bibleBrainApiKey?.trim() &&
      !settings.allowBundledAudioKey &&
      Boolean(resolveBuildTimeBibleBrainKey())
    )
  },

  setConsoleOpen: (isConsoleOpen) => set({ isConsoleOpen }),

  setReturnToAudioAfterKeyAllow: (returnToAudioAfterKeyAllow) =>
    set({ returnToAudioAfterKeyAllow }),

  setOverrideLiveScreen: (overrideLiveScreen) => {
    set((curr) => ({
      overrideLiveScreen,
      isLiveTakeover: overrideLiveScreen ? curr.isLiveTakeover : false,
    }))
    const s = get()
    void saveAudioPrefs({
      hasAcknowledgedDataWarning: s.hasAcknowledgedDataWarning,
      volume: s.volume,
      playbackRate: s.playbackRate,
      overrideLiveScreen,
    })
    if (overrideLiveScreen && s.enabled && s.isPlaying) {
      set({ isLiveTakeover: true })
      syncAudioVerseToBroadcastIfActive(true)
    }
  },

  seedLanguagesIfEmpty: () => {
    if (!activeProvider.isConfigured() || get().languages.length > 0) return
    const seedLangs = activeProvider.getSeedLanguages?.() ?? []
    if (seedLangs.length > 0) {
      set({ languages: mergeLanguageLists([], seedLangs) })
    }
  },

  setLanguageSearch: (languageSearch) => {
    set({ languageSearch })
    const clean = languageSearch.trim()
    if (languageSearchDebounceTimer) {
      clearTimeout(languageSearchDebounceTimer)
      languageSearchDebounceTimer = null
    }
    if (
      clean.length >= 2 &&
      get().enabled &&
      activeProvider.isConfigured() &&
      activeProvider.searchLanguagesRemote
    ) {
      const searchFn = activeProvider.searchLanguagesRemote.bind(activeProvider)
      languageSearchDebounceTimer = setTimeout(() => {
        void searchFn(clean)
          .then((remote) => {
            if (remote.length > 0 && get().enabled) {
              const merged = mergeLanguageLists(get().languages, remote)
              set({ languages: merged })
              void saveCachedLanguageDirectory(merged)
            }
          })
          .catch(() => {
            // Keep existing instant local search on transient network hiccups
          })
      }, 350)
    }
  },

  deriveCurrentVerseRenderData: () => {
    const s = get()
    if (!s.enabled) return null

    if (s.isOfflineDrop && s.lastProjectedVerse && (!s.chapterBundle || s.chapterBundle.verses.length === 0)) {
      return s.lastProjectedVerse
    }

    const bible = s.selectedBible
    const bundle = s.chapterBundle
    if (!bible || !bundle) {
      return s.lastProjectedVerse
    }

    const typo = resolveScriptTypography({
      script: bible.script,
      direction: bible.direction,
      sampleText: bundle.verses[0]?.text ?? bible.vname,
      preferCharisForLatin: true,
    })

    // Audio-only fallback (no text fileset for this Bible)
    if (bundle.verses.length === 0) {
      return {
        reference: `${bundle.bookName} ${bundle.chapter} (${bible.abbreviation})`,
        segments: [
          {
            text: `${bible.vname || bible.name} — ${bundle.bookName} ${bundle.chapter}`,
          },
        ],
        direction: typo.direction,
        script: bible.script,
        scriptFontFamily: typo.fontFamily || undefined,
      }
    }

    const clampedIdx = Math.max(0, Math.min(s.activeVerseIndex, bundle.verses.length - 1))
    const activeVerse = bundle.verses[clampedIdx]
    if (!activeVerse) return s.lastProjectedVerse

    const numericLabel = Number.parseInt(activeVerse.verseLabel, 10)
    // NDI overlay & Verse Screen stay strictly reference + abbreviation + Scripture text
    return {
      reference: `${bundle.bookName} ${bundle.chapter}:${activeVerse.verseLabel} (${bible.abbreviation})`,
      segments: [
        {
          verseNumber: Number.isFinite(numericLabel) ? numericLabel : activeVerse.verseStart,
          text: activeVerse.text,
        },
      ],
      direction: typo.direction,
      script: bible.script,
      scriptFontFamily: typo.fontFamily || undefined,
    }
  },

  toggleAudioMode: async (force) => {
    const s = get()
    const nextEnabled = typeof force === "boolean" ? force : !s.enabled

    if (!nextEnabled) {
      // Cleanly stop streaming audio and wipe ephemeral non-downloadable buffers
      if (languageSearchDebounceTimer) {
        clearTimeout(languageSearchDebounceTimer)
        languageSearchDebounceTimer = null
      }
      chapterLoadSeq += 1
      revokeCachedOfflineBlobUrls()
      activeProvider.clearMemoryCaches()
      set({
        enabled: false,
        isConsoleOpen: false,
        isPlaying: false,
        isLiveTakeover: false,
        isSavingOffline: false,
        pendingPlayConfirmation: false,
        chapterBundle: s.chapterBundle?.canPersistOffline ? s.chapterBundle : null,
        activeSegmentIndex: 0,
        currentTimeSec: 0,
        seekRequestSec: null,
        isOfflineDrop: false,
        errorMessage: null,
      })
      useBroadcastStore.getState().syncBroadcastOutput()
      return
    }

    const prefs = await loadAudioPrefs()
    const seedLangs = activeProvider.isConfigured()
      ? activeProvider.getSeedLanguages?.() ?? []
      : []

    set((curr) => ({
      enabled: true,
      isConsoleOpen: true,
      isPlaying: false, // Rule 8: NEVER auto-start audio
      pendingPlayConfirmation: false,
      errorMessage: null,
      ...(curr.languages.length === 0 && seedLangs.length > 0
        ? { languages: mergeLanguageLists([], seedLangs) }
        : {}),
      ...(prefs
        ? {
            hasAcknowledgedDataWarning: prefs.hasAcknowledgedDataWarning,
            volume: prefs.volume,
            playbackRate: prefs.playbackRate,
            overrideLiveScreen: prefs.overrideLiveScreen,
          }
        : {}),
    }))

    if (activeProvider.isConfigured()) {
      void loadCachedLanguageDirectory().then((cached) => {
        if (cached && cached.length > 0 && get().enabled) {
          set((curr) => ({ languages: mergeLanguageLists(curr.languages, cached) }))
        }
      })
      if (get().languages.length <= seedLangs.length) {
        await get().loadLanguages(false)
      }
    }
  },

  loadLanguages: async (forceSpinner = false, bypassCache = false) => {
    if (!get().enabled) return
    if (!activeProvider.isConfigured()) {
      set({ languages: [], errorMessage: null })
      return
    }
    if (bypassCache) {
      activeProvider.invalidateCatalogCache?.("languages")
    }
    const hadLanguagesBefore = get().languages.length > 0
    if (forceSpinner || !hadLanguagesBefore) {
      set({ isLoadingLanguages: true, errorMessage: null })
    }
    try {
      const remoteLanguages = await activeProvider.listLanguages()
      const merged =
        remoteLanguages.length > 0
          ? mergeLanguageLists(get().languages, remoteLanguages)
          : get().languages
      set({ languages: merged, isLoadingLanguages: false, isOfflineDrop: false })
      if (merged.length > 0) {
        void saveCachedLanguageDirectory(merged)
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      set({
        isLoadingLanguages: false,
        // Keep seeded/cached languages usable instead of showing a blocking error
        errorMessage: hadLanguagesBefore ? null : msg,
      })
    }
  },

  prefetchNextChapter: () => {
    const s = get()
    if (!s.enabled || !s.selectedBible || !s.selectedBookId) return
    const books = s.selectedBible.books
    const bIdx = books.findIndex((b) => b.bookId === s.selectedBookId)
    if (bIdx === -1) return

    const curBook = books[bIdx]
    const cIdx = curBook.chapters.indexOf(s.selectedChapter)
    let nextBookId: string | null = null
    let nextChap: number | null = null
    if (cIdx !== -1 && cIdx + 1 < curBook.chapters.length) {
      nextBookId = curBook.bookId
      nextChap = curBook.chapters[cIdx + 1]
    } else if (bIdx + 1 < books.length) {
      nextBookId = books[bIdx + 1].bookId
      nextChap = books[bIdx + 1].chapters[0] ?? 1
    }
    if (nextBookId && nextChap) {
      void activeProvider
        .getChapterBundle(s.selectedBible, nextBookId, nextChap)
        .catch(() => {
          // Best-effort silent prefetch
        })
    }
  },

  selectLanguage: async (languageCode, bypassCache = false) => {
    if (!get().enabled) return
    const iso = languageCode.trim().toLowerCase()
    if (bypassCache) {
      activeProvider.invalidateCatalogCache?.("bibles")
    }
    set({
      selectedLanguageCode: iso,
      isLoadingBibles: true,
      bibles: bypassCache ? get().bibles : [],
      errorMessage: null,
      isPlaying: false,
    })
    try {
      const bibles = await activeProvider.listBiblesByLanguage(iso)
      if (!get().enabled || get().selectedLanguageCode !== iso) return
      set({ bibles, isLoadingBibles: false, isOfflineDrop: false })
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      set({ isLoadingBibles: false, errorMessage: msg })
    }
  },

  selectBible: async (bibleId, bypassCache = false) => {
    if (!get().enabled) return
    if (bypassCache) {
      activeProvider.invalidateCatalogCache?.("bibles")
    }
    set({
      isLoadingChapter: true,
      isPlaying: false, // Never auto-start audio
      pendingPlayConfirmation: false,
      errorMessage: null,
    })
    try {
      const detail = await activeProvider.getBibleDetail(bibleId)
      if (!get().enabled) return
      const fallbackCopyright: AudioCopyrightInfo = {
        bibleId: detail.id,
        filesetIds: [],
        copyrightText: `${detail.name} (${detail.abbreviation})`,
        sourceAttribution: BIBLE_BRAIN_SOURCE_CREDIT,
      }
      // If a Bible only provides NT audio (e.g., ENGWEB), open on the first NT book so playback works immediately.
      const hasOtOrFullAudio = detail.audioFilesets.some((fs) => {
        const sz = fs.size.toUpperCase()
        return sz === "C" || sz.startsWith("OT")
      })
      const firstBook =
        (detail.audioFilesets.length > 0 && !hasOtOrFullAudio
          ? detail.books.find((b) => b.testament.toUpperCase() === "NT")
          : null) ??
        detail.books[0] ??
        null
      const firstChapter = firstBook?.chapters[0] ?? 1

      set({
        selectedBible: detail,
        copyright: fallbackCopyright,
        selectedBookId: firstBook?.bookId ?? null,
        selectedChapter: firstChapter,
        isOfflineDrop: false,
      })

      // Fetch full copyright attribution in background so chapter playback never waits 20s on it
      void activeProvider
        .getCopyright(detail)
        .then((cr) => {
          if (get().selectedBible?.id === detail.id) {
            set({ copyright: cr })
          }
        })
        .catch(() => {})

      if (firstBook) {
        await get().loadChapter(firstBook.bookId, firstChapter, { autoPlay: false })
      } else {
        set({ isLoadingChapter: false, chapterBundle: null })
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      set({ isLoadingChapter: false, errorMessage: msg })
    }
  },

  loadChapter: async (bookId, chapter, options) => {
    const s = get()
    if (!s.enabled || !s.selectedBible) return
    const targetBible = s.selectedBible
    const shouldAutoPlay = options?.autoPlay === true
    const bypassCache = options?.bypassCache === true
    const seq = ++chapterLoadSeq

    if (bypassCache) {
      activeProvider.invalidateCatalogCache?.("chapter")
    }

    set({
      selectedBookId: bookId,
      selectedChapter: chapter,
      isLoadingChapter: true,
      isPlaying: false,
      activeSegmentIndex: 0,
      currentTimeSec: 0,
      durationSec: 0,
      seekRequestSec: null,
      errorMessage: null,
    })

    const chapterKey = makeAudioChapterKey(targetBible.id, bookId, chapter)

    try {
      let bundle: AudioChapterBundle | null = null
      if (!bypassCache && s.savedOfflineKeys[chapterKey]) {
        bundle = await readPermittedAudioChapter(targetBible.id, bookId, chapter)
      }
      if (!bundle) {
        bundle = await activeProvider.getChapterBundle(targetBible, bookId, chapter)
      }
      if (seq !== chapterLoadSeq || !get().enabled) return

      const willPlay = Boolean(shouldAutoPlay && bundle.audioUrl)
      set({
        chapterBundle: bundle,
        activeVerseIndex: 0,
        isLoadingChapter: false,
        isOfflineDrop: false,
        offlineRetryBookId: null,
        offlineRetryChapter: null,
        isPlaying: willPlay,
      })
      const rendered = get().deriveCurrentVerseRenderData()
      if (rendered) {
        set({ lastProjectedVerse: rendered })
      }
      syncAudioVerseToBroadcastIfActive(willPlay || get().isLiveTakeover)
      if (willPlay) {
        get().prefetchNextChapter()
      }
    } catch (err) {
      if (seq !== chapterLoadSeq || !get().enabled) return
      // Check if an authorized /download/list offline copy exists before reporting offline drop
      const offlineFallback = await readPermittedAudioChapter(targetBible.id, bookId, chapter)
      if (offlineFallback && seq === chapterLoadSeq && get().enabled) {
        const willPlay = Boolean(shouldAutoPlay && offlineFallback.audioUrl)
        set({
          chapterBundle: offlineFallback,
          activeVerseIndex: 0,
          isLoadingChapter: false,
          isOfflineDrop: false,
          isPlaying: willPlay,
          savedOfflineKeys: { ...get().savedOfflineKeys, [chapterKey]: true },
        })
        syncAudioVerseToBroadcastIfActive(willPlay || get().isLiveTakeover)
        return
      }
      // Network drop mid-service fallback: keep current text on screen, stop audio quietly
      get().handleNetworkDrop(err instanceof Error ? err.message : String(err))
      set({
        isLoadingChapter: false,
        offlineRetryBookId: bookId,
        offlineRetryChapter: chapter,
      })
    }
  },

  sendToLive: (options) => {
    const s = get()
    if (!s.enabled || !s.chapterBundle) return false
    const startPlayback = options?.startPlayback !== false

    set({ overrideLiveScreen: true, isLiveTakeover: true })
    void saveAudioPrefs({
      hasAcknowledgedDataWarning: s.hasAcknowledgedDataWarning,
      volume: s.volume,
      playbackRate: s.playbackRate,
      overrideLiveScreen: true,
    })

    const rendered = get().deriveCurrentVerseRenderData()
    if (rendered) {
      set({ lastProjectedVerse: rendered })
    }
    syncAudioVerseToBroadcastIfActive(true)

    if (startPlayback && s.chapterBundle.audioUrl && !s.isPlaying) {
      get().requestPlay()
      return !get().pendingPlayConfirmation
    }
    return true
  },

  saveCurrentChapterOffline: async () => {
    const s = get()
    const bundle = s.chapterBundle
    if (!bundle || !bundle.canPersistOffline || s.isSavingOffline) return false
    set({ isSavingOffline: true, errorMessage: null })
    try {
      const nextKeys = await savePermittedAudioChapter(bundle)
      set({ savedOfflineKeys: nextKeys, isSavingOffline: false })
      return true
    } catch (err) {
      set({
        isSavingOffline: false,
        errorMessage: err instanceof Error ? err.message : String(err),
      })
      return false
    }
  },

  removeCurrentChapterOffline: async () => {
    const bundle = get().chapterBundle
    if (!bundle) return
    const nextKeys = await removePermittedAudioChapter(
      bundle.bibleId,
      bundle.bookId,
      bundle.chapter
    )
    set({ savedOfflineKeys: nextKeys })
  },

  requestPlay: () => {
    const s = get()
    if (!s.chapterBundle?.audioUrl) return
    if (!s.hasAcknowledgedDataWarning) {
      set({ pendingPlayConfirmation: true, isPlaying: false })
      return
    }
    set({
      isPlaying: true,
      pendingPlayConfirmation: false,
      isOfflineDrop: false,
      isLiveTakeover: s.overrideLiveScreen ? true : s.isLiveTakeover,
    })
    syncAudioVerseToBroadcastIfActive(s.overrideLiveScreen)
    get().prefetchNextChapter()
  },

  confirmDataWarningAndPlay: async () => {
    const s = get()
    const canPlay = Boolean(s.chapterBundle?.audioUrl)
    set({
      hasAcknowledgedDataWarning: true,
      pendingPlayConfirmation: false,
      isPlaying: canPlay,
      isOfflineDrop: false,
      isLiveTakeover: canPlay && s.overrideLiveScreen ? true : s.isLiveTakeover,
    })
    await saveAudioPrefs({
      hasAcknowledgedDataWarning: true,
      volume: s.volume,
      playbackRate: s.playbackRate,
      overrideLiveScreen: s.overrideLiveScreen,
    })
    syncAudioVerseToBroadcastIfActive(canPlay && s.overrideLiveScreen)
    if (canPlay) {
      get().prefetchNextChapter()
    }
  },

  cancelPlayConfirmation: () => set({ pendingPlayConfirmation: false, isPlaying: false }),

  pause: () => set({ isPlaying: false }),

  setVolume: (volume) => {
    const clamped = Math.min(1, Math.max(0, volume))
    set({ volume: clamped })
    const s = get()
    void saveAudioPrefs({
      hasAcknowledgedDataWarning: s.hasAcknowledgedDataWarning,
      volume: clamped,
      playbackRate: s.playbackRate,
      overrideLiveScreen: s.overrideLiveScreen,
    })
  },

  setPlaybackRate: (playbackRate) => {
    const clamped = Math.min(2, Math.max(0.5, playbackRate))
    set({ playbackRate: clamped })
    const s = get()
    void saveAudioPrefs({
      hasAcknowledgedDataWarning: s.hasAcknowledgedDataWarning,
      volume: s.volume,
      playbackRate: clamped,
      overrideLiveScreen: s.overrideLiveScreen,
    })
  },

  clearSeekRequest: () => set({ seekRequestSec: null }),

  onAudioTimeUpdate: (rawTimeSec, rawDurationSec) => {
    const s = get()
    if (!s.enabled || !s.chapterBundle) return
    const segments = s.chapterBundle.audioSegments
    const activeSeg =
      segments && segments.length > 1
        ? segments[Math.min(s.activeSegmentIndex, segments.length - 1)]
        : null
    const currentTimeSec = activeSeg ? activeSeg.startSec + rawTimeSec : rawTimeSec
    const totalSegDuration =
      segments && segments.length > 1
        ? segments.reduce((sum, seg) => sum + (seg.durationSec || 0), 0)
        : 0
    const nextDuration =
      totalSegDuration > 0
        ? totalSegDuration
        : rawDurationSec !== undefined && Number.isFinite(rawDurationSec) && rawDurationSec > 0
        ? rawDurationSec
        : s.durationSec

    if (s.chapterBundle.timestamps.length > 0) {
      const nextIdx = findActiveVerseIndexAtTime(
        s.chapterBundle.verses,
        s.chapterBundle.timestamps,
        currentTimeSec
      )
      if (nextIdx >= 0 && nextIdx !== s.activeVerseIndex) {
        set({ currentTimeSec, durationSec: nextDuration, activeVerseIndex: nextIdx })
        const rendered = get().deriveCurrentVerseRenderData()
        if (rendered) {
          set({ lastProjectedVerse: rendered })
        }
        syncAudioVerseToBroadcastIfActive(Boolean(s.isPlaying && s.chapterBundle.audioUrl))
        return
      }
    }

    set({ currentTimeSec, durationSec: nextDuration })
  },

  onChapterEnded: async () => {
    const s = get()
    if (!s.enabled || !s.selectedBible || !s.selectedBookId) {
      set({ isPlaying: false })
      return
    }
    if (s.isLoadingChapter) return
    const segments = s.chapterBundle?.audioSegments
    if (segments && s.activeSegmentIndex + 1 < segments.length) {
      set({
        activeSegmentIndex: s.activeSegmentIndex + 1,
        seekRequestSec: null,
        isPlaying: true,
      })
      return
    }
    await get().nextChapter(true)
  },

  selectVerseManually: (index) => {
    const s = get()
    const bundle = s.chapterBundle
    if (!bundle || bundle.verses.length === 0) return
    const clamped = Math.max(0, Math.min(index, bundle.verses.length - 1))
    const targetVerse = bundle.verses[clamped]
    let seekSec: number | null = null

    if (targetVerse && bundle.timestamps.length > 0) {
      const ts =
        bundle.timestamps.find((t) => t.verseLabel === targetVerse.verseLabel) ??
        bundle.timestamps.find((t) => t.verseStart === targetVerse.verseStart) ??
        null
      if (ts) {
        seekSec = ts.timestampSec
      }
    }

    set({
      activeVerseIndex: clamped,
      ...(seekSec !== null ? { seekRequestSec: seekSec, currentTimeSec: seekSec } : {}),
    })
    const rendered = get().deriveCurrentVerseRenderData()
    if (rendered) {
      set({ lastProjectedVerse: rendered })
    }
    syncAudioVerseToBroadcastIfActive(
      Boolean(s.overrideLiveScreen && (s.isPlaying || s.isLiveTakeover || useBroadcastStore.getState().isLive))
    )
  },

  prevVerse: () => {
    const s = get()
    if (!s.chapterBundle || s.chapterBundle.verses.length === 0) return
    get().selectVerseManually(Math.max(0, s.activeVerseIndex - 1))
  },

  nextVerse: () => {
    const s = get()
    if (!s.chapterBundle || s.chapterBundle.verses.length === 0) return
    get().selectVerseManually(
      Math.min(s.chapterBundle.verses.length - 1, s.activeVerseIndex + 1)
    )
  },

  prevChapter: async () => {
    const s = get()
    if (!s.selectedBible || !s.selectedBookId) return
    const books = s.selectedBible.books
    const bIdx = books.findIndex((b) => b.bookId === s.selectedBookId)
    if (bIdx === -1) return

    const curBook = books[bIdx]
    const cIdx = curBook.chapters.indexOf(s.selectedChapter)
    if (cIdx > 0) {
      await get().loadChapter(curBook.bookId, curBook.chapters[cIdx - 1], {
        autoPlay: s.isPlaying,
      })
      return
    }
    if (bIdx > 0) {
      const prevBook = books[bIdx - 1]
      const lastChap = prevBook.chapters[prevBook.chapters.length - 1] ?? 1
      await get().loadChapter(prevBook.bookId, lastChap, { autoPlay: s.isPlaying })
    }
  },

  nextChapter: async (autoPlay) => {
    const s = get()
    if (!s.selectedBible || !s.selectedBookId) {
      set({ isPlaying: false })
      return
    }
    const shouldAutoPlay = typeof autoPlay === "boolean" ? autoPlay : s.isPlaying
    const books = s.selectedBible.books
    const bIdx = books.findIndex((b) => b.bookId === s.selectedBookId)
    if (bIdx === -1) {
      set({ isPlaying: false })
      return
    }

    const curBook = books[bIdx]
    const cIdx = curBook.chapters.indexOf(s.selectedChapter)
    if (cIdx !== -1 && cIdx + 1 < curBook.chapters.length) {
      await get().loadChapter(curBook.bookId, curBook.chapters[cIdx + 1], {
        autoPlay: shouldAutoPlay,
      })
      return
    }
    if (bIdx + 1 < books.length) {
      const nextBook = books[bIdx + 1]
      const firstChap = nextBook.chapters[0] ?? 1
      await get().loadChapter(nextBook.bookId, firstChap, { autoPlay: shouldAutoPlay })
      return
    }
    // End of final book in Bible
    set({ isPlaying: false })
  },

  handleNetworkDrop: () => {
    const s = get()
    const currentRendered = s.deriveCurrentVerseRenderData() ?? s.lastProjectedVerse
    // Rule 4: Keep current text on screen, stop audio quietly, show non-blocking offline notice
    set({
      isPlaying: false,
      isOfflineDrop: true,
      lastProjectedVerse: currentRendered,
      offlineRetryBookId: s.offlineRetryBookId ?? s.selectedBookId,
      offlineRetryChapter: s.offlineRetryChapter ?? s.selectedChapter,
    })
  },

  handlePlaybackUnsupported: (message) => {
    const s = get()
    const currentRendered = s.deriveCurrentVerseRenderData() ?? s.lastProjectedVerse
    set({
      isPlaying: false,
      isOfflineDrop: false,
      errorMessage: message,
      lastProjectedVerse: currentRendered,
    })
  },

  retryAfterReconnect: async () => {
    const s = get()
    if (!s.enabled) return
    if (!s.selectedBible) {
      if (s.selectedLanguageCode) {
        await get().selectLanguage(s.selectedLanguageCode)
      } else {
        await get().loadLanguages()
      }
      return
    }
    const targetBook = s.offlineRetryBookId ?? s.selectedBookId
    const targetChap = s.offlineRetryChapter ?? s.selectedChapter
    if (targetBook) {
      await get().loadChapter(targetBook, targetChap, { autoPlay: false })
    }
  },
}))
