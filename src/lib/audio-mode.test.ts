import { beforeEach, describe, expect, it, vi } from "vitest"
import {
  appendBibleBrainAuthIfNeeded,
  BibleBrainProvider,
  filesetMatchesTestament,
  findActiveVerseIndexAtTime,
  getAudioCoverageLabel,
  isMainMp3DaFileset,
  parseM3u8AudioSegments,
} from "./bible-brain-provider"
import {
  resetDefaultAudioScriptureProvider,
  setAudioScriptureProvider,
  useAudioModeStore,
} from "@/stores/audio-mode-store"
import { useBroadcastStore } from "@/stores/broadcast-store"
import { useWorldStore } from "@/stores/world-store"
import { useSettingsStore } from "@/stores/settings-store"
import { useHymnStore } from "@/stores/hymn-store"
import { deriveLiveVerse, toVerseRenderData } from "@/hooks/use-broadcast"

vi.mock("@tauri-apps/plugin-store", () => ({
  load: vi.fn().mockRejectedValue(new Error("no tauri runtime in unit test")),
}))

vi.mock("@tauri-apps/api/event", () => ({
  emit: vi.fn().mockResolvedValue(undefined),
  emitTo: vi.fn().mockResolvedValue(undefined),
  listen: vi.fn().mockResolvedValue(() => {}),
}))

function jsonResponse(body: unknown, status = 200, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...(headers ?? {}),
    },
  })
}

describe("Audio Mode — BibleBrainProvider & Store", () => {
  beforeEach(() => {
    resetDefaultAudioScriptureProvider()
    useBroadcastStore.setState({ isLive: false, liveVerse: null, currentMedia: null })
    useHymnStore.setState({ activeStanzaId: null })
    useWorldStore.setState({ enabled: false })
    useSettingsStore.setState({ bibleBrainApiKey: "", allowBundledAudioKey: false })
    useAudioModeStore.setState({
      enabled: false,
      isConsoleOpen: false,
      hasAcknowledgedDataWarning: false,
      pendingPlayConfirmation: false,
      overrideLiveScreen: true,
      isLiveTakeover: false,
      isSavingOffline: false,
      savedOfflineKeys: {},
      languages: [],
      languageSearch: "",
      selectedLanguageCode: null,
      bibles: [],
      selectedBible: null,
      copyright: null,
      selectedBookId: null,
      selectedChapter: 1,
      chapterBundle: null,
      activeSegmentIndex: 0,
      activeVerseIndex: 0,
      lastProjectedVerse: null,
      isPlaying: false,
      currentTimeSec: 0,
      durationSec: 0,
      isOfflineDrop: false,
      errorMessage: null,
    })
  })

  it("handles no-key state cleanly with zero network requests and leaves Default/World Mode untouched", async () => {
    const fetchSpy = vi.fn()
    const provider = new BibleBrainProvider({
      getApiKey: () => "",
      fetchFn: fetchSpy as unknown as typeof fetch,
    })
    setAudioScriptureProvider(provider)

    expect(useAudioModeStore.getState().isProviderConfigured()).toBe(false)

    // Turning Audio Mode ON without a key shows clear not-configured state and makes 0 fetch calls
    await useAudioModeStore.getState().toggleAudioMode(true)
    expect(useAudioModeStore.getState().enabled).toBe(true)
    expect(fetchSpy).not.toHaveBeenCalled()

    // Turning Audio Mode OFF keeps Default & World Mode untouched with 0 fetch calls
    await useAudioModeStore.getState().toggleAudioMode(false)
    const defaultVerse = toVerseRenderData(
      {
        id: 1,
        translation_id: 1,
        book_number: 43,
        book_name: "John",
        book_abbreviation: "Jhn",
        chapter: 3,
        verse: 16,
        text: "For God so loved the world...",
      },
      "KJV"
    )
    expect(defaultVerse).toEqual({
      reference: "John 3:16 (KJV)",
      segments: [{ verseNumber: 16, text: "For God so loved the world..." }],
    })
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it("filters languages and pairs Text+Audio strictly within the same Bible version, identifying DA timed & /download/list filesets", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const u = new URL(String(input))
      if (u.pathname.endsWith("/languages")) {
        return jsonResponse({
          data: [
            { iso: "amh", name: "Amharic", autonym: "አማርኛ", bibles: 3 },
            { iso: "arb", name: "Arabic, Standard", autonym: "العربية", bibles: 4 },
            { iso: "khm", name: "Khmer", autonym: "ខ្មែរ", bibles: 2 },
          ],
          meta: { pagination: { total_pages: 1 } },
        })
      }
      if (u.pathname.endsWith("/download/list")) {
        return jsonResponse({
          data: [{ id: "ARBVDPN2DA" }, { id: "ARBVDPN_ET" }],
          meta: { pagination: { total_pages: 1 } },
        })
      }
      if (u.pathname.endsWith("/timestamps")) {
        return jsonResponse([{ fileset_id: "ARBVDPN2DA" }])
      }
      if (u.pathname.endsWith("/bibles")) {
        expect(u.searchParams.get("language_code")).toBe("arb")
        return jsonResponse({
          data: [
            {
              // Same version has BOTH text_plain AND main MP3 DA audio (plus compressed SA stream)
              abbr: "ARBVDP",
              name: "Arabic Van Dyck",
              vname: "الكتاب المقدس فان دايك",
              iso: "arb",
              language: "Arabic",
              alphabet: { script: "Arab", direction: "rtl" },
              filesets: {
                "dbp-prod": [
                  { id: "ARBVDPN_ET", type: "text_plain", size: "NT" },
                  { id: "ARBVDPN2SA", type: "audio_stream", size: "NT", codec: "opus" },
                  { id: "ARBVDPN2DA", type: "audio_drama", size: "NT", codec: "mp3" },
                ],
              },
            },
            {
              // Audio-only Bible (must NOT pair with ARBVDP's text!)
              abbr: "ARBAUD",
              name: "Arabic Spoken Audio Only",
              iso: "arb",
              alphabet: { script: "Arab", direction: "rtl" },
              filesets: {
                "dbp-prod": [{ id: "ARBAUDN1DA", type: "audio", size: "NT", codec: "mp3" }],
              },
            },
            {
              // Text-only Bible (must NOT pair with ARBAUD's audio!)
              abbr: "ARBTXT",
              name: "Arabic Text Only Edition",
              iso: "arb",
              alphabet: { script: "Arab", direction: "rtl" },
              filesets: {
                "dbp-prod": [{ id: "ARBTXTN_ET", type: "text_plain", size: "NT" }],
              },
            },
          ],
          meta: { pagination: { total_pages: 1 } },
        })
      }
      throw new Error(`Unexpected URL: ${u}`)
    })

    const provider = new BibleBrainProvider({
      getApiKey: () => "test-key",
      fetchFn: fetchMock as unknown as typeof fetch,
    })

    const filteredLangs = await provider.listLanguages("አማርኛ")
    expect(filteredLangs).toHaveLength(1)
    expect(filteredLangs[0]?.code).toBe("amh")

    const bibles = await provider.listBiblesByLanguage("arb")
    expect(bibles).toHaveLength(3)

    const vanDyck = bibles.find((b) => b.id === "ARBVDP")!
    expect(vanDyck.capabilities).toEqual({
      hasText: true,
      hasAudio: true,
      hasTextAndAudio: true,
      hasTimestamps: true,
      isDownloadable: true,
    })
    expect(vanDyck.direction).toBe("rtl")
    expect(vanDyck.script).toBe("Arab")
    // Main MP3 DA fileset is ranked ahead of compressed SA stream so timestamps work
    expect(vanDyck.audioFilesets[0]?.id).toBe("ARBVDPN2DA")
    expect(isMainMp3DaFileset(vanDyck.audioFilesets[0]!)).toBe(true)

    const audioOnly = bibles.find((b) => b.id === "ARBAUD")!
    expect(audioOnly.capabilities.hasTextAndAudio).toBe(false)
    expect(audioOnly.capabilities.hasAudio).toBe(true)
    expect(audioOnly.capabilities.hasText).toBe(false)
    expect(audioOnly.capabilities.isDownloadable).toBe(false)

    const textOnly = bibles.find((b) => b.id === "ARBTXT")!
    expect(textOnly.capabilities.hasTextAndAudio).toBe(false)
    expect(textOnly.capabilities.hasText).toBe(true)
    expect(textOnly.capabilities.hasAudio).toBe(false)
  })

  it("parses timestamps, drives custom verse numbering auto-advance, and auto-continues to next chapter", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const u = new URL(String(input))
      const p = u.pathname
      if (p.endsWith("/download/list")) return jsonResponse({ data: [] })
      if (p.endsWith("/timestamps")) return jsonResponse([{ fileset_id: "ENGESVN2DA" }])
      if (p.endsWith("/bibles/ENGESV")) {
        return jsonResponse({
          data: {
            abbr: "ENGESV",
            name: "English Standard",
            iso: "eng",
            alphabet: { script: "Latn", direction: "ltr" },
            filesets: {
              "dbp-prod": [
                { id: "ENGESVN_ET", type: "text_plain", size: "NT" },
                { id: "ENGESVN2DA", type: "audio_drama", size: "NT", codec: "mp3" },
              ],
            },
            books: [
              { book_id: "JHN", name: "John", chapters: [1, 2], testament: "NT" },
            ],
          },
        })
      }
      if (p.endsWith("/copyright")) {
        return jsonResponse({
          data: [
            {
              copyright: {
                copyright_holder: "Crossway",
                copyright_statement: "© 2001 Crossway Bibles",
              },
            },
          ],
        })
      }
      if (p.endsWith("/timestamps/ENGESVN2DA/JHN/1")) {
        return jsonResponse({
          data: [
            { verse_start: 0, timestamp: 0 },
            { verse_start: 1, verse_start_alt: "1-2", timestamp: 2.5 },
            { verse_start: 3, verse_start_alt: "3", timestamp: 9.2 },
          ],
        })
      }
      if (p.endsWith("/timestamps/ENGESVN2DA/JHN/2")) {
        return jsonResponse({
          data: [{ verse_start: 1, timestamp: 1.0 }],
        })
      }
      if (p.endsWith("/bibles/filesets/ENGESVN_ET/JHN/1")) {
        // Notice combined verse "1-2" + verse "3" to prove non-assumed numbering works
        return jsonResponse({
          data: [
            { verse_start: 1, verse_end: 2, verse_start_alt: "1-2", verse_text: "In the beginning was the Word, and He was with God." },
            { verse_start: 3, verse_start_alt: "3", verse_text: "All things were made through Him." },
          ],
        })
      }
      if (p.endsWith("/bibles/filesets/ENGESVN2DA/JHN/1")) {
        return jsonResponse({
          data: [{ path: "https://cdn.example.com/JHN_1.mp3", duration: 120 }],
        })
      }
      if (p.endsWith("/bibles/filesets/ENGESVN_ET/JHN/2")) {
        return jsonResponse({
          data: [
            { verse_start: 1, verse_text: "On the third day there was a wedding at Cana." },
          ],
        })
      }
      if (p.endsWith("/bibles/filesets/ENGESVN2DA/JHN/2")) {
        return jsonResponse({
          data: [{ path: "https://cdn.example.com/JHN_2.mp3", duration: 95 }],
        })
      }
      throw new Error(`Unhandled path: ${p}`)
    })

    const provider = new BibleBrainProvider({
      getApiKey: () => "test-key",
      fetchFn: fetchMock as unknown as typeof fetch,
    })
    setAudioScriptureProvider(provider)

    await useAudioModeStore.getState().toggleAudioMode(true)
    await useAudioModeStore.getState().selectBible("ENGESV")

    // Rule 8: Never auto-start audio on selection
    expect(useAudioModeStore.getState().isPlaying).toBe(false)
    // First play requires one-time data warning confirmation
    useAudioModeStore.getState().requestPlay()
    expect(useAudioModeStore.getState().pendingPlayConfirmation).toBe(true)
    expect(useAudioModeStore.getState().isPlaying).toBe(false)

    await useAudioModeStore.getState().confirmDataWarningAndPlay()
    expect(useAudioModeStore.getState().isPlaying).toBe(true)

    useBroadcastStore.getState().setLive(true)
    useAudioModeStore.getState().onAudioTimeUpdate(3.0, 120)
    expect(useAudioModeStore.getState().activeVerseIndex).toBe(0)
    expect(
      deriveLiveVerse({ isLive: true, selectedVerse: null, translation: "KJV" })?.reference
    ).toBe("John 1:1-2 (ENGESV)")

    // Auto-advance when playback crosses 9.2s timestamp
    useAudioModeStore.getState().onAudioTimeUpdate(9.5, 120)
    expect(useAudioModeStore.getState().activeVerseIndex).toBe(1)
    expect(useBroadcastStore.getState().liveVerse?.reference).toBe("John 1:3 (ENGESV)")
    expect(useBroadcastStore.getState().liveVerse?.segments[0]?.text).toBe(
      "All things were made through Him."
    )

    // Auto-continue into Chapter 2 when Chapter 1 ends
    await useAudioModeStore.getState().onChapterEnded()
    expect(useAudioModeStore.getState().selectedChapter).toBe(2)
    expect(useAudioModeStore.getState().isPlaying).toBe(true)
    expect(useAudioModeStore.getState().chapterBundle?.verses[0]?.text).toContain("Cana")

    // Stream-only storage rule: turning Audio Mode OFF clears non-downloadable chapter buffer
    expect(useAudioModeStore.getState().chapterBundle?.canPersistOffline).toBe(false)
    await useAudioModeStore.getState().toggleAudioMode(false)
    expect(useAudioModeStore.getState().chapterBundle).toBeNull()
  })

  it("backs off exponentially on HTTP 429 and honors Retry-After headers", async () => {
    const sleeps: number[] = []
    let calls = 0
    const fetchMock = vi.fn(async () => {
      calls += 1
      if (calls === 1) {
        return jsonResponse({ error: "rate limited" }, 429, { "Retry-After": "2" })
      }
      if (calls === 2) {
        return jsonResponse({ error: "rate limited" }, 429)
      }
      return jsonResponse({
        data: [{ iso: "hin", name: "Hindi", autonym: "हिन्दी", bibles: 2 }],
        meta: { pagination: { total_pages: 1 } },
      })
    })

    const provider = new BibleBrainProvider({
      getApiKey: () => "test-key",
      fetchFn: fetchMock as unknown as typeof fetch,
      sleepFn: async (ms) => {
        sleeps.push(ms)
      },
      baseBackoffMs: 500,
    })

    const langs = await provider.listLanguages()
    expect(calls).toBe(3)
    expect(sleeps).toEqual([2000, 1000])
    expect(langs[0]?.code).toBe("hin")
  })

  it("handles mid-service network drop gracefully by keeping current verse on screen, stopping audio quietly, and recovering on reconnect", async () => {
    let networkDown = false
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (networkDown) {
        throw new TypeError("Failed to fetch")
      }
      const p = new URL(String(input)).pathname
      if (p.endsWith("/download/list")) return jsonResponse({ data: [] })
      if (p.endsWith("/timestamps")) return jsonResponse([])
      if (p.endsWith("/bibles/HINDI1")) {
        return jsonResponse({
          data: {
            abbr: "HINDI1",
            name: "Hindi Contemporary",
            iso: "hin",
            alphabet: { script: "Deva", direction: "ltr" },
            filesets: {
              "dbp-prod": [
                { id: "HIN_ET", type: "text_plain", size: "NT" },
                { id: "HIN_DA", type: "audio", size: "NT", codec: "mp3" },
              ],
            },
            books: [{ book_id: "MAT", name: "मत्ती", chapters: [1, 2], testament: "NT" }],
          },
        })
      }
      if (p.endsWith("/copyright")) return jsonResponse({ data: [] })
      if (p.endsWith("/HIN_ET/MAT/1")) {
        return jsonResponse({
          data: [{ verse_start: 1, verse_text: "यीशु मसीह की वंशावली" }],
        })
      }
      if (p.endsWith("/HIN_DA/MAT/1")) {
        return jsonResponse({ data: [{ path: "https://cdn.example.com/MAT_1.mp3" }] })
      }
      if (p.endsWith("/HIN_ET/MAT/2")) {
        return jsonResponse({
          data: [{ verse_start: 1, verse_text: "हेरोदेस राजा के दिनों में" }],
        })
      }
      if (p.endsWith("/HIN_DA/MAT/2")) {
        return jsonResponse({ data: [{ path: "https://cdn.example.com/MAT_2.mp3" }] })
      }
      return jsonResponse({ data: [] })
    })

    const provider = new BibleBrainProvider({
      getApiKey: () => "test-key",
      fetchFn: fetchMock as unknown as typeof fetch,
    })
    setAudioScriptureProvider(provider)

    await useAudioModeStore.getState().toggleAudioMode(true)
    await useAudioModeStore.getState().selectBible("HINDI1")
    await useAudioModeStore.getState().confirmDataWarningAndPlay()
    expect(useAudioModeStore.getState().isPlaying).toBe(true)

    // Simulate network drop mid-service while advancing to chapter 2
    networkDown = true
    await useAudioModeStore.getState().loadChapter("MAT", 2, { autoPlay: true })

    const droppedState = useAudioModeStore.getState()
    expect(droppedState.isPlaying).toBe(false)
    expect(droppedState.isOfflineDrop).toBe(true)
    // Current text stays safely on screen (never blank!)
    expect(droppedState.deriveCurrentVerseRenderData()?.segments[0]?.text).toBe(
      "यीशु मसीह की वंशावली"
    )

    // Connection returns -> retry loads MAT 2 cleanly
    networkDown = false
    await useAudioModeStore.getState().retryAfterReconnect()
    expect(useAudioModeStore.getState().isOfflineDrop).toBe(false)
    expect(useAudioModeStore.getState().chapterBundle?.verses[0]?.text).toBe(
      "हेरोदेस राजा के दिनों में"
    )
  })

  it("findActiveVerseIndexAtTime resolves exact and combined verse labels accurately", () => {
    const verses = [
      { verseStart: 1, verseLabel: "1", text: "Verse one" },
      { verseStart: 2, verseEnd: 3, verseLabel: "2-3", text: "Combined two and three" },
      { verseStart: 4, verseLabel: "4", text: "Verse four" },
    ]
    const timestamps = [
      { verseStart: 1, verseLabel: "1", timestampSec: 0.5 },
      { verseStart: 2, verseLabel: "2", timestampSec: 4.0 },
      { verseStart: 4, verseLabel: "4", timestampSec: 11.2 },
    ]
    expect(findActiveVerseIndexAtTime(verses, timestamps, 0.0)).toBe(0)
    expect(findActiveVerseIndexAtTime(verses, timestamps, 5.5)).toBe(1)
    expect(findActiveVerseIndexAtTime(verses, timestamps, 12.0)).toBe(2)
  })

  it("gates bundled API key behind Allow Key consent (0 network calls until allowed) and activates immediately once allowed", async () => {
    vi.stubEnv("BIBLE_BRAIN_API_KEY", "test-bundled-secret-key")
    const fetchSpy = vi.fn(async () =>
      jsonResponse({
        data: [{ iso: "eng", name: "English", autonym: "English", bibles: 1 }],
        meta: { pagination: { total_pages: 1 } },
      })
    )
    const prevFetch = globalThis.fetch
    globalThis.fetch = fetchSpy as unknown as typeof fetch

    try {
      resetDefaultAudioScriptureProvider()

      // Consent NOT granted yet -> gated with pending consent flag & 0 network calls
      expect(useAudioModeStore.getState().isProviderConfigured()).toBe(false)
      expect(useAudioModeStore.getState().hasBundledKeyPendingConsent()).toBe(true)

      await useAudioModeStore.getState().toggleAudioMode(true)
      expect(fetchSpy).not.toHaveBeenCalled()

      // Operator clicks "Allow Key"
      useSettingsStore.getState().setAllowBundledAudioKey(true)
      expect(useAudioModeStore.getState().isProviderConfigured()).toBe(true)
      expect(useAudioModeStore.getState().hasBundledKeyPendingConsent()).toBe(false)

      await useAudioModeStore.getState().loadLanguages(true)
      expect(fetchSpy).toHaveBeenCalled()
      expect(useAudioModeStore.getState().languages[0]?.code).toBe("eng")
    } finally {
      globalThis.fetch = prevFetch
      vi.unstubAllEnvs()
    }
  })

  it("overrideLiveScreen clears blocking Media Bucket, turns Live ON, and tracks chapter switches aloud", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const p = new URL(String(input)).pathname
      if (p.endsWith("/languages")) {
        return jsonResponse({ data: [{ iso: "eng", name: "English", autonym: "English", bibles: 1 }] })
      }
      if (p.endsWith("/download/list")) {
        return jsonResponse({ data: [] })
      }
      if (p.endsWith("/bibles") && !p.includes("/bibles/")) {
        return jsonResponse({
          data: [
            {
              abbr: "ENGKJV",
              name: "King James Version",
              iso: "eng",
              language: "English",
              alphabet: { script: "Latn", direction: "ltr" },
              filesets: {
                "dbp-prod": [
                  { id: "ENGKJV_ET", type: "text_plain", size: "C" },
                  { id: "ENGKJV_DA", type: "audio", size: "NT", codec: "mp3" },
                ],
              },
            },
          ],
          meta: { pagination: { total_pages: 1 } },
        })
      }
      if (p.endsWith("/bibles/ENGKJV")) {
        return jsonResponse({
          data: {
            abbr: "ENGKJV",
            name: "King James Version",
            iso: "eng",
            alphabet: { script: "Latn", direction: "ltr" },
            filesets: {
              "dbp-prod": [
                { id: "ENGKJV_ET", type: "text_plain", size: "C" },
                { id: "ENGKJV_DA", type: "audio", size: "NT", codec: "mp3" },
              ],
            },
            books: [{ book_id: "JHN", name: "John", chapters: [1, 2, 3], testament: "NT" }],
          },
        })
      }
      if (p.endsWith("/copyright")) return jsonResponse({ data: [] })
      if (p.endsWith("/ENGKJV_ET/JHN/1")) {
        return jsonResponse({
          data: [{ verse_start: 1, verse_text: "In the beginning was the Word." }],
        })
      }
      if (p.endsWith("/ENGKJV_ET/JHN/3")) {
        return jsonResponse({
          data: [{ verse_start: 16, verse_text: "For God so loved the world." }],
        })
      }
      if (p.includes("/ENGKJV_DA/JHN/")) {
        return jsonResponse({ data: [{ path: "https://cdn.example.com/JHN.mp3" }] })
      }
      return jsonResponse({ data: [] })
    })

    setAudioScriptureProvider(
      new BibleBrainProvider({
        getApiKey: () => "test-key",
        fetchFn: fetchMock as unknown as typeof fetch,
      })
    )

    // Pre-seed blocking media & Live = OFF
    useBroadcastStore.setState({
      isLive: false,
      currentMedia: {
        id: "media-bg-1",
        name: "Sermon Title Slide",
        type: "image",
        filePath: "/tmp/slide.png",
        fileUrl: "asset://slide.png",
        createdAt: Date.now(),
      },
    })

    await useAudioModeStore.getState().toggleAudioMode(true)
    useAudioModeStore.getState().setOverrideLiveScreen(true)
    await useAudioModeStore.getState().selectBible("ENGKJV")
    await useAudioModeStore.getState().confirmDataWarningAndPlay()

    // Pressing Play with overrideLiveScreen cleared media & turned Live ON
    expect(useBroadcastStore.getState().isLive).toBe(true)
    expect(useBroadcastStore.getState().currentMedia).toBeNull()
    expect(
      deriveLiveVerse({ isLive: true, selectedVerse: null, translation: "KJV" })
        ?.reference
    ).toBe("John 1:1 (ENGKJV)")

    // Switch chapter to John 3 & press Play -> immediately updates Live output
    await useAudioModeStore.getState().loadChapter("JHN", 3, { autoPlay: true })
    expect(useBroadcastStore.getState().isLive).toBe(true)
    const ch3 = deriveLiveVerse({
      isLive: true,
      selectedVerse: null,
      translation: "KJV",
    })
    expect(ch3?.reference).toBe("John 3:16 (ENGKJV)")
    expect(ch3?.segments[0]?.text).toBe("For God so loved the world.")
  })

  it("populates seeded language directory immediately on Audio Mode ON even if remote /languages times out, and wipes ephemeral next-chapter prefetch on OFF", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const p = new URL(String(input)).pathname
      if (p.endsWith("/languages")) {
        throw new Error("Upstream timeout")
      }
      if (p.endsWith("/download/list")) {
        return jsonResponse({ data: [] })
      }
      if (p.endsWith("/bibles/HAUBSB")) {
        return jsonResponse({
          data: {
            abbr: "HAUBSB",
            name: "Hausa Bible",
            iso: "hau",
            alphabet: { script: "Latn", direction: "ltr" },
            filesets: {
              "dbp-prod": [
                { id: "HAUBSB_ET", type: "text_plain", size: "NT" },
                { id: "HAUBSB_DA", type: "audio", size: "NT", codec: "mp3" },
              ],
            },
            books: [{ book_id: "JHN", name: "Yohanna", chapters: [1, 2], testament: "NT" }],
          },
        })
      }
      if (p.endsWith("/copyright")) return jsonResponse({ data: [] })
      if (p.includes("/timestamps/")) {
        throw new Error("Timestamps endpoint timed out")
      }
      if (p.endsWith("/HAUBSB_ET/JHN/1")) {
        return jsonResponse({ data: [{ verse_start: 1, verse_text: "Farko akwai Kalma." }] })
      }
      if (p.endsWith("/HAUBSB_DA/JHN/1")) {
        return jsonResponse({ data: [{ path: "https://cdn.example.com/HAU_JHN_1.mp3" }] })
      }
      if (p.endsWith("/HAUBSB_ET/JHN/2")) {
        return jsonResponse({ data: [{ verse_start: 1, verse_text: "A rana ta uku..." }] })
      }
      if (p.endsWith("/HAUBSB_DA/JHN/2")) {
        return jsonResponse({ data: [{ path: "https://cdn.example.com/HAU_JHN_2.mp3" }] })
      }
      return jsonResponse({ data: [] })
    })

    const provider = new BibleBrainProvider({
      getApiKey: () => "test-key",
      fetchFn: fetchMock as unknown as typeof fetch,
    })
    setAudioScriptureProvider(provider)

    await useAudioModeStore.getState().toggleAudioMode(true)
    // Seeded directory stays immediately usable despite /languages error!
    expect(useAudioModeStore.getState().languages.length).toBeGreaterThan(50)
    expect(useAudioModeStore.getState().languages.some((l) => l.code === "hau")).toBe(true)
    expect(useAudioModeStore.getState().errorMessage).toBeNull()

    // Select Bible -> chapter 1 loads cleanly even though /timestamps failed, and playback prefetches chapter 2
    await useAudioModeStore.getState().selectBible("HAUBSB")
    await useAudioModeStore.getState().confirmDataWarningAndPlay()
    expect(useAudioModeStore.getState().chapterBundle?.timestamps).toEqual([])
    expect(useAudioModeStore.getState().chapterBundle?.verses[0]?.text).toBe(
      "Farko akwai Kalma."
    )

    // Allow background prefetch microtasks to settle
    await new Promise((r) => setTimeout(r, 25))
    expect(
      fetchMock.mock.calls.some(([url]) => String(url).includes("/JHN/2"))
    ).toBe(true)

    // Turning Audio Mode OFF wipes ephemeral chapter buffer
    await useAudioModeStore.getState().toggleAudioMode(false)
    expect(useAudioModeStore.getState().chapterBundle).toBeNull()
  })

  it("sendToLive clears media & active hymn, defaults NT-audio-only Bibles to NT, bypasses cache on refresh, guards duplicate chapter-end, and blocks offline save for stream-only filesets", async () => {
    let languageFetchCount = 0
    let chapter2FetchCount = 0

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const p = new URL(String(input)).pathname
      if (p.endsWith("/languages")) {
        languageFetchCount += 1
        return jsonResponse({ data: [{ iso: "eng", name: "English", autonym: "English", bibles: 1 }] })
      }
      if (p.endsWith("/download/list")) return jsonResponse({ data: [] })
      if (p.endsWith("/bibles/ENGWEB")) {
        return jsonResponse({
          data: {
            abbr: "ENGWEB",
            name: "World English Bible",
            iso: "eng",
            alphabet: { script: "Latn", direction: "ltr" },
            filesets: {
              "dbp-prod": [
                { id: "ENGWEBO_ET", type: "text_plain", size: "OT" },
                { id: "ENGWEBN_ET", type: "text_plain", size: "NT" },
                // NT-only audio fileset (no OT audio)
                { id: "ENGWEBN2DA", type: "audio_drama", size: "NT", codec: "mp3" },
              ],
            },
            books: [
              { book_id: "GEN", name: "Genesis", chapters: [1], testament: "OT" },
              { book_id: "MAT", name: "Matthew", chapters: [1, 2, 3], testament: "NT" },
            ],
          },
        })
      }
      if (p.endsWith("/copyright")) return jsonResponse({ data: [] })
      if (p.endsWith("/ENGWEBN_ET/MAT/1")) {
        return jsonResponse({ data: [{ verse_start: 1, verse_text: "The book of the genealogy of Jesus Christ." }] })
      }
      if (p.endsWith("/ENGWEBN2DA/MAT/1")) {
        return jsonResponse({ data: [{ path: "https://cdn.example.com/MAT_1.mp3", duration: 60 }] })
      }
      if (p.endsWith("/ENGWEBN_ET/MAT/2")) {
        chapter2FetchCount += 1
        return jsonResponse({ data: [{ verse_start: 1, verse_text: "Now when Jesus was born in Bethlehem." }] })
      }
      if (p.endsWith("/ENGWEBN2DA/MAT/2")) {
        return jsonResponse({ data: [{ path: "https://cdn.example.com/MAT_2.mp3", duration: 60 }] })
      }
      if (p.endsWith("/ENGWEBN_ET/MAT/3")) {
        return jsonResponse({ data: [{ verse_start: 1, verse_text: "In those days John the Baptist came." }] })
      }
      if (p.endsWith("/ENGWEBN2DA/MAT/3")) {
        return jsonResponse({ data: [{ path: "https://cdn.example.com/MAT_3.mp3", duration: 60 }] })
      }
      return jsonResponse({ data: [] })
    })

    setAudioScriptureProvider(
      new BibleBrainProvider({
        getApiKey: () => "test-key",
        fetchFn: fetchMock as unknown as typeof fetch,
      })
    )

    await useAudioModeStore.getState().toggleAudioMode(true)
    const initialLangCalls = languageFetchCount
    // Cache-bypass refresh must re-query /languages
    await useAudioModeStore.getState().loadLanguages(true, true)
    expect(languageFetchCount).toBe(initialLangCalls + 1)

    // NT-audio-only Bible should automatically open on Matthew 1 (NT), not text-only Genesis 1
    await useAudioModeStore.getState().selectBible("ENGWEB")
    expect(useAudioModeStore.getState().selectedBookId).toBe("MAT")
    expect(useAudioModeStore.getState().selectedChapter).toBe(1)

    // Stream-only chapter must refuse offline saving (Rule 9)
    expect(useAudioModeStore.getState().chapterBundle?.canPersistOffline).toBe(false)
    const saved = await useAudioModeStore.getState().saveCurrentChapterOffline()
    expect(saved).toBe(false)

    // Pre-seed active hymn, blocking media, Live OFF, override OFF, and acknowledged data warning
    useAudioModeStore.setState({ hasAcknowledgedDataWarning: true, overrideLiveScreen: false })
    useHymnStore.setState({ activeStanzaId: "stanza-1" })
    useBroadcastStore.setState({
      isLive: false,
      currentMedia: {
        id: "m1",
        name: "Welcome.jpg",
        type: "image",
        filePath: "/welcome.jpg",
        fileUrl: "asset://welcome.jpg",
        createdAt: Date.now(),
      },
    })

    const readyToView = useAudioModeStore.getState().sendToLive({ startPlayback: true })
    expect(readyToView).toBe(true)
    expect(useBroadcastStore.getState().isLive).toBe(true)
    expect(useBroadcastStore.getState().currentMedia).toBeNull()
    expect(useHymnStore.getState().activeStanzaId).toBeNull()
    expect(useAudioModeStore.getState().overrideLiveScreen).toBe(true)
    expect(useAudioModeStore.getState().isLiveTakeover).toBe(true)
    expect(useAudioModeStore.getState().isPlaying).toBe(true)
    expect(useBroadcastStore.getState().liveVerse?.reference).toBe("Matthew 1:1 (ENGWEB)")

    // Duplicate concurrent onChapterEnded must only advance MAT 1 -> MAT 2 (never skip to MAT 3)
    await Promise.all([
      useAudioModeStore.getState().onChapterEnded(),
      useAudioModeStore.getState().onChapterEnded(),
    ])
    expect(useAudioModeStore.getState().selectedChapter).toBe(2)
    expect(chapter2FetchCount).toBeGreaterThanOrEqual(1)
  })

  it("matches NTPOTP testaments, appends auth to 4.dbt.io m3u8 playlists, expands MP3 HLS segments, falls back to sibling filesets on 404, and labels audio coverage accurately", async () => {
    expect(filesetMatchesTestament("NTPOTP", true)).toBe(true)
    expect(filesetMatchesTestament("NTPOTP", false)).toBe(true)
    expect(filesetMatchesTestament("NT", false)).toBe(false)
    expect(filesetMatchesTestament("C", false)).toBe(true)

    expect(
      getAudioCoverageLabel({
        audioFilesets: [{ id: "A", type: "audio", size: "NT" }],
      })
    ).toBe("NT Audio")
    expect(
      getAudioCoverageLabel({
        audioFilesets: [
          { id: "A", type: "audio", size: "OT" },
          { id: "B", type: "audio", size: "NT" },
        ],
      })
    ).toBe("Full Audio")
    expect(
      getAudioCoverageLabel({
        audioFilesets: [{ id: "A", type: "audio", size: "NTPOTP" }],
      })
    ).toBe("Audio Portions")

    const authed = appendBibleBrainAuthIfNeeded(
      "https://4.dbt.io/api/bible/filesets/YORDOAP1DA/JHN-1--/playlist.m3u8",
      "my-key"
    )
    expect(authed).toContain("v=4")
    expect(authed).toContain("key=my-key")

    const playlist = [
      "#EXTM3U",
      "#EXTINF:100.0,",
      "https://d1gd73roq7kqw6.cloudfront.net/audio/seg1.mp3?Expires=123",
      "#EXTINF:80.5,",
      "https://d1gd73roq7kqw6.cloudfront.net/audio/seg2.mp3?Expires=123",
      "#EXT-X-ENDLIST",
    ].join("\n")
    const segs = parseM3u8AudioSegments(playlist, authed)
    expect(segs).toHaveLength(2)
    expect(segs[0]?.startSec).toBe(0)
    expect(segs[1]?.startSec).toBe(100)

    // MPEG-TS playlists cannot play natively in Chromium <audio> -> returns []
    expect(parseM3u8AudioSegments("#EXTM3U\n#EXTINF:10,\nhttps://cdn.example.com/a.ts", authed)).toEqual([])

    // Sibling fallback: 1DA returns 404, 2DA returns m3u8 playlist with 2 MP3 segments
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const u = String(input)
      if (u.includes("/languages")) return jsonResponse({ data: [{ iso: "yor", name: "Yoruba", autonym: "Yorùbá", bibles: 1 }] })
      if (u.includes("/download/list")) return jsonResponse({ data: [] })
      if (u.includes("/bibles/YORDOA")) {
        return jsonResponse({
          data: {
            abbr: "YORDOA",
            name: "Yoruba Audio",
            iso: "yor",
            alphabet: { script: "Latn", direction: "ltr" },
            filesets: {
              "dbp-prod": [
                { id: "YORDOAP1DA", type: "audio", size: "NTP", codec: "mp3" },
                { id: "YORDOAP2DA", type: "audio_drama", size: "NTP", codec: "mp3" },
              ],
            },
            books: [{ book_id: "JHN", name: "John", chapters: [1, 2], testament: "NT" }],
          },
        })
      }
      if (u.includes("/copyright")) return jsonResponse({ data: [] })
      if (u.includes("/timestamps/")) return jsonResponse({ data: [] })
      if (u.includes("/bibles/filesets/YORDOAP1DA/JHN/1")) {
        return new Response("Not Found", { status: 404 })
      }
      if (u.includes("/bibles/filesets/YORDOAP2DA/JHN/1")) {
        return jsonResponse({
          data: [{ path: "https://4.dbt.io/api/bible/filesets/YORDOAP2DA/JHN-1--/playlist.m3u8" }],
        })
      }
      if (u.includes("playlist.m3u8") && u.includes("key=test-key")) {
        return new Response(playlist, { status: 200, headers: { "Content-Type": "application/x-mpegURL" } })
      }
      if (u.includes("/bibles/filesets/YORDOAP2DA/JHN/2")) {
        return jsonResponse({ data: [{ path: "https://cdn.example.com/JHN_2.mp3", duration: 90 }] })
      }
      return new Response("Not Found", { status: 404 })
    })

    setAudioScriptureProvider(
      new BibleBrainProvider({
        getApiKey: () => "test-key",
        fetchFn: fetchMock as unknown as typeof fetch,
      })
    )

    await useAudioModeStore.getState().toggleAudioMode(true)
    await useAudioModeStore.getState().selectBible("YORDOA")
    const b1 = useAudioModeStore.getState().chapterBundle!
    expect(b1.audioFilesetId).toBe("YORDOAP2DA")
    expect(b1.audioSegments).toHaveLength(2)
    expect(b1.audioUrl).toContain("seg1.mp3")

    // Finishing segment 0 advances to segment 1 inside the SAME chapter (not chapter 2)
    useAudioModeStore.setState({ hasAcknowledgedDataWarning: true, isPlaying: true })
    await useAudioModeStore.getState().onChapterEnded()
    expect(useAudioModeStore.getState().selectedChapter).toBe(1)
    expect(useAudioModeStore.getState().activeSegmentIndex).toBe(1)
    expect(useAudioModeStore.getState().isPlaying).toBe(true)

    // Cumulative timestamp reporting adds segment startSec (100 + 25 = 125)
    useAudioModeStore.getState().onAudioTimeUpdate(25, 80.5)
    expect(useAudioModeStore.getState().currentTimeSec).toBe(125)

    // Finishing final segment 1 advances into chapter 2 and resets activeSegmentIndex to 0
    await useAudioModeStore.getState().onChapterEnded()
    expect(useAudioModeStore.getState().selectedChapter).toBe(2)
    expect(useAudioModeStore.getState().activeSegmentIndex).toBe(0)
  })
})
