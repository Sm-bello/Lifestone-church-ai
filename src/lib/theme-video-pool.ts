import { convertFileSrc, invoke } from "@tauri-apps/api/core"
import { readFile } from "@tauri-apps/plugin-fs"

interface PooledThemeVideo {
  key: string
  playableUrl: string | null
  isOwnedBlob: boolean
  video: HTMLVideoElement | null
  ready: boolean
  failed: boolean
  errorMessage: string | null
  refCount: number
  listeners: Set<() => void>
  cleanupTimer: ReturnType<typeof setTimeout> | null
}

const pool = new Map<string, PooledThemeVideo>()

const VIDEO_MIME_MAP: Record<string, string> = {
  mp4: "video/mp4",
  m4v: "video/mp4",
  webm: "video/webm",
  ogv: "video/ogg",
  mov: "video/quicktime",
  mkv: "video/x-matroska",
  avi: "video/x-msvideo",
}

export function extractThemeVideoFileName(urlOrPath: string): string {
  if (!urlOrPath) return ""
  if (urlOrPath.startsWith("blob:") || urlOrPath.startsWith("data:")) {
    return "Custom Motion Video"
  }
  const normalized = urlOrPath.replace(/\\/g, "/")
  const base = normalized.split("/").pop() || normalized
  return base.replace(/-\d{11,15}(\.[a-z0-9]+)$/i, "$1")
}

/**
 * Ensures `<video>` elements stay mounted inside an in-viewport 4x4px near-transparent DOM host.
 * Chromium/WebView2 suspends hardware H.264 frame decoding on detached or off-viewport `<video>` elements!
 */
function getOrCreateDomVideoHost(): HTMLElement | null {
  if (typeof document === "undefined" || !document.body) return null
  const HOST_ID = "__lifestone_theme_video_pool__"
  let host = document.getElementById(HOST_ID)
  if (!host) {
    host = document.createElement("div")
    host.id = HOST_ID
    host.setAttribute("aria-hidden", "true")
    host.style.cssText =
      "position:fixed;left:2px;bottom:2px;width:4px;height:4px;opacity:0.01;pointer-events:none;overflow:hidden;z-index:0;"
    document.body.appendChild(host)
  }
  return host
}

async function resolvePlayableVideoSrc(
  urlOrPath: string
): Promise<{ src: string; isOwnedBlob: boolean }> {
  if (/^(https?|blob|data):/i.test(urlOrPath)) {
    return { src: urlOrPath, isOwnedBlob: false }
  }

  const ext = urlOrPath.split(".").pop()?.toLowerCase() || "mp4"
  const mime = VIDEO_MIME_MAP[ext] || "video/mp4"

  // Primary path: direct Rust binary IPC (`tauri::ipc::Response` -> ArrayBuffer),
  // immune to `@tauri-apps/plugin-fs` scope restrictions on `%APPDATA%/theme_media`.
  try {
    const raw = await invoke<ArrayBuffer | Uint8Array>(
      "read_theme_background_video",
      { path: urlOrPath }
    )
    const bytes =
      raw instanceof ArrayBuffer
        ? new Uint8Array(raw)
        : raw instanceof Uint8Array
          ? raw
          : Array.isArray(raw)
            ? new Uint8Array(raw)
            : null
    if (bytes && bytes.byteLength > 0) {
      const blobUrl = URL.createObjectURL(new Blob([bytes], { type: mime }))
      return { src: blobUrl, isOwnedBlob: true }
    }
  } catch (ipcErr) {
    console.warn(
      "[theme-video-pool] Rust binary IPC read fallback to plugin-fs:",
      ipcErr
    )
  }

  // Secondary path: @tauri-apps/plugin-fs readFile
  try {
    const bytes = await readFile(urlOrPath)
    const blobUrl = URL.createObjectURL(new Blob([bytes], { type: mime }))
    return { src: blobUrl, isOwnedBlob: true }
  } catch (fsErr) {
    console.warn(
      "[theme-video-pool] plugin-fs readFile fallback to convertFileSrc:",
      fsErr
    )
  }

  // Tertiary path: Tauri asset:// protocol
  return { src: convertFileSrc(urlOrPath), isOwnedBlob: false }
}

function notifyEntryListeners(entry: PooledThemeVideo) {
  for (const fn of entry.listeners) {
    try {
      fn()
    } catch {
      // ignore individual listener errors
    }
  }
}

function startLoadingEntry(
  entry: PooledThemeVideo,
  initialLoop: boolean,
  initialMuted: boolean
) {
  if (typeof document === "undefined") return

  void (async () => {
    try {
      const { src, isOwnedBlob } = await resolvePlayableVideoSrc(entry.key)
      if (!pool.has(entry.key)) {
        if (isOwnedBlob) URL.revokeObjectURL(src)
        return
      }
      entry.playableUrl = src
      entry.isOwnedBlob = isOwnedBlob

      const video = document.createElement("video")
      video.playsInline = true
      video.autoplay = true
      video.preload = "auto"
      video.muted = initialMuted
      video.defaultMuted = initialMuted
      video.loop = initialLoop
      video.style.cssText = "width:4px;height:4px;object-fit:contain;display:block;"

      const host = getOrCreateDomVideoHost()
      if (host) {
        host.appendChild(video)
      }

      const markReady = () => {
        if (video.videoWidth > 0 && video.videoHeight > 0) {
          const wasReady = entry.ready
          entry.ready = true
          entry.failed = false
          entry.errorMessage = null
          if (!wasReady) {
            notifyEntryListeners(entry)
          }
        }
        if (video.paused) {
          video.play().catch(() => {})
        }
      }

      video.addEventListener("loadedmetadata", () => {
        video.play().catch(() => {})
      })
      video.addEventListener("loadeddata", markReady)
      video.addEventListener("canplay", markReady)
      video.addEventListener("playing", markReady)
      video.addEventListener("timeupdate", () => {
        if (!entry.ready && video.videoWidth > 0) {
          markReady()
        }
      })
      video.addEventListener("seeked", () => notifyEntryListeners(entry))
      video.addEventListener("ended", () => {
        if (video.loop) {
          video.currentTime = 0
          video.play().catch(() => {})
        }
      })
      video.addEventListener("error", () => {
        entry.failed = true
        entry.errorMessage =
          "This video codec could not be decoded by this system's WebView. Please use a standard H.264 MP4 file (recommended for both Windows & macOS)."
        notifyEntryListeners(entry)
        console.warn(
          "[theme-video-pool] Failed decoding video:",
          entry.key.slice(0, 120)
        )
      })

      video.src = src
      entry.video = video
      video.load()
      video.play().catch(() => {})
    } catch (err) {
      entry.failed = true
      entry.errorMessage =
        err instanceof Error ? err.message : "Could not load video file."
      notifyEntryListeners(entry)
      console.warn(
        "[theme-video-pool] Failed reading video source:",
        entry.key.slice(0, 120),
        err
      )
    }
  })()
}

export interface AcquireThemeVideoOptions {
  loop?: boolean
  muted?: boolean
  controlAudio?: boolean
  onReady?: () => void
}

export interface ThemeVideoHandle {
  getElement: () => HTMLVideoElement | null
  getPlayableUrl: () => string | null
  getError: () => string | null
  isReady: () => boolean
  syncPlayback: (opts: {
    loop: boolean
    muted: boolean
    controlAudio?: boolean
  }) => void
  release: () => void
}

export function acquireThemeVideo(
  urlOrPath: string,
  options: AcquireThemeVideoOptions = {}
): ThemeVideoHandle {
  const key = urlOrPath.trim()
  if (!key || typeof document === "undefined") {
    return {
      getElement: () => null,
      getPlayableUrl: () => null,
      getError: () => null,
      isReady: () => false,
      syncPlayback: () => {},
      release: () => {},
    }
  }

  let entry = pool.get(key)
  const loop = options.loop ?? true
  const muted = options.controlAudio ? (options.muted ?? true) : true

  if (!entry) {
    entry = {
      key,
      playableUrl: null,
      isOwnedBlob: false,
      video: null,
      ready: false,
      failed: false,
      errorMessage: null,
      refCount: 0,
      listeners: new Set(),
      cleanupTimer: null,
    }
    pool.set(key, entry)
    startLoadingEntry(entry, loop, muted)
  }

  if (entry.cleanupTimer) {
    clearTimeout(entry.cleanupTimer)
    entry.cleanupTimer = null
  }

  entry.refCount += 1
  if (options.onReady) {
    entry.listeners.add(options.onReady)
  }

  if (entry.video) {
    entry.video.loop = loop
    if (options.controlAudio) {
      entry.video.muted = options.muted ?? true
    }
    if (entry.video.paused) {
      entry.video.play().catch(() => {})
    }
  }

  if ((entry.ready || entry.failed) && options.onReady) {
    queueMicrotask(() => options.onReady?.())
  }

  let released = false
  const activeEntry = entry

  return {
    getElement: () =>
      activeEntry.ready &&
      activeEntry.video &&
      activeEntry.video.videoWidth > 0
        ? activeEntry.video
        : null,
    getPlayableUrl: () => activeEntry.playableUrl,
    getError: () => activeEntry.errorMessage,
    isReady: () => activeEntry.ready,
    syncPlayback: (next) => {
      if (!activeEntry.video) return
      activeEntry.video.loop = next.loop
      if (next.controlAudio) {
        activeEntry.video.muted = next.muted
      }
      if (activeEntry.video.paused) {
        activeEntry.video.play().catch(() => {})
      }
    },
    release: () => {
      if (released) return
      released = true
      if (options.onReady) {
        activeEntry.listeners.delete(options.onReady)
      }
      activeEntry.refCount = Math.max(0, activeEntry.refCount - 1)
      if (activeEntry.refCount === 0) {
        activeEntry.cleanupTimer = setTimeout(() => {
          if (activeEntry.refCount > 0) return
          pool.delete(key)
          if (activeEntry.video) {
            activeEntry.video.pause()
            activeEntry.video.removeAttribute("src")
            activeEntry.video.load()
            activeEntry.video.remove()
            activeEntry.video = null
          }
          if (activeEntry.isOwnedBlob && activeEntry.playableUrl) {
            URL.revokeObjectURL(activeEntry.playableUrl)
            activeEntry.playableUrl = null
          }
        }, 8000)
      }
    },
  }
}
