export type ScriptDirection = "ltr" | "rtl"

export interface AudioFilesetInfo {
  id: string
  type: string
  size: string
  codec?: string
  bitrate?: string
  volume?: string
}

export interface AudioBibleCapabilities {
  hasText: boolean
  hasAudio: boolean
  /** True ONLY when both text and audio filesets belong to this exact Bible ID */
  hasTextAndAudio: boolean
  /** True when verse-level timestamps are available on an MP3 DA fileset */
  hasTimestamps: boolean
  /** True ONLY when at least one fileset appears in /download/list for the configured API key */
  isDownloadable: boolean
}

export interface AudioLanguageEntry {
  code: string
  name: string
  autonym: string
  biblesCount?: number
}

export interface AudioBibleSummary {
  id: string
  abbreviation: string
  name: string
  vname: string
  languageCode: string
  languageName: string
  direction: ScriptDirection
  script: string
  textFilesets: AudioFilesetInfo[]
  audioFilesets: AudioFilesetInfo[]
  capabilities: AudioBibleCapabilities
}

export interface AudioBookInfo {
  bookId: string
  name: string
  nameShort: string
  chapters: number[]
  testament: "OT" | "NT" | string
  canonicalBookNumber?: number
}

export interface AudioBibleDetail extends AudioBibleSummary {
  books: AudioBookInfo[]
}

export interface AudioVerseItem {
  verseStart: number
  verseEnd?: number
  /** Exact verse number/label from the fileset itself (never assumed English numbering) */
  verseLabel: string
  text: string
}

export interface AudioTimestampEntry {
  verseStart: number
  verseLabel: string
  /** Start time of the verse in seconds */
  timestampSec: number
}

export interface AudioChapterSegment {
  url: string
  durationSec: number
  startSec: number
}

export interface AudioChapterBundle {
  bibleId: string
  bookId: string
  bookName: string
  chapter: number
  /** Direct HTTPS MP3 stream URL (or first segment of an HLS MP3 playlist) or ephemeral in-memory blob: URL; null if text-only */
  audioUrl: string | null
  /** Optional sequential direct-audio segments expanded from a Bible Brain HLS `.m3u8` MP3 playlist */
  audioSegments?: AudioChapterSegment[]
  audioFilesetId: string | null
  textFilesetId: string | null
  verses: AudioVerseItem[]
  timestamps: AudioTimestampEntry[]
  /** Estimated data usage for streaming this chapter in bytes */
  estimatedBytes: number
  /** Duration in seconds if reported by API */
  durationSeconds?: number
  /** True ONLY when fileset is listed in /download/list for our key */
  canPersistOffline: boolean
}

export interface AudioCopyrightInfo {
  bibleId: string
  filesetIds: string[]
  copyrightDate?: string
  copyrightHolder?: string
  copyrightText: string
  sourceAttribution: "Source: Faith Comes By Hearing / Bible Brain"
}

export interface AudioScriptureProvider {
  readonly id: string
  readonly displayName: string
  isConfigured(): boolean
  getSeedLanguages?(): AudioLanguageEntry[]
  listLanguages(search?: string): Promise<AudioLanguageEntry[]>
  searchLanguagesRemote?(query: string): Promise<AudioLanguageEntry[]>
  listBiblesByLanguage(languageCode: string): Promise<AudioBibleSummary[]>
  getBibleDetail(bibleId: string): Promise<AudioBibleDetail>
  getDownloadableFilesets(): Promise<Set<string>>
  getChapterBundle(
    bible: AudioBibleDetail,
    bookId: string,
    chapter: number
  ): Promise<AudioChapterBundle>
  getCopyright(bible: AudioBibleSummary): Promise<AudioCopyrightInfo>
  invalidateCatalogCache?(scope?: "languages" | "bibles" | "chapter" | "all"): void
  clearMemoryCaches(): void
}
