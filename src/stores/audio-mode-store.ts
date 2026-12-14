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
import { useSettingsStore } from "./settings-store"
import { useBroadcastStore } from "./broadcast-store"

const STORE_FILE = "audio-mode.json"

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
  returnToAudioAfterKeyAllow: boolean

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
  setLanguageSearch: (q: string) => void
  toggleAudioMode: (force?: boolean) => Promise<void>
  loadLanguages: () => Promise<void>
  selectLanguage: (languageCode: string) => Promise<void>
  selectBible: (bibleId: string) => Promise<void>
  loadChapter: (
    bookId: string,
    chapter: number,
    options?: { autoPlay?: boolean }
  ) => Promise<void>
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
  retryAfterReconnect: () => Promise<void>
  deriveCurrentVerseRenderData: () => VerseRenderData | null
}

function syncAudioVerseToBroadcastIfActive(forceOverrideLive = false): void {
  const state = useAudioModeStore.getState()
  if (!state.enabled) return
  const broadcast = useBroadcastStore.getState()
  const shouldOverride =
    state.overrideLiveScreen && (state.isPlaying || forceOverrideLive)

  if (shouldOverride) {
    if (broadcast.currentMedia) {
      broadcast.setCurrentMedia(null)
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
  returnToAudioAfterKeyAllow: false,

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
    set({ overrideLiveScreen })
    const s = get()
    void saveAudioPrefs({
      hasAcknowledgedDataWarning: s.hasAcknowledgedDataWarning,
      volume: s.volume,
      playbackRate: s.playbackRate,
      overrideLiveScreen,
    })
    if (overrideLiveScreen && s.enabled && s.isPlaying) {
      syncAudioVerseToBroadcastIfActive(true)
    }
  },

  setLanguageSearch: (languageSearch) => set({ languageSearch }),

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
      // Cleanly stop streaming audio and clear non-downloadable buffers
      set({
        enabled: false,
        isConsoleOpen: false,
        isPlaying: false,
        pendingPlayConfirmation: false,
        chapterBundle: s.chapterBundle?.canPersistOffline ? s.chapterBundle : null,
        currentTimeSec: 0,
        seekRequestSec: null,
        isOfflineDrop: false,
        errorMessage: null,
      })
      useBroadcastStore.getState().syncBroadcastOutput()
      return
    }

    const prefs = await loadAudioPrefs()
    set({
      enabled: true,
      isConsoleOpen: true,
      isPlaying: false, // Rule 8: NEVER auto-start audio
      pendingPlayConfirmation: false,
      errorMessage: null,
      ...(prefs
        ? {
            hasAcknowledgedDataWarning: prefs.hasAcknowledgedDataWarning,
            volume: prefs.volume,
            playbackRate: prefs.playbackRate,
            overrideLiveScreen: prefs.overrideLiveScreen,
          }
        : {}),
    })

    if (activeProvider.isConfigured() && get().languages.length === 0) {
      await get().loadLanguages()
    }
  },

  loadLanguages: async () => {
    if (!get().enabled) return
    if (!activeProvider.isConfigured()) {
      set({ languages: [], errorMessage: null })
      return
    }
    set({ isLoadingLanguages: true, errorMessage: null })
    try {
      const languages = await activeProvider.listLanguages()
      set({ languages, isLoadingLanguages: false, isOfflineDrop: false })
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      set({ isLoadingLanguages: false, errorMessage: msg })
    }
  },

  selectLanguage: async (languageCode) => {
    if (!get().enabled) return
    const iso = languageCode.trim().toLowerCase()
    set({
      selectedLanguageCode: iso,
      isLoadingBibles: true,
      bibles: [],
      errorMessage: null,
      isPlaying: false,
    })
    try {
      const bibles = await activeProvider.listBiblesByLanguage(iso)
      set({ bibles, isLoadingBibles: false, isOfflineDrop: false })
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      set({ isLoadingBibles: false, errorMessage: msg })
    }
  },

  selectBible: async (bibleId) => {
    if (!get().enabled) return
    set({
      isLoadingChapter: true,
      isPlaying: false, // Never auto-start audio
      pendingPlayConfirmation: false,
      errorMessage: null,
    })
    try {
      const detail = await activeProvider.getBibleDetail(bibleId)
      const copyright = await activeProvider.getCopyright(detail).catch(
        (): AudioCopyrightInfo => ({
          bibleId: detail.id,
          filesetIds: [],
          copyrightText: `${detail.name} (${detail.abbreviation})`,
          sourceAttribution: BIBLE_BRAIN_SOURCE_CREDIT,
        })
      )
      const firstBook = detail.books[0] ?? null
      const firstChapter = firstBook?.chapters[0] ?? 1

      set({
        selectedBible: detail,
        copyright,
        selectedBookId: firstBook?.bookId ?? null,
        selectedChapter: firstChapter,
        isOfflineDrop: false,
      })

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
    const shouldAutoPlay = options?.autoPlay === true

    set({
      selectedBookId: bookId,
      selectedChapter: chapter,
      isLoadingChapter: true,
      isPlaying: false,
      currentTimeSec: 0,
      durationSec: 0,
      seekRequestSec: null,
      errorMessage: null,
    })

    try {
      const bundle = await activeProvider.getChapterBundle(s.selectedBible, bookId, chapter)
      set({
        chapterBundle: bundle,
        activeVerseIndex: 0,
        isLoadingChapter: false,
        isOfflineDrop: false,
        offlineRetryBookId: null,
        offlineRetryChapter: null,
        isPlaying: Boolean(shouldAutoPlay && bundle.audioUrl),
      })
      const rendered = get().deriveCurrentVerseRenderData()
      if (rendered) {
        set({ lastProjectedVerse: rendered })
      }
      syncAudioVerseToBroadcastIfActive(Boolean(shouldAutoPlay && bundle.audioUrl))
    } catch (err) {
      // Network drop mid-service fallback: keep current text on screen, stop audio quietly
      get().handleNetworkDrop(err instanceof Error ? err.message : String(err))
      set({
        isLoadingChapter: false,
        offlineRetryBookId: bookId,
        offlineRetryChapter: chapter,
      })
    }
  },

  requestPlay: () => {
    const s = get()
    if (!s.chapterBundle?.audioUrl) return
    if (!s.hasAcknowledgedDataWarning) {
      set({ pendingPlayConfirmation: true, isPlaying: false })
      return
    }
    set({ isPlaying: true, pendingPlayConfirmation: false, isOfflineDrop: false })
    syncAudioVerseToBroadcastIfActive(true)
  },

  confirmDataWarningAndPlay: async () => {
    const s = get()
    set({
      hasAcknowledgedDataWarning: true,
      pendingPlayConfirmation: false,
      isPlaying: Boolean(s.chapterBundle?.audioUrl),
      isOfflineDrop: false,
    })
    await saveAudioPrefs({
      hasAcknowledgedDataWarning: true,
      volume: s.volume,
      playbackRate: s.playbackRate,
      overrideLiveScreen: s.overrideLiveScreen,
    })
    syncAudioVerseToBroadcastIfActive(Boolean(s.chapterBundle?.audioUrl))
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

  onAudioTimeUpdate: (currentTimeSec, durationSec) => {
    const s = get()
    if (!s.enabled || !s.chapterBundle) return
    const nextDuration =
      durationSec !== undefined && Number.isFinite(durationSec) && durationSec > 0
        ? durationSec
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
    syncAudioVerseToBroadcastIfActive()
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
