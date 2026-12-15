import type { AudioChapterBundle } from "@/types/audio-mode"

const PERMITTED_CACHE_NAME = "lifestone-audio-permitted-v1"
const PERMITTED_INDEX_KEY = "lifestone_audio_permitted_chapters_v1"

const activeBlobUrls = new Map<string, string>()

export function makeAudioChapterKey(bibleId: string, bookId: string, chapter: number): string {
  return `${bibleId.trim().toUpperCase()}:${bookId.trim().toUpperCase()}:${chapter}`
}

function bundleRequestKey(chapterKey: string): string {
  return `https://lifestone.local/audio-permitted/bundle/${encodeURIComponent(chapterKey)}.json`
}

function audioRequestKey(chapterKey: string): string {
  return `https://lifestone.local/audio-permitted/media/${encodeURIComponent(chapterKey)}.mp3`
}

export function loadSavedOfflineChapterKeys(): Record<string, true> {
  try {
    if (typeof localStorage === "undefined") return {}
    const raw = localStorage.getItem(PERMITTED_INDEX_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return {}
    const map: Record<string, true> = {}
    for (const k of parsed) {
      if (typeof k === "string" && k.includes(":")) {
        map[k] = true
      }
    }
    return map
  } catch {
    return {}
  }
}

function persistSavedOfflineChapterKeys(map: Record<string, true>): void {
  try {
    if (typeof localStorage === "undefined") return
    localStorage.setItem(PERMITTED_INDEX_KEY, JSON.stringify(Object.keys(map)))
  } catch {
    // Ignore storage quota / SSR errors
  }
}

function hasCacheStorage(): boolean {
  return typeof globalThis !== "undefined" && typeof globalThis.caches !== "undefined"
}

/**
 * Strictly persists a chapter (metadata + MP3 audio) ONLY when its filesets
 * are explicitly authorized in Bible Brain's `/download/list` (`canPersistOffline === true`).
 * Stream-only filesets are never written to disk.
 */
export async function savePermittedAudioChapter(
  bundle: AudioChapterBundle
): Promise<Record<string, true>> {
  if (!bundle.canPersistOffline) {
    throw new Error(
      "This Bible fileset is stream-only and not authorized in /download/list for offline saving."
    )
  }
  if (!hasCacheStorage()) {
    throw new Error("Offline cache storage is unavailable in this environment.")
  }

  const key = makeAudioChapterKey(bundle.bibleId, bundle.bookId, bundle.chapter)
  const cache = await caches.open(PERMITTED_CACHE_NAME)

  if (bundle.audioUrl && !bundle.audioUrl.startsWith("blob:")) {
    const audioRes = await fetch(bundle.audioUrl)
    if (!audioRes.ok) {
      throw new Error(`Failed downloading chapter audio (HTTP ${audioRes.status}).`)
    }
    await cache.put(audioRequestKey(key), audioRes.clone())
  }

  const metadataCopy: AudioChapterBundle = {
    ...bundle,
    audioUrl: bundle.audioUrl ? audioRequestKey(key) : null,
    canPersistOffline: true,
  }
  await cache.put(
    bundleRequestKey(key),
    new Response(JSON.stringify(metadataCopy), {
      headers: { "Content-Type": "application/json" },
    })
  )

  const next = { ...loadSavedOfflineChapterKeys(), [key]: true as const }
  persistSavedOfflineChapterKeys(next)
  return next
}

export async function readPermittedAudioChapter(
  bibleId: string,
  bookId: string,
  chapter: number
): Promise<AudioChapterBundle | null> {
  if (!hasCacheStorage()) return null
  try {
    const key = makeAudioChapterKey(bibleId, bookId, chapter)
    const cache = await caches.open(PERMITTED_CACHE_NAME)
    const metaRes = await cache.match(bundleRequestKey(key))
    if (!metaRes) return null
    const parsed = (await metaRes.json()) as AudioChapterBundle
    if (!parsed || !parsed.canPersistOffline) return null

    if (parsed.audioUrl) {
      const existingBlob = activeBlobUrls.get(key)
      if (existingBlob) {
        return { ...parsed, audioUrl: existingBlob }
      }
      const audioRes = await cache.match(audioRequestKey(key))
      if (!audioRes) return null
      const blob = await audioRes.blob()
      const objectUrl = URL.createObjectURL(blob)
      activeBlobUrls.set(key, objectUrl)
      return { ...parsed, audioUrl: objectUrl }
    }
    return parsed
  } catch {
    return null
  }
}

export async function removePermittedAudioChapter(
  bibleId: string,
  bookId: string,
  chapter: number
): Promise<Record<string, true>> {
  const key = makeAudioChapterKey(bibleId, bookId, chapter)
  const prevBlob = activeBlobUrls.get(key)
  if (prevBlob) {
    URL.revokeObjectURL(prevBlob)
    activeBlobUrls.delete(key)
  }
  if (hasCacheStorage()) {
    try {
      const cache = await caches.open(PERMITTED_CACHE_NAME)
      await cache.delete(bundleRequestKey(key))
      await cache.delete(audioRequestKey(key))
    } catch {
      // Ignore cleanup errors
    }
  }
  const next = { ...loadSavedOfflineChapterKeys() }
  delete next[key]
  persistSavedOfflineChapterKeys(next)
  return next
}

export function revokeCachedOfflineBlobUrls(): void {
  for (const url of activeBlobUrls.values()) {
    try {
      URL.revokeObjectURL(url)
    } catch {
      // ignore
    }
  }
  activeBlobUrls.clear()
}
