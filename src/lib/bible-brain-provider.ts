import type {
  AudioBibleCapabilities,
  AudioBibleDetail,
  AudioBibleSummary,
  AudioBookInfo,
  AudioChapterBundle,
  AudioCopyrightInfo,
  AudioFilesetInfo,
  AudioLanguageEntry,
  AudioScriptureProvider,
  AudioTimestampEntry,
  AudioVerseItem,
  ScriptDirection,
} from "@/types/audio-mode"
import { AUDIO_LANGUAGES_SEED } from "@/data/audio-languages-seed"

export const BIBLE_BRAIN_BASE_URL = "https://4.dbt.io/api"
export const BIBLE_BRAIN_SOURCE_CREDIT = "Source: Faith Comes By Hearing / Bible Brain" as const

/** Rate limit: 1,500 requests per 5 minutes per IP (keep conservative safety margin). */
const WINDOW_MS = 5 * 60 * 1000
const MAX_REQUESTS_PER_WINDOW = 1400
const CATALOG_CACHE_TTL_MS = 10 * 60 * 1000
const DEFAULT_REQUEST_TIMEOUT_MS = 20_000
const FAST_METADATA_TIMEOUT_MS = 4_500
const CHAPTER_TIMESTAMPS_TIMEOUT_MS = 12_000
const DEFAULT_ESTIMATED_CHAPTER_BYTES = 2_400_000 // ~2.4 MB typical 3-min 64kbps MP3 chapter

const USFM_TO_BOOK_NUMBER: Record<string, number> = {
  GEN: 1, EXO: 2, LEV: 3, NUM: 4, DEU: 5, JOS: 6, JDG: 7, RUT: 8,
  "1SA": 9, "2SA": 10, "1KI": 11, "2KI": 12, "1CH": 13, "2CH": 14, EZR: 15, NEH: 16,
  EST: 17, JOB: 18, PSA: 19, PRO: 20, ECC: 21, SNG: 22, ISA: 23, JER: 24,
  LAM: 25, EZK: 26, DAN: 27, HOS: 28, JOL: 29, AMO: 30, OBA: 31, JON: 32,
  MIC: 33, NAM: 34, HAB: 35, ZEP: 36, HAG: 37, ZEC: 38, MAL: 39,
  MAT: 40, MRK: 41, LUK: 42, JHN: 43, ACT: 44, ROM: 45, "1CO": 46, "2CO": 47,
  GAL: 48, EPH: 49, PHP: 50, COL: 51, "1TH": 52, "2TH": 53, "1TI": 54, "2TI": 55,
  TIT: 56, PHM: 57, HEB: 58, JAS: 59, "1PE": 60, "2PE": 61, "1JN": 62, "2JN": 63,
  "3JN": 64, JUD: 65, REV: 66,
}

const NT_BOOKS = new Set([
  "MAT", "MRK", "LUK", "JHN", "ACT", "ROM", "1CO", "2CO", "GAL", "EPH",
  "PHP", "COL", "1TH", "2TH", "1TI", "2TI", "TIT", "PHM", "HEB", "JAS",
  "1PE", "2PE", "1JN", "2JN", "3JN", "JUD", "REV",
])

export function resolveBuildTimeBibleBrainKey(): string {
  try {
    const key =
      import.meta.env?.BIBLE_BRAIN_API_KEY ||
      import.meta.env?.VITE_BIBLE_BRAIN_API_KEY ||
      ""
    return String(key).trim()
  } catch {
    return ""
  }
}

export function resolveProxyBaseUrl(): string {
  try {
    const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env
    const url = env?.VITE_BIBLE_BRAIN_PROXY_URL || ""
    return url.trim().replace(/\/+$/, "")
  } catch {
    return ""
  }
}

export function isTextFilesetType(type: string): boolean {
  const t = type.toLowerCase()
  return t === "text_plain" || t === "text_format" || t === "text_json"
}

export function isAudioFilesetType(type: string): boolean {
  const t = type.toLowerCase()
  return (
    t === "audio" ||
    t === "audio_drama" ||
    t === "audio_stream" ||
    t === "audio_drama_stream"
  )
}

/**
 * Main MP3 filesets ending in `DA` (e.g. ENGESVN2DA, ENGKJV2DA) carry verse-level timestamps,
 * whereas compressed/stream (`SA`, `-opus16`, HLS `.m3u8`) variants do not.
 */
export function isMainMp3DaFileset(fileset: Pick<AudioFilesetInfo, "id" | "type" | "codec">): boolean {
  const cleanId = fileset.id.trim().toUpperCase()
  if (cleanId.includes("-OPUS") || cleanId.endsWith("SA")) return false
  if (fileset.type.toLowerCase().includes("stream")) return false
  if (fileset.codec && fileset.codec.toLowerCase() !== "mp3") return false
  return cleanId.endsWith("DA")
}

function rankTextFileset(fs: AudioFilesetInfo): number {
  const t = fs.type.toLowerCase()
  if (t === "text_plain") return 0
  if (t === "text_json") return 1
  if (t === "text_format") return 2
  return 9
}

function rankAudioFileset(fs: AudioFilesetInfo, timedSet: Set<string>): number {
  let score = 10
  if (timedSet.has(fs.id.toUpperCase())) score -= 6
  if (isMainMp3DaFileset(fs)) score -= 4
  if (fs.type.toLowerCase() === "audio") score -= 1
  return score
}

function filesetMatchesTestament(sizeCode: string, isNt: boolean): boolean {
  const s = sizeCode.toUpperCase()
  if (s === "C") return true
  if (isNt) return s.startsWith("NT")
  return s.startsWith("OT")
}

export function selectFilesetForBook(
  filesets: AudioFilesetInfo[],
  bookId: string,
  preferMainMp3Da = false,
  timedSet?: Set<string>
): AudioFilesetInfo | null {
  if (filesets.length === 0) return null
  const isNt = NT_BOOKS.has(bookId.toUpperCase())
  const matching = filesets.filter((f) => filesetMatchesTestament(f.size, isNt))
  const pool = matching.length > 0 ? matching : filesets
  if (!preferMainMp3Da) {
    return [...pool].sort((a, b) => rankTextFileset(a) - rankTextFileset(b))[0] ?? null
  }
  const tSet = timedSet ?? new Set<string>()
  return [...pool].sort((a, b) => rankAudioFileset(a, tSet) - rankAudioFileset(b, tSet))[0] ?? null
}

/**
 * Pure timestamp lookup used during playback `timeupdate` ticks to find the active verse
 * strictly from the fileset's own timestamps and verse list.
 */
export function findActiveVerseIndexAtTime(
  verses: readonly AudioVerseItem[],
  timestamps: readonly AudioTimestampEntry[],
  currentTimeSec: number
): number {
  if (timestamps.length === 0) return -1
  let activeTs: AudioTimestampEntry | null = null
  for (const ts of timestamps) {
    if (currentTimeSec + 0.05 >= ts.timestampSec) {
      activeTs = ts
    } else {
      break
    }
  }
  if (!activeTs) return 0

  if (verses.length === 0) return 0

  const exactLabelIdx = verses.findIndex(
    (v) => v.verseLabel.trim() === activeTs!.verseLabel.trim()
  )
  if (exactLabelIdx !== -1) return exactLabelIdx

  const startMatchIdx = verses.findIndex((v) => v.verseStart === activeTs!.verseStart)
  if (startMatchIdx !== -1) return startMatchIdx

  // Range match (e.g. combined verse 1-2 in translation)
  const rangeIdx = verses.findIndex(
    (v) =>
      v.verseEnd !== undefined &&
      activeTs!.verseStart >= v.verseStart &&
      activeTs!.verseStart <= v.verseEnd
  )
  return rangeIdx !== -1 ? rangeIdx : 0
}

interface CacheBucket<T> {
  expiresAt: number
  value: T
}

export interface BibleBrainProviderOptions {
  getApiKey?: () => string
  baseUrl?: string
  proxyBaseUrl?: string
  fetchFn?: typeof fetch
  sleepFn?: (ms: number) => Promise<void>
  maxRetries?: number
  baseBackoffMs?: number
}

export class BibleBrainProvider implements AudioScriptureProvider {
  public readonly id = "bible-brain"
  public readonly displayName = "Faith Comes By Hearing / Bible Brain"

  private readonly getKeyFn: () => string
  private readonly baseUrl: string
  private readonly proxyBaseUrl: string
  private readonly fetchFn: typeof fetch
  private readonly sleepFn: (ms: number) => Promise<void>
  private readonly maxRetries: number
  private readonly baseBackoffMs: number

  private requestTimestamps: number[] = []
  private inflight = new Map<string, Promise<unknown>>()
  private languagesCache: CacheBucket<AudioLanguageEntry[]> | null = null
  private biblesByLangCache = new Map<string, CacheBucket<AudioBibleSummary[]>>()
  private bibleDetailCache = new Map<string, CacheBucket<AudioBibleDetail>>()
  private copyrightCache = new Map<string, CacheBucket<AudioCopyrightInfo>>()
  private downloadableSetCache: CacheBucket<Set<string>> | null = null
  /** Offline-permitted chapter cache ONLY for filesets present in /download/list */
  private permittedOfflineCache = new Map<string, AudioChapterBundle>()
  /** Ephemeral in-memory playback buffer (strictly cleared on Audio Mode OFF; never written to disk) */
  private sessionChapterBuffer = new Map<string, AudioChapterBundle>()

  constructor(options: BibleBrainProviderOptions = {}) {
    this.getKeyFn = options.getApiKey ?? resolveBuildTimeBibleBrainKey
    this.baseUrl = (options.baseUrl ?? BIBLE_BRAIN_BASE_URL).replace(/\/+$/, "")
    this.proxyBaseUrl = (options.proxyBaseUrl ?? resolveProxyBaseUrl()).replace(/\/+$/, "")
    this.fetchFn = options.fetchFn ?? ((input, init) => fetch(input, init))
    this.sleepFn =
      options.sleepFn ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)))
    this.maxRetries = options.maxRetries ?? 3
    this.baseBackoffMs = options.baseBackoffMs ?? 600
  }

  public getApiKey(): string {
    return this.getKeyFn().trim()
  }

  public isConfigured(): boolean {
    return this.getApiKey().length > 0 || this.proxyBaseUrl.length > 0
  }

  public getSeedLanguages(): AudioLanguageEntry[] {
    return AUDIO_LANGUAGES_SEED
  }

  public invalidateCatalogCache(scope: "languages" | "bibles" | "chapter" | "all" = "all"): void {
    this.inflight.clear()
    if (scope === "languages" || scope === "all") {
      this.languagesCache = null
    }
    if (scope === "bibles" || scope === "all") {
      this.biblesByLangCache.clear()
      this.bibleDetailCache.clear()
      this.downloadableSetCache = null
      this.copyrightCache.clear()
    }
    if (scope === "chapter" || scope === "all") {
      this.sessionChapterBuffer.clear()
    }
  }

  public clearMemoryCaches(): void {
    this.inflight.clear()
    this.languagesCache = null
    this.biblesByLangCache.clear()
    this.bibleDetailCache.clear()
    this.copyrightCache.clear()
    this.downloadableSetCache = null
    // Rule 9: strictly wipe ephemeral stream-only buffer; only /download/list-permitted entries remain eligible offline.
    this.sessionChapterBuffer.clear()
  }

  private async enforceRateWindow(): Promise<void> {
    const now = Date.now()
    this.requestTimestamps = this.requestTimestamps.filter((t) => now - t < WINDOW_MS)
    if (this.requestTimestamps.length >= MAX_REQUESTS_PER_WINDOW) {
      const oldest = this.requestTimestamps[0] ?? now
      const waitMs = Math.max(100, WINDOW_MS - (now - oldest) + 50)
      await this.sleepFn(waitMs)
      const after = Date.now()
      this.requestTimestamps = this.requestTimestamps.filter((t) => after - t < WINDOW_MS)
    }
    this.requestTimestamps.push(Date.now())
  }

  private async fetchWithTimeout(
    targetUrl: string,
    timeoutMs: number
  ): Promise<Response> {
    if (timeoutMs <= 0 || typeof AbortController === "undefined") {
      return this.fetchFn(targetUrl, {
        method: "GET",
        headers: { Accept: "application/json" },
      })
    }
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      return await this.fetchFn(targetUrl, {
        method: "GET",
        headers: { Accept: "application/json" },
        signal: controller.signal,
      })
    } finally {
      clearTimeout(timer)
    }
  }

  private async requestJson<T>(
    path: string,
    params: Record<string, string | number | undefined> = {},
    timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS
  ): Promise<T> {
    const cleanPath = path.startsWith("/") ? path : `/${path}`
    const key = this.getApiKey()
    if (!key && !this.proxyBaseUrl) {
      throw new Error("Bible Brain API key is not configured.")
    }

    const buildUrl = (root: string, includeKey: boolean): URL => {
      const u = new URL(`${root}${cleanPath}`)
      u.searchParams.set("v", "4")
      for (const [k, v] of Object.entries(params)) {
        if (v !== undefined && v !== "") {
          u.searchParams.set(k, String(v))
        }
      }
      if (includeKey && key) {
        u.searchParams.set("key", key)
      }
      return u
    }

    const dedupUrl = buildUrl(this.baseUrl, false)
    const dedupKey = dedupUrl.toString()

    const existing = this.inflight.get(dedupKey)
    if (existing) {
      return existing as Promise<T>
    }

    const run = (async (): Promise<T> => {
      // Phase 2 fast path: edge metadata cache proxy (omits client key in URL)
      if (this.proxyBaseUrl) {
        const proxyRoot = this.proxyBaseUrl.endsWith("/api")
          ? this.proxyBaseUrl
          : `${this.proxyBaseUrl}/api`
        const proxyUrl = buildUrl(proxyRoot, false)
        try {
          const proxyRes = await this.fetchWithTimeout(proxyUrl.toString(), timeoutMs)
          if (proxyRes.ok) {
            return (await proxyRes.json()) as T
          }
        } catch {
          // Fall through cleanly to direct Bible Brain API if edge proxy is unreachable
        }
        if (!key) {
          throw new Error(`Bible Brain edge proxy unavailable on ${cleanPath}`)
        }
      }

      const directUrl = buildUrl(this.baseUrl, true)
      let attempt = 0
      let transientRetries = 0
      while (true) {
        await this.enforceRateWindow()
        let response: Response
        try {
          response = await this.fetchWithTimeout(directUrl.toString(), timeoutMs)
        } catch (err) {
          const isAbortTimeout =
            err instanceof Error && (err.name === "AbortError" || err.name === "TimeoutError")
          if (isAbortTimeout && transientRetries < 1) {
            transientRetries += 1
            await this.sleepFn(this.baseBackoffMs)
            continue
          }
          throw err
        }

        if (response.status === 429) {
          if (attempt >= this.maxRetries) {
            throw new Error(
              "Bible Brain rate limit reached (HTTP 429). Please wait a moment and try again."
            )
          }
          const retryAfterRaw = response.headers?.get?.("Retry-After")
          const retryAfterSec = retryAfterRaw ? Number.parseFloat(retryAfterRaw) : NaN
          const delayMs =
            Number.isFinite(retryAfterSec) && retryAfterSec > 0
              ? Math.round(retryAfterSec * 1000)
              : this.baseBackoffMs * Math.pow(2, attempt)
          attempt += 1
          await this.sleepFn(delayMs)
          continue
        }

        if (response.status >= 502 && response.status <= 504 && transientRetries < 1) {
          transientRetries += 1
          await this.sleepFn(this.baseBackoffMs)
          continue
        }

        if (!response.ok) {
          throw new Error(`Bible Brain API error (HTTP ${response.status}) on ${cleanPath}`)
        }

        return (await response.json()) as T
      }
    })()

    this.inflight.set(dedupKey, run)
    try {
      return await run
    } finally {
      this.inflight.delete(dedupKey)
    }
  }

  public async getDownloadableFilesets(): Promise<Set<string>> {
    const now = Date.now()
    if (this.downloadableSetCache && this.downloadableSetCache.expiresAt > now) {
      return this.downloadableSetCache.value
    }

    const ids = new Set<string>()
    try {
      // Single bounded page with tight 3.5s timeout (never block browsing for 35s across 5 pages)
      const res = await this.requestJson<{
        data?: Array<Record<string, unknown>>
      }>("/download/list", { limit: 500, page: 1 }, FAST_METADATA_TIMEOUT_MS)

      for (const item of res.data ?? []) {
        const id =
          (typeof item.id === "string" && item.id) ||
          (typeof item.fileset_id === "string" && item.fileset_id) ||
          (typeof item.asset_id === "string" && item.asset_id) ||
          ""
        if (id) ids.add(id.trim().toUpperCase())
      }
    } catch {
      // Non-fatal: treat as stream-only when /download/list is unavailable or times out.
    }

    this.downloadableSetCache = {
      expiresAt: now + CATALOG_CACHE_TTL_MS,
      value: ids,
    }
    return ids
  }

  private async getTimedFilesets(): Promise<Set<string>> {
    // Never crawl global GET /timestamps (350s upstream hang): isMainMp3DaFileset()
    // identifies timed MP3 DA filesets in 0 ms and chapter timestamps load lazily.
    return new Set<string>()
  }

  private parseLanguageRows(
    rows: Array<Record<string, unknown>>,
    into: Map<string, AudioLanguageEntry>
  ): void {
    for (const item of rows) {
      const code = typeof item.iso === "string" ? item.iso.trim().toLowerCase() : ""
      if (!code) continue
      const name =
        (typeof item.name === "string" && item.name.trim()) || code.toUpperCase()
      const autonym =
        (typeof item.autonym === "string" && item.autonym.trim()) || name
      const biblesCount =
        typeof item.bibles === "number" ? item.bibles : undefined
      if (biblesCount !== undefined && biblesCount <= 0) continue
      into.set(code, { code, name, autonym, biblesCount })
    }
  }

  public async listLanguages(search?: string): Promise<AudioLanguageEntry[]> {
    const now = Date.now()
    let allLanguages: AudioLanguageEntry[]

    if (this.languagesCache && this.languagesCache.expiresAt > now) {
      allLanguages = this.languagesCache.value
    } else {
      const byIso = new Map<string, AudioLanguageEntry>()
      // Single page fetch (capped at 1 page so opening never waits 2+ minutes across 18 pages)
      const res = await this.requestJson<{
        data?: Array<Record<string, unknown>>
      }>("/languages", { limit: 500, page: 1 }, DEFAULT_REQUEST_TIMEOUT_MS)

      this.parseLanguageRows(res.data ?? [], byIso)

      allLanguages = Array.from(byIso.values()).sort((a, b) =>
        a.name.localeCompare(b.name)
      )
      this.languagesCache = {
        expiresAt: now + CATALOG_CACHE_TTL_MS,
        value: allLanguages,
      }
    }

    const q = (search ?? "").trim().toLowerCase()
    if (!q) return allLanguages
    return allLanguages.filter(
      (l) =>
        l.code.toLowerCase().includes(q) ||
        l.name.toLowerCase().includes(q) ||
        l.autonym.toLowerCase().includes(q)
    )
  }

  public async searchLanguagesRemote(query: string): Promise<AudioLanguageEntry[]> {
    const clean = query.trim()
    if (clean.length < 2) return []
    const res = await this.requestJson<{
      data?: Array<Record<string, unknown>>
    }>(`/languages/search/${encodeURIComponent(clean)}`, {}, 8_000)

    const byIso = new Map<string, AudioLanguageEntry>()
    this.parseLanguageRows(res.data ?? [], byIso)
    return Array.from(byIso.values()).sort((a, b) => a.name.localeCompare(b.name))
  }

  private parseBibleSummary(
    raw: Record<string, unknown>,
    downloadableSet: Set<string>,
    timedSet: Set<string>,
    fallbackLangCode?: string
  ): AudioBibleSummary | null {
    const id =
      (typeof raw.abbr === "string" && raw.abbr.trim()) ||
      (typeof raw.id === "string" && raw.id.trim()) ||
      ""
    if (!id) return null

    const name =
      (typeof raw.name === "string" && raw.name.trim()) ||
      (typeof raw.vname === "string" && raw.vname.trim()) ||
      id
    const vname = (typeof raw.vname === "string" && raw.vname.trim()) || name

    const languageObj =
      raw.language && typeof raw.language === "object"
        ? (raw.language as Record<string, unknown>)
        : null
    const languageCode = (
      (typeof raw.iso === "string" && raw.iso) ||
      (languageObj && typeof languageObj.iso === "string" && languageObj.iso) ||
      fallbackLangCode ||
      ""
    )
      .trim()
      .toLowerCase()
    const languageName =
      (typeof raw.language === "string" && raw.language.trim()) ||
      (languageObj && typeof languageObj.name === "string" && languageObj.name.trim()) ||
      languageCode.toUpperCase()

    const alphabetObj =
      raw.alphabet && typeof raw.alphabet === "object"
        ? (raw.alphabet as Record<string, unknown>)
        : null
    const rawDir =
      (alphabetObj && typeof alphabetObj.direction === "string" && alphabetObj.direction) ||
      (typeof raw.direction === "string" && raw.direction) ||
      "ltr"
    const direction: ScriptDirection = rawDir.toLowerCase() === "rtl" ? "rtl" : "ltr"
    const script =
      (alphabetObj &&
        ((typeof alphabetObj.script === "string" && alphabetObj.script) ||
          (typeof alphabetObj.name === "string" && alphabetObj.name))) ||
      ""

    // Extract filesets strictly belonging to THIS Bible object only (never pair across Bibles)
    const rawFilesetsContainer = raw.filesets
    const rawFilesetList: Array<Record<string, unknown>> = []
    if (Array.isArray(rawFilesetsContainer)) {
      for (const f of rawFilesetsContainer) {
        if (f && typeof f === "object") rawFilesetList.push(f as Record<string, unknown>)
      }
    } else if (rawFilesetsContainer && typeof rawFilesetsContainer === "object") {
      for (const group of Object.values(rawFilesetsContainer as Record<string, unknown>)) {
        if (Array.isArray(group)) {
          for (const f of group) {
            if (f && typeof f === "object") rawFilesetList.push(f as Record<string, unknown>)
          }
        }
      }
    }

    const seenFs = new Set<string>()
    const textFilesets: AudioFilesetInfo[] = []
    const audioFilesets: AudioFilesetInfo[] = []

    for (const f of rawFilesetList) {
      const fsId = typeof f.id === "string" ? f.id.trim() : ""
      const fsType =
        (typeof f.type === "string" && f.type.trim()) ||
        (typeof f.set_type_code === "string" && f.set_type_code.trim()) ||
        ""
      const fsSize =
        (typeof f.size === "string" && f.size.trim()) ||
        (typeof f.set_size_code === "string" && f.set_size_code.trim()) ||
        "C"
      if (!fsId || !fsType) continue
      const dedup = `${fsId}:${fsType}`
      if (seenFs.has(dedup)) continue
      seenFs.add(dedup)

      const info: AudioFilesetInfo = {
        id: fsId,
        type: fsType,
        size: fsSize,
        codec: typeof f.codec === "string" ? f.codec : undefined,
        bitrate: typeof f.bitrate === "string" ? f.bitrate : undefined,
        volume: typeof f.volume === "string" ? f.volume : undefined,
      }

      if (isTextFilesetType(fsType)) {
        textFilesets.push(info)
      } else if (isAudioFilesetType(fsType)) {
        audioFilesets.push(info)
      }
    }

    textFilesets.sort((a, b) => rankTextFileset(a) - rankTextFileset(b))
    audioFilesets.sort((a, b) => rankAudioFileset(a, timedSet) - rankAudioFileset(b, timedSet))

    const hasText = textFilesets.length > 0
    const hasAudio = audioFilesets.length > 0
    if (!hasText && !hasAudio) return null

    const hasTimestamps = audioFilesets.some((fs) =>
      timedSet.size > 0
        ? timedSet.has(fs.id.toUpperCase())
        : isMainMp3DaFileset(fs)
    )
    const isDownloadable = [...textFilesets, ...audioFilesets].some((fs) =>
      downloadableSet.has(fs.id.toUpperCase())
    )

    const capabilities: AudioBibleCapabilities = {
      hasText,
      hasAudio,
      hasTextAndAudio: hasText && hasAudio,
      hasTimestamps,
      isDownloadable,
    }

    return {
      id,
      abbreviation: id,
      name,
      vname,
      languageCode,
      languageName,
      direction,
      script,
      textFilesets,
      audioFilesets,
      capabilities,
    }
  }

  public async listBiblesByLanguage(languageCode: string): Promise<AudioBibleSummary[]> {
    const iso = languageCode.trim().toLowerCase()
    if (!iso) return []

    const now = Date.now()
    const cached = this.biblesByLangCache.get(iso)
    if (cached && cached.expiresAt > now) {
      return cached.value
    }

    const [downloadableSet, timedSet, firstPage] = await Promise.all([
      this.getDownloadableFilesets(),
      this.getTimedFilesets(),
      this.requestJson<{
        data?: Array<Record<string, unknown>>
        meta?: { pagination?: { total_pages?: number } }
      }>("/bibles", {
        language_code: iso,
        limit: 100,
        page: 1,
      }),
    ])

    const results: AudioBibleSummary[] = []
    for (const raw of firstPage.data ?? []) {
      const parsed = this.parseBibleSummary(raw, downloadableSet, timedSet, iso)
      if (parsed) results.push(parsed)
    }

    const totalPages = Math.min(2, firstPage.meta?.pagination?.total_pages ?? 1)
    if (totalPages > 1 && (firstPage.data?.length ?? 0) > 0) {
      const nextPage = await this.requestJson<{
        data?: Array<Record<string, unknown>>
      }>("/bibles", {
        language_code: iso,
        limit: 100,
        page: 2,
      }).catch(() => ({ data: [] }))
      for (const raw of nextPage.data ?? []) {
        const parsed = this.parseBibleSummary(raw, downloadableSet, timedSet, iso)
        if (parsed) results.push(parsed)
      }
    }

    // Prioritize Text+Audio + Timed first so users immediately see the richest autonomous Bibles
    results.sort((a, b) => {
      if (a.capabilities.hasTextAndAudio !== b.capabilities.hasTextAndAudio) {
        return a.capabilities.hasTextAndAudio ? -1 : 1
      }
      if (a.capabilities.hasTimestamps !== b.capabilities.hasTimestamps) {
        return a.capabilities.hasTimestamps ? -1 : 1
      }
      if (a.capabilities.hasAudio !== b.capabilities.hasAudio) {
        return a.capabilities.hasAudio ? -1 : 1
      }
      return a.name.localeCompare(b.name)
    })

    this.biblesByLangCache.set(iso, {
      expiresAt: now + CATALOG_CACHE_TTL_MS,
      value: results,
    })
    return results
  }

  public async getBibleDetail(bibleId: string): Promise<AudioBibleDetail> {
    const cleanId = bibleId.trim()
    const now = Date.now()
    const cached = this.bibleDetailCache.get(cleanId)
    if (cached && cached.expiresAt > now) {
      return cached.value
    }

    const [res, downloadableSet, timedSet] = await Promise.all([
      this.requestJson<{ data?: Record<string, unknown> } | Record<string, unknown>>(
        `/bibles/${encodeURIComponent(cleanId)}`
      ),
      this.getDownloadableFilesets(),
      this.getTimedFilesets(),
    ])

    const rawData =
      res && typeof res === "object" && "data" in res && res.data && typeof res.data === "object"
        ? (res.data as Record<string, unknown>)
        : (res as Record<string, unknown>)

    const summary = this.parseBibleSummary(rawData, downloadableSet, timedSet)
    if (!summary) {
      throw new Error(`No usable audio or text filesets found on Bible ${cleanId}.`)
    }

    const rawBooks = Array.isArray(rawData.books) ? rawData.books : []
    const books: AudioBookInfo[] = []

    for (const rb of rawBooks) {
      if (!rb || typeof rb !== "object") continue
      const b = rb as Record<string, unknown>
      const bookId = typeof b.book_id === "string" ? b.book_id.trim().toUpperCase() : ""
      if (!bookId) continue
      const name = (typeof b.name === "string" && b.name.trim()) || bookId
      const nameShort = (typeof b.name_short === "string" && b.name_short.trim()) || name
      const chapters = Array.isArray(b.chapters)
        ? b.chapters
            .map((c) => (typeof c === "number" ? c : Number.parseInt(String(c), 10)))
            .filter((n) => Number.isFinite(n) && n > 0)
        : [1]
      const testament =
        (typeof b.testament === "string" && b.testament.trim()) ||
        (NT_BOOKS.has(bookId) ? "NT" : "OT")

      books.push({
        bookId,
        name,
        nameShort,
        chapters: chapters.length > 0 ? chapters : [1],
        testament,
        canonicalBookNumber: USFM_TO_BOOK_NUMBER[bookId],
      })
    }

    const detail: AudioBibleDetail = {
      ...summary,
      books,
    }
    this.bibleDetailCache.set(cleanId, {
      expiresAt: now + CATALOG_CACHE_TTL_MS,
      value: detail,
    })
    return detail
  }

  public async getChapterBundle(
    bible: AudioBibleDetail,
    bookId: string,
    chapter: number
  ): Promise<AudioChapterBundle> {
    const cleanBookId = bookId.trim().toUpperCase()
    const cacheKey = `${bible.id}:${cleanBookId}:${chapter}`
    const cachedOffline = this.permittedOfflineCache.get(cacheKey)
    if (cachedOffline) {
      return cachedOffline
    }
    const cachedSession = this.sessionChapterBuffer.get(cacheKey)
    if (cachedSession) {
      return cachedSession
    }

    const [downloadableSet, timedSet] = await Promise.all([
      this.getDownloadableFilesets(),
      this.getTimedFilesets(),
    ])

    const textFs = selectFilesetForBook(bible.textFilesets, cleanBookId, false)
    const audioFs = selectFilesetForBook(bible.audioFilesets, cleanBookId, true, timedSet)
    const bookMeta = bible.books.find((b) => b.bookId === cleanBookId)

    const catchMissing404Only = (err: unknown): { data: Array<Record<string, unknown>> } => {
      const msg = err instanceof Error ? err.message : String(err)
      if (msg.includes("HTTP 404")) {
        return { data: [] }
      }
      throw err
    }

    const [textResult, audioResult, timestampsResult] = await Promise.all([
      textFs
        ? this.requestJson<{ data?: Array<Record<string, unknown>> }>(
            `/bibles/filesets/${encodeURIComponent(textFs.id)}/${encodeURIComponent(cleanBookId)}/${chapter}`,
            {},
            DEFAULT_REQUEST_TIMEOUT_MS
          ).catch(catchMissing404Only)
        : Promise.resolve({ data: [] }),
      audioFs
        ? this.requestJson<{ data?: Array<Record<string, unknown>> }>(
            `/bibles/filesets/${encodeURIComponent(audioFs.id)}/${encodeURIComponent(cleanBookId)}/${chapter}`,
            {},
            DEFAULT_REQUEST_TIMEOUT_MS
          ).catch(catchMissing404Only)
        : Promise.resolve({ data: [] }),
      audioFs && isMainMp3DaFileset(audioFs)
        ? this.requestJson<{ data?: Array<Record<string, unknown>> }>(
            `/timestamps/${encodeURIComponent(audioFs.id)}/${encodeURIComponent(cleanBookId)}/${chapter}`,
            {},
            CHAPTER_TIMESTAMPS_TIMEOUT_MS
          ).catch(() => ({ data: [] }))
        : Promise.resolve({ data: [] }),
    ])

    // Parse verses strictly using the fileset's own verse sequence & labels
    const verses: AudioVerseItem[] = []
    for (const row of textResult.data ?? []) {
      const text = typeof row.verse_text === "string" ? row.verse_text.trim() : ""
      if (!text) continue
      const rawStart = row.verse_start
      const verseStart =
        typeof rawStart === "number"
          ? rawStart
          : Number.parseInt(String(rawStart ?? verses.length + 1), 10) || verses.length + 1
      const rawEnd = row.verse_end
      const verseEnd =
        rawEnd !== undefined && rawEnd !== null
          ? Number.parseInt(String(rawEnd), 10) || undefined
          : undefined
      const verseLabel =
        (typeof row.verse_start_alt === "string" && row.verse_start_alt.trim()) ||
        (verseEnd && verseEnd > verseStart ? `${verseStart}-${verseEnd}` : String(verseStart))

      // Merge multi-row paragraphs sharing the exact same verseLabel in DBP text_plain responses
      const prev = verses[verses.length - 1]
      if (prev && prev.verseLabel === verseLabel) {
        prev.text = `${prev.text} ${text}`.trim()
      } else {
        verses.push({ verseStart, verseEnd, verseLabel, text })
      }
    }

    // Parse chapter audio stream path and duration/size estimate
    const audioRow = (audioResult.data ?? [])[0]
    const audioUrl =
      audioRow && typeof audioRow.path === "string" && audioRow.path.trim()
        ? audioRow.path.trim()
        : null
    const durationSeconds =
      audioRow && typeof audioRow.duration === "number" && audioRow.duration > 0
        ? audioRow.duration
        : audioRow && typeof audioRow.duration === "string"
        ? Number.parseFloat(audioRow.duration) || undefined
        : undefined
    const fileSizeRaw =
      audioRow && (typeof audioRow.filesize_in_bytes === "number" || typeof audioRow.file_size === "number")
        ? Number(audioRow.filesize_in_bytes ?? audioRow.file_size)
        : undefined
    const estimatedBytes =
      fileSizeRaw && fileSizeRaw > 0
        ? fileSizeRaw
        : durationSeconds && durationSeconds > 0
        ? Math.round(durationSeconds * 8_000) // ~64kbps MP3 = 8 KB/s
        : audioUrl
        ? DEFAULT_ESTIMATED_CHAPTER_BYTES
        : 0

    // Parse timestamps in ascending order (verse 0 intro headers skipped or mapped cleanly)
    const timestamps: AudioTimestampEntry[] = []
    for (const row of timestampsResult.data ?? []) {
      const tsRaw = row.timestamp
      const timestampSec =
        typeof tsRaw === "number" ? tsRaw : Number.parseFloat(String(tsRaw ?? ""))
      if (!Number.isFinite(timestampSec) || timestampSec < 0) continue

      const vsRaw = row.verse_start
      const verseStart =
        typeof vsRaw === "number" ? vsRaw : Number.parseInt(String(vsRaw ?? "0"), 10) || 0
      if (verseStart <= 0) continue
      const verseLabel =
        (typeof row.verse_start_alt === "string" && row.verse_start_alt.trim()) ||
        String(verseStart)

      timestamps.push({ verseStart, verseLabel, timestampSec })
    }
    timestamps.sort((a, b) => a.timestampSec - b.timestampSec)

    const canPersistOffline = Boolean(
      (audioFs ? downloadableSet.has(audioFs.id.toUpperCase()) : true) &&
        (textFs ? downloadableSet.has(textFs.id.toUpperCase()) : true) &&
        (audioFs || textFs)
    )

    const bundle: AudioChapterBundle = {
      bibleId: bible.id,
      bookId: cleanBookId,
      bookName: bookMeta?.name ?? cleanBookId,
      chapter,
      audioUrl,
      audioFilesetId: audioFs?.id ?? null,
      textFilesetId: textFs?.id ?? null,
      verses,
      timestamps,
      estimatedBytes,
      durationSeconds,
      canPersistOffline,
    }

    // Rule 9: ONLY persist/retain offline if permitted in /download/list;
    // otherwise keep only a short ephemeral in-memory buffer cleared on Audio Mode OFF.
    if (canPersistOffline) {
      this.permittedOfflineCache.set(cacheKey, bundle)
    } else {
      if (this.sessionChapterBuffer.size >= 4) {
        const oldestKey = this.sessionChapterBuffer.keys().next().value
        if (oldestKey) this.sessionChapterBuffer.delete(oldestKey)
      }
      this.sessionChapterBuffer.set(cacheKey, bundle)
    }

    return bundle
  }

  public async getCopyright(bible: AudioBibleSummary): Promise<AudioCopyrightInfo> {
    const now = Date.now()
    const cached = this.copyrightCache.get(bible.id)
    if (cached && cached.expiresAt > now) {
      return cached.value
    }

    const primaryFileset = bible.textFilesets[0] ?? bible.audioFilesets[0]
    if (!primaryFileset) {
      return {
        bibleId: bible.id,
        filesetIds: [],
        copyrightText: `${bible.name} (${bible.abbreviation})`,
        sourceAttribution: BIBLE_BRAIN_SOURCE_CREDIT,
      }
    }

    try {
      const res = await this.requestJson<
        Array<Record<string, unknown>> | { data?: Array<Record<string, unknown>> }
      >(`/bibles/filesets/${encodeURIComponent(primaryFileset.id)}/copyright`)

      const rows = Array.isArray(res) ? res : res.data ?? []
      const statements: string[] = []
      let holder: string | undefined
      let date: string | undefined

      for (const row of rows) {
        const cObj =
          row.copyright && typeof row.copyright === "object"
            ? (row.copyright as Record<string, unknown>)
            : row
        if (typeof cObj.copyright_holder === "string" && cObj.copyright_holder.trim()) {
          holder = holder ?? cObj.copyright_holder.trim()
        }
        if (typeof cObj.copyright_date === "string" && cObj.copyright_date.trim()) {
          date = date ?? cObj.copyright_date.trim()
        }
        const stmt =
          (typeof cObj.copyright === "string" && cObj.copyright.trim()) ||
          (typeof cObj.copyright_statement === "string" && cObj.copyright_statement.trim()) ||
          (typeof cObj.copyright_text === "string" && cObj.copyright_text.trim()) ||
          ""
        if (stmt && !statements.includes(stmt)) {
          statements.push(stmt)
        }
      }

      const copyrightText =
        statements.join(" ") ||
        [holder ? `© ${date ? `${date} ` : ""}${holder}` : "", bible.name]
          .filter(Boolean)
          .join(" — ")

      const info: AudioCopyrightInfo = {
        bibleId: bible.id,
        filesetIds: [primaryFileset.id],
        copyrightDate: date,
        copyrightHolder: holder,
        copyrightText,
        sourceAttribution: BIBLE_BRAIN_SOURCE_CREDIT,
      }
      this.copyrightCache.set(bible.id, {
        expiresAt: now + CATALOG_CACHE_TTL_MS,
        value: info,
      })
      return info
    } catch {
      return {
        bibleId: bible.id,
        filesetIds: [primaryFileset.id],
        copyrightText: `${bible.name} (${bible.abbreviation})`,
        sourceAttribution: BIBLE_BRAIN_SOURCE_CREDIT,
      }
    }
  }
}
