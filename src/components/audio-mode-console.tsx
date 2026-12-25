import { useEffect, useMemo, useRef } from "react"
import {
  HeadphonesIcon,
  PlayIcon,
  PauseIcon,
  SkipBackIcon,
  SkipForwardIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  Volume2Icon,
  WifiOffIcon,
  RefreshCwIcon,
  KeyIcon,
  MicIcon,
  ClockIcon,
  DownloadIcon,
  BookOpenIcon,
  AlertTriangleIcon,
  TvIcon,
  Loader2Icon,
  PowerOffIcon,
  WifiIcon,
  MonitorSpeakerIcon,
  CheckCircle2Icon,
  RadioIcon,
} from "lucide-react"
import { toast } from "sonner"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Slider } from "@/components/ui/slider"
import { Switch } from "@/components/ui/switch"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { useAudioModeStore } from "@/stores/audio-mode-store"
import { useBroadcastStore } from "@/stores/broadcast-store"
import { useSettingsStore } from "@/stores/settings-store"
import { useAudioOutputs } from "@/hooks/use-audio-outputs"
import { openSettings } from "@/lib/settings-dialog"
import { formatBytesCompact } from "@/data/world-regions"
import { resolveScriptTypography } from "@/lib/scripture-typography"
import { BIBLE_BRAIN_SOURCE_CREDIT, getAudioCoverageLabel } from "@/lib/bible-brain-provider"
import { makeAudioChapterKey } from "@/lib/audio-mode-offline"
import { cn } from "@/lib/utils"

function formatSeconds(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "0:00"
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${m}:${s < 10 ? "0" : ""}${s}`
}

/**
 * Persistent HTMLAudioElement driver + header toggle so streaming audio continues
 * smoothly even when the full picker/console modal is closed.
 */
export function AudioModeHeaderControl() {
  const enabled = useAudioModeStore((s) => s.enabled)
  const selectedBible = useAudioModeStore((s) => s.selectedBible)
  const chapterBundle = useAudioModeStore((s) => s.chapterBundle)
  const activeSegmentIndex = useAudioModeStore((s) => s.activeSegmentIndex)
  const activeAudioSrc =
    chapterBundle?.audioSegments?.[activeSegmentIndex]?.url ?? chapterBundle?.audioUrl ?? null
  const isPlaying = useAudioModeStore((s) => s.isPlaying)
  const volume = useAudioModeStore((s) => s.volume)
  const playbackRate = useAudioModeStore((s) => s.playbackRate)
  const seekRequestSec = useAudioModeStore((s) => s.seekRequestSec)
  const isOfflineDrop = useAudioModeStore((s) => s.isOfflineDrop)
  const audioOutputDeviceId = useSettingsStore((s) => s.audioOutputDeviceId)

  const audioRef = useRef<HTMLAudioElement | null>(null)
  const lastAudioSrcRef = useRef<string | null>(null)

  // Route audio playback through user's selected speakers / HDMI output cable via Web Audio setSinkId
  useEffect(() => {
    const el = audioRef.current as (HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> }) | null
    if (!el || typeof el.setSinkId !== "function") return
    const targetSink = audioOutputDeviceId || "default"
    el.setSinkId(targetSink).catch((err) => {
      console.warn("[audio-mode] setSinkId failed for sink:", targetSink, err)
      if (targetSink !== "default") {
        useSettingsStore.getState().setAudioOutputDeviceId(null)
        toast.warning("HDMI / selected audio device unavailable", {
          description: "Audio output returned to System Default.",
        })
      }
    })
  }, [audioOutputDeviceId, activeAudioSrc])

  // Sync volume & playback rate
  useEffect(() => {
    const el = audioRef.current
    if (!el) return
    el.volume = volume
    el.playbackRate = playbackRate
  }, [volume, playbackRate, activeAudioSrc])

  // Apply explicit timestamp seek requests
  useEffect(() => {
    const el = audioRef.current
    if (!el || seekRequestSec === null) return
    try {
      el.currentTime = seekRequestSec
    } catch {
      // Element still buffering metadata
    }
    useAudioModeStore.getState().clearSeekRequest()
  }, [seekRequestSec])

  // Drive Play / Pause strictly from user actions (never auto-starts without user play).
  // Reload the persistent <audio> element when chapter URL changes and ignore AbortError
  // caused by fast chapter switching so transitions never falsely trigger Offline mode.
  useEffect(() => {
    const el = audioRef.current
    if (!el) return
    const nextUrl = activeAudioSrc
    if (!enabled || !nextUrl) {
      el.pause()
      lastAudioSrcRef.current = null
      return
    }
    const srcChanged = lastAudioSrcRef.current !== nextUrl
    if (srcChanged) {
      lastAudioSrcRef.current = nextUrl
      el.load()
    }
    if (isPlaying) {
      el.playbackRate = useAudioModeStore.getState().playbackRate
      el.volume = useAudioModeStore.getState().volume
      el.play().catch((err: unknown) => {
        if (err instanceof Error && err.name === "AbortError") return
        if (lastAudioSrcRef.current !== nextUrl) return
        if (err instanceof Error && err.name === "NotSupportedError" && navigator.onLine !== false) {
          useAudioModeStore
            .getState()
            .handlePlaybackUnsupported(
              "This Bible chapter's audio stream format cannot play here — try another Bible version (e.g., ESV, KJV, or NLT)."
            )
          return
        }
        useAudioModeStore.getState().handleNetworkDrop()
      })
    } else {
      el.pause()
    }
  }, [enabled, isPlaying, activeAudioSrc])

  // Automatic online recovery listener when network returns mid-service
  useEffect(() => {
    if (!enabled) return
    const onOnline = () => {
      if (useAudioModeStore.getState().isOfflineDrop) {
        void useAudioModeStore.getState().retryAfterReconnect()
      }
    }
    const onOffline = () => {
      useAudioModeStore.getState().handleNetworkDrop()
    }
    window.addEventListener("online", onOnline)
    window.addEventListener("offline", onOffline)
    return () => {
      window.removeEventListener("online", onOnline)
      window.removeEventListener("offline", onOffline)
    }
  }, [enabled])

  const summaryLabel = selectedBible
    ? `${selectedBible.abbreviation}${
        chapterBundle ? ` · ${chapterBundle.bookId} ${chapterBundle.chapter}` : ""
      }`
    : "Choose Audio Bible"

  return (
    <div data-tour="audio-mode-toggle" className="flex items-center gap-1">
      {enabled && activeAudioSrc && (
        <audio
          ref={audioRef}
          src={activeAudioSrc}
          preload="metadata"
          onTimeUpdate={(e) => {
            const el = e.currentTarget
            useAudioModeStore.getState().onAudioTimeUpdate(el.currentTime, el.duration)
          }}
          onLoadedMetadata={(e) => {
            const el = e.currentTarget
            el.volume = useAudioModeStore.getState().volume
            el.playbackRate = useAudioModeStore.getState().playbackRate
            useAudioModeStore.getState().onAudioTimeUpdate(el.currentTime, el.duration)
          }}
          onCanPlay={(e) => {
            const el = e.currentTarget
            const st = useAudioModeStore.getState()
            if (st.enabled && st.isPlaying && el.paused) {
              el.volume = st.volume
              el.playbackRate = st.playbackRate
              el.play().catch((err: unknown) => {
                if (err instanceof Error && err.name === "AbortError") return
                useAudioModeStore.getState().handleNetworkDrop()
              })
            }
          }}
          onEnded={() => {
            void useAudioModeStore.getState().onChapterEnded()
          }}
          onError={(e) => {
            const mediaErr = e.currentTarget.error
            if (mediaErr && mediaErr.code === 1 /* MEDIA_ERR_ABORTED */) return
            if (!useAudioModeStore.getState().chapterBundle?.audioUrl) return
            if (
              mediaErr &&
              mediaErr.code === 4 /* MEDIA_ERR_SRC_NOT_SUPPORTED */ &&
              typeof navigator !== "undefined" &&
              navigator.onLine !== false
            ) {
              useAudioModeStore
                .getState()
                .handlePlaybackUnsupported(
                  "This chapter's audio stream format cannot play on this device — try another Bible version or book."
                )
              return
            }
            useAudioModeStore.getState().handleNetworkDrop()
          }}
        />
      )}

      <Button
        variant={enabled ? "secondary" : "ghost"}
        size="xs"
        aria-pressed={enabled}
        onClick={() => void useAudioModeStore.getState().toggleAudioMode()}
        title={
          enabled
            ? "Audio Mode active (online streaming) — click to turn off Audio Mode"
            : "Open Audio Mode — online synchronized Scripture audio & verse auto-advance"
        }
        className={cn(
          "h-6 gap-1 px-2 text-[0.65rem] font-medium transition-colors motion-reduce:transition-none",
          enabled
            ? "border border-sky-500/45 bg-sky-500/15 text-sky-300 hover:bg-sky-500/25"
            : "border border-transparent text-muted-foreground hover:border-border/70 hover:text-foreground"
        )}
      >
        <HeadphonesIcon className="size-3" />
        <span>{enabled ? "Audio ON" : "Audio"}</span>
      </Button>

      {enabled && (
        <>
          <Button
            variant="outline"
            size="xs"
            onClick={() => useAudioModeStore.getState().setConsoleOpen(true)}
            title="Open Audio Mode player, language picker & chapter controls"
            className="h-6 border-sky-500/35 bg-sky-500/5 px-1.5 font-mono text-[0.625rem] text-sky-300 hover:bg-sky-500/15"
          >
            {summaryLabel}
          </Button>

          {chapterBundle?.audioUrl && (
            <Button
              variant="ghost"
              size="icon-xs"
              className="h-6 w-6 text-sky-300 hover:bg-sky-500/15"
              title={isPlaying ? "Pause chapter audio" : "Play chapter audio"}
              onClick={() => {
                if (isPlaying) {
                  useAudioModeStore.getState().pause()
                } else {
                  useAudioModeStore.getState().requestPlay()
                  if (!useAudioModeStore.getState().hasAcknowledgedDataWarning) {
                    useAudioModeStore.getState().setConsoleOpen(true)
                  }
                }
              }}
            >
              {isPlaying ? <PauseIcon className="size-3" /> : <PlayIcon className="size-3" />}
            </Button>
          )}

          {isOfflineDrop && (
            <Badge
              variant="outline"
              onClick={() => void useAudioModeStore.getState().retryAfterReconnect()}
              title="Connection dropped — current verse kept on screen. Click to retry now."
              className="h-5 cursor-pointer gap-1 border-amber-500/45 bg-amber-500/10 px-1.5 text-[0.58rem] text-amber-300"
            >
              <WifiOffIcon className="size-2.5" />
              Offline · Retry
            </Badge>
          )}
        </>
      )}
    </div>
  )
}

export function AudioModeConsole() {
  const enabled = useAudioModeStore((s) => s.enabled)
  const isOpen = useAudioModeStore((s) => s.isConsoleOpen)
  const allowBundledAudioKey = useSettingsStore((s) => s.allowBundledAudioKey)
  const bibleBrainApiKey = useSettingsStore((s) => s.bibleBrainApiKey)
  // Subscribe to settings-store key flags so isConfigured reacts immediately after hydration or clicking Allow Key
  const isConfigured = useMemo(
    () => useAudioModeStore.getState().isProviderConfigured(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allowBundledAudioKey, bibleBrainApiKey, enabled, isOpen]
  )
  const languages = useAudioModeStore((s) => s.languages)
  const isLoadingLanguages = useAudioModeStore((s) => s.isLoadingLanguages)
  const languageSearch = useAudioModeStore((s) => s.languageSearch)
  const selectedLanguageCode = useAudioModeStore((s) => s.selectedLanguageCode)
  const bibles = useAudioModeStore((s) => s.bibles)
  const isLoadingBibles = useAudioModeStore((s) => s.isLoadingBibles)
  const selectedBible = useAudioModeStore((s) => s.selectedBible)
  const copyright = useAudioModeStore((s) => s.copyright)
  const selectedBookId = useAudioModeStore((s) => s.selectedBookId)
  const selectedChapter = useAudioModeStore((s) => s.selectedChapter)
  const isLoadingChapter = useAudioModeStore((s) => s.isLoadingChapter)
  const chapterBundle = useAudioModeStore((s) => s.chapterBundle)
  const activeVerseIndex = useAudioModeStore((s) => s.activeVerseIndex)
  const isPlaying = useAudioModeStore((s) => s.isPlaying)
  const currentTimeSec = useAudioModeStore((s) => s.currentTimeSec)
  const durationSec = useAudioModeStore((s) => s.durationSec)
  const playbackRate = useAudioModeStore((s) => s.playbackRate)
  const volume = useAudioModeStore((s) => s.volume)
  const pendingPlayConfirmation = useAudioModeStore((s) => s.pendingPlayConfirmation)
  const overrideLiveScreen = useAudioModeStore((s) => s.overrideLiveScreen)
  const isSavingOffline = useAudioModeStore((s) => s.isSavingOffline)
  const savedOfflineKeys = useAudioModeStore((s) => s.savedOfflineKeys)
  const isOfflineDrop = useAudioModeStore((s) => s.isOfflineDrop)
  const errorMessage = useAudioModeStore((s) => s.errorMessage)
  const isBroadcastLive = useBroadcastStore((s) => s.isLive)
  const audioOutputDeviceId = useSettingsStore((s) => s.audioOutputDeviceId)
  const audioOutputs = useAudioOutputs()

  const isCurrentChapterSavedOffline = Boolean(
    chapterBundle &&
      savedOfflineKeys[
        makeAudioChapterKey(chapterBundle.bibleId, chapterBundle.bookId, chapterBundle.chapter)
      ]
  )

  // Keep the active verse centered as the narrator advances automatically
  useEffect(() => {
    if (!isOpen || !chapterBundle || chapterBundle.verses.length === 0) return
    document
      .getElementById(`audio-console-verse-${activeVerseIndex}`)
      ?.scrollIntoView({ behavior: "smooth", block: "center" })
  }, [isOpen, activeVerseIndex, chapterBundle?.bookId, chapterBundle?.chapter, chapterBundle?.verses.length])

  const filteredLanguages = useMemo(() => {
    const q = languageSearch.trim().toLowerCase()
    if (!q) return languages
    return languages.filter(
      (l) =>
        l.code.toLowerCase().includes(q) ||
        l.name.toLowerCase().includes(q) ||
        l.autonym.toLowerCase().includes(q)
    )
  }, [languages, languageSearch])

  const selectedBookMeta = useMemo(
    () => selectedBible?.books.find((b) => b.bookId === selectedBookId) ?? null,
    [selectedBible, selectedBookId]
  )

  const activeTypography = useMemo(
    () =>
      resolveScriptTypography({
        script: selectedBible?.script,
        direction: selectedBible?.direction,
        sampleText: chapterBundle?.verses[0]?.text ?? selectedBible?.vname,
        preferCharisForLatin: true,
      }),
    [selectedBible, chapterBundle]
  )

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => useAudioModeStore.getState().setConsoleOpen(open)}
    >
      <DialogContent className="w-[92vw] max-h-[85vh] overflow-y-auto custom-scroll sm:max-w-5xl p-5 sm:p-6">
        <DialogHeader>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex size-9 items-center justify-center rounded-lg bg-sky-500/15 text-sky-400">
                <HeadphonesIcon className="size-4.5" />
              </div>
              <div>
                <DialogTitle className="text-base font-semibold">
                  Audio Mode — Autonomous Streaming Scripture &amp; Voice Sync
                </DialogTitle>
                <DialogDescription className="text-xs text-muted-foreground">
                  Online-only synchronized chapter audio and verse auto-advance for congregations who hear and see Scripture together.
                </DialogDescription>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Badge
                variant="outline"
                className="gap-1 border-sky-500/40 bg-sky-500/10 text-[0.65rem] text-sky-300"
              >
                <WifiIcon className="size-3" />
                Requires Internet
              </Badge>
              {enabled && (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 gap-1.5 text-xs"
                  onClick={() => void useAudioModeStore.getState().toggleAudioMode(false)}
                >
                  <PowerOffIcon className="size-3" />
                  Turn Off Audio Mode
                </Button>
              )}
            </div>
          </div>
        </DialogHeader>

        {/* Clear No-Key / Allow Key Consent State */}
        {!isConfigured ? (
          <div className="space-y-3 rounded-xl border border-amber-500/35 bg-amber-500/10 p-4 text-xs">
            <div className="flex items-start gap-3">
              <KeyIcon className="mt-0.5 size-5 shrink-0 text-amber-400" />
              <div className="space-y-1.5">
                <p className="text-sm font-semibold text-foreground">
                  Configure Audio Bible API Key to Enable Streaming
                </p>
                <p className="leading-relaxed text-muted-foreground">
                  Lifestone includes a built-in Faith Comes By Hearing / Bible Brain key ready for one-click approval under{" "}
                  <strong>Settings → API Keys → Allow Key</strong> (hidden for security).
                </p>
                <div className="flex items-center gap-2 rounded-lg border border-sky-500/35 bg-sky-500/10 px-3 py-2 text-[0.7rem] text-sky-200">
                  <WifiIcon className="size-4 shrink-0 text-sky-400" />
                  <span>
                    <strong>Internet Reminder:</strong> Audio Mode requires an active internet connection. Normal Lifestone and downloaded World Mode packs stay 100% offline.
                  </span>
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button
                size="sm"
                variant="ghost"
                className="h-7 text-xs"
                onClick={() => void useAudioModeStore.getState().toggleAudioMode(false)}
              >
                Return to Normal Mode
              </Button>
              <Button
                size="sm"
                className="h-7 gap-1.5 bg-sky-600 text-xs font-semibold text-white hover:bg-sky-500"
                onClick={() => {
                  useAudioModeStore.getState().setReturnToAudioAfterKeyAllow(true)
                  useAudioModeStore.getState().setConsoleOpen(false)
                  openSettings("api-keys")
                }}
              >
                <KeyIcon className="size-3.5" />
                Configure API Key
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-3.5">
            {/* English Speech Recognition + Non-blocking Offline Banner */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 bg-muted/25 px-3 py-2 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <MicIcon className="size-3.5 shrink-0 text-amber-400" />
                <span>
                  <strong className="text-foreground/90">English speech recognition:</strong> Live microphone detection stays English; Audio Mode drives synchronized chapter listening &amp; projection.
                </span>
              </span>
              {chapterBundle && (
                <span className="font-mono text-[0.65rem] text-sky-300">
                  Est. {formatBytesCompact(chapterBundle.estimatedBytes || 2_400_000)} / chapter
                </span>
              )}
            </div>

            {isOfflineDrop && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                <div className="flex items-center gap-2">
                  <WifiOffIcon className="size-4 shrink-0 text-amber-400" />
                  <span>
                    Network dropped — keeping the current verse on screen and stopping audio quietly. Will reconnect automatically when internet returns.
                  </span>
                </div>
                <Button
                  size="xs"
                  variant="outline"
                  className="h-6 gap-1 text-[0.68rem]"
                  onClick={() => void useAudioModeStore.getState().retryAfterReconnect()}
                >
                  <RefreshCwIcon className="size-3" />
                  Retry
                </Button>
              </div>
            )}

            {errorMessage && !isOfflineDrop && (
              <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                {errorMessage}
              </div>
            )}

            {/* One-Time Data Cost Warning Gate (Requirement 8 — never auto-start audio) */}
            {pendingPlayConfirmation && chapterBundle && (
              <div className="space-y-2 rounded-xl border border-amber-500/45 bg-amber-500/10 p-3 text-xs">
                <div className="flex items-start gap-2.5">
                  <AlertTriangleIcon className="mt-0.5 size-4 shrink-0 text-amber-400" />
                  <div className="space-y-1">
                    <p className="font-semibold text-foreground">
                      Online Streaming Data Estimate (~{formatBytesCompact(chapterBundle.estimatedBytes || 2_400_000)} per chapter)
                    </p>
                    <p className="text-muted-foreground">
                      Audio Mode streams chapter MP3 audio online from Faith Comes By Hearing / Bible Brain (approx.{" "}
                      <strong>{formatBytesCompact(chapterBundle.estimatedBytes || 2_400_000)}</strong> for {chapterBundle.bookName} {chapterBundle.chapter}). You can pause or turn off Audio Mode with one click at any time.
                    </p>
                  </div>
                </div>
                <div className="flex justify-end gap-2">
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 text-xs"
                    onClick={() => useAudioModeStore.getState().cancelPlayConfirmation()}
                  >
                    Cancel
                  </Button>
                  <Button
                    size="sm"
                    className="h-7 gap-1.5 bg-sky-600 text-xs text-white hover:bg-sky-500"
                    onClick={() => {
                      void useAudioModeStore
                        .getState()
                        .confirmDataWarningAndPlay()
                        .then(() => {
                          const st = useAudioModeStore.getState()
                          if (st.isLiveTakeover && st.isPlaying) {
                            st.setConsoleOpen(false)
                            toast.success("Audio Bible Autopilot is Live", {
                              description:
                                "Preview, Live Display, Projector/NDI, and the main Bible panel now follow verses & chapters automatically.",
                            })
                          }
                        })
                    }}
                  >
                    <PlayIcon className="size-3" />
                    Start Streaming Audio
                  </Button>
                </div>
              </div>
            )}

            {/* Step 1: API-Driven Language Picker + Step 2: Same-Version Bible Picker */}
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div className="space-y-1.5 rounded-lg border border-border/70 bg-muted/15 p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-foreground">
                    1. Language ({filteredLanguages.length})
                  </span>
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    className="h-6 w-6"
                    disabled={isLoadingLanguages}
                    title="Refresh languages from Bible Brain API"
                    onClick={() => void useAudioModeStore.getState().loadLanguages(true, true)}
                  >
                    <RefreshCwIcon className={cn("size-3", isLoadingLanguages && "animate-spin")} />
                  </Button>
                </div>
                <Input
                  value={languageSearch}
                  onChange={(e) => useAudioModeStore.getState().setLanguageSearch(e.target.value)}
                  placeholder="Search language name or ISO code..."
                  className="h-7 text-xs"
                />
                <ScrollArea className="h-28 pr-1">
                  <div className="flex flex-wrap gap-1 pt-1">
                    {filteredLanguages.slice(0, 60).map((lang) => {
                      const active = selectedLanguageCode === lang.code
                      return (
                        <Button
                          key={lang.code}
                          size="xs"
                          variant={active ? "default" : "outline"}
                          className="h-6 gap-1 px-2 text-[0.68rem]"
                          onClick={() => void useAudioModeStore.getState().selectLanguage(lang.code)}
                        >
                          <span>{lang.autonym || lang.name}</span>
                          <span className="font-mono text-[0.58rem] opacity-70 uppercase">
                            {lang.code}
                          </span>
                        </Button>
                      )
                    })}
                    {!isLoadingLanguages && filteredLanguages.length === 0 && (
                      <p className="p-2 text-[0.68rem] text-muted-foreground">
                        No matching languages returned.
                      </p>
                    )}
                  </div>
                </ScrollArea>
              </div>

              <div className="space-y-1.5 rounded-lg border border-border/70 bg-muted/15 p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-foreground">
                    2. Bible Version ({bibles.length})
                  </span>
                  <div className="flex items-center gap-1">
                    {isLoadingBibles && <Loader2Icon className="size-3.5 animate-spin text-sky-400" />}
                    {selectedLanguageCode && (
                      <Button
                        size="icon-xs"
                        variant="ghost"
                        className="h-6 w-6"
                        disabled={isLoadingBibles}
                        title="Refresh Bible versions from Bible Brain API"
                        onClick={() =>
                          void useAudioModeStore
                            .getState()
                            .selectLanguage(selectedLanguageCode, true)
                        }
                      >
                        <RefreshCwIcon className={cn("size-3", isLoadingBibles && "animate-spin")} />
                      </Button>
                    )}
                  </div>
                </div>
                <ScrollArea className="h-[142px] pr-1">
                  <div className="space-y-1.5">
                    {bibles.map((b) => {
                      const active = selectedBible?.id === b.id
                      const cap = b.capabilities
                      return (
                        <button
                          key={b.id}
                          type="button"
                          onClick={() => void useAudioModeStore.getState().selectBible(b.id)}
                          className={cn(
                            "flex w-full flex-col gap-1 rounded-md border p-2 text-left transition-colors",
                            active
                              ? "border-sky-500/50 bg-sky-500/12"
                              : "border-border/60 bg-card/60 hover:bg-muted/40"
                          )}
                        >
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="truncate text-xs font-semibold text-foreground">
                              {b.vname || b.name}
                            </span>
                            <span className="shrink-0 font-mono text-[0.6rem] text-muted-foreground">
                              {b.abbreviation}
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {cap.hasTextAndAudio ? (
                              <Badge variant="secondary" className="h-4 bg-emerald-500/15 px-1.5 text-[0.58rem] text-emerald-300">
                                Text+Audio
                              </Badge>
                            ) : cap.hasAudio ? (
                              <Badge variant="outline" className="h-4 px-1.5 text-[0.58rem] text-sky-300">
                                Audio only
                              </Badge>
                            ) : (
                              <Badge variant="outline" className="h-4 px-1.5 text-[0.58rem]">
                                Text only
                              </Badge>
                            )}
                            {cap.hasTimestamps && (
                              <Badge variant="outline" className="h-4 gap-0.5 border-amber-500/40 px-1.5 text-[0.58rem] text-amber-300">
                                <ClockIcon className="size-2.5" />
                                Timed
                              </Badge>
                            )}
                            {cap.isDownloadable && (
                              <Badge variant="outline" className="h-4 gap-0.5 px-1.5 text-[0.58rem]">
                                <DownloadIcon className="size-2.5" />
                                Downloadable
                              </Badge>
                            )}
                            {(() => {
                              const cov = getAudioCoverageLabel(b)
                              return cov ? (
                                <Badge variant="outline" className="h-4 border-border/70 px-1.5 text-[0.58rem] text-muted-foreground">
                                  {cov}
                                </Badge>
                              ) : null
                            })()}
                          </div>
                        </button>
                      )
                    })}
                    {!isLoadingBibles && bibles.length === 0 && (
                      <p className="p-3 text-center text-[0.68rem] text-muted-foreground">
                        {selectedLanguageCode
                          ? "No Bibles returned for this language."
                          : "Select a language on the left to list its Bibles."}
                      </p>
                    )}
                  </div>
                </ScrollArea>
              </div>
            </div>

            {/* Step 3: Chapter Transport + Synchronized Verse Reader */}
            {selectedBible && (
              <div className="space-y-2.5 rounded-xl border border-border/80 bg-card/60 p-3">
                {/* Book & Chapter selectors + Go Live shortcut */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Select
                      value={selectedBookId ?? ""}
                      onValueChange={(bookId) => {
                        const b = selectedBible.books.find((x) => x.bookId === bookId)
                        void useAudioModeStore
                          .getState()
                          .loadChapter(bookId, b?.chapters[0] ?? 1, {
                            autoPlay: useAudioModeStore.getState().isPlaying,
                          })
                      }}
                    >
                      <SelectTrigger className="h-7 w-44 text-xs">
                        <SelectValue placeholder="Select Book" />
                      </SelectTrigger>
                      <SelectContent>
                        {selectedBible.books.map((b) => (
                          <SelectItem key={b.bookId} value={b.bookId}>
                            {b.name} ({b.bookId})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>

                    <Select
                      value={String(selectedChapter)}
                      onValueChange={(chap) => {
                        if (!selectedBookId) return
                        void useAudioModeStore
                          .getState()
                          .loadChapter(selectedBookId, Number.parseInt(chap, 10) || 1, {
                            autoPlay: useAudioModeStore.getState().isPlaying,
                          })
                      }}
                    >
                      <SelectTrigger className="h-7 w-24 text-xs">
                        <SelectValue placeholder="Ch." />
                      </SelectTrigger>
                      <SelectContent>
                        {(selectedBookMeta?.chapters ?? [1]).map((ch) => (
                          <SelectItem key={ch} value={String(ch)}>
                            Ch. {ch}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>

                    {chapterBundle && (
                      <span className="text-[0.65rem] text-muted-foreground">
                        {chapterBundle.audioUrl
                          ? `~${formatBytesCompact(chapterBundle.estimatedBytes)} · ${
                              chapterBundle.timestamps.length > 0
                                ? `${chapterBundle.timestamps.length} verse timings`
                                : "Manual verse selection (no timestamps)"
                            }`
                          : "Text only (no audio stream)"}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <label
                      className="flex cursor-pointer items-center gap-2 rounded-md border border-border/70 bg-muted/25 px-2.5 py-1 text-[0.68rem]"
                      title="When ON, pressing Play or changing chapters automatically puts Audio Bible verses on the Live Display, HDMI Projector & NDI screen and advances with the voice"
                    >
                      <TvIcon className={cn("size-3.5", overrideLiveScreen ? "text-emerald-400" : "text-muted-foreground")} />
                      <span className="font-medium text-foreground">
                        Override Live Screen
                      </span>
                      <Switch
                        checked={overrideLiveScreen}
                        onCheckedChange={(checked) =>
                          useAudioModeStore.getState().setOverrideLiveScreen(checked)
                        }
                        className="data-[state=checked]:bg-emerald-500"
                      />
                    </label>

                    {selectedBookId && (
                      <Button
                        size="icon-xs"
                        variant="ghost"
                        className="h-7 w-7"
                        disabled={isLoadingChapter}
                        title="Reload chapter audio, text & timestamps"
                        onClick={() =>
                          void useAudioModeStore
                            .getState()
                            .loadChapter(selectedBookId, selectedChapter, {
                              autoPlay: useAudioModeStore.getState().isPlaying,
                              bypassCache: true,
                            })
                        }
                      >
                        <RefreshCwIcon className={cn("size-3", isLoadingChapter && "animate-spin")} />
                      </Button>
                    )}

                    {chapterBundle && chapterBundle.canPersistOffline && (
                      <Button
                        size="xs"
                        variant="outline"
                        disabled={isSavingOffline}
                        className={cn(
                          "h-7 gap-1 text-[0.68rem]",
                          isCurrentChapterSavedOffline &&
                            "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                        )}
                        title={
                          isCurrentChapterSavedOffline
                            ? "Saved offline (authorized in /download/list) — click to remove"
                            : "Save this chapter for offline playback (authorized in /download/list)"
                        }
                        onClick={() => {
                          if (isCurrentChapterSavedOffline) {
                            void useAudioModeStore.getState().removeCurrentChapterOffline()
                          } else {
                            void useAudioModeStore
                              .getState()
                              .saveCurrentChapterOffline()
                              .then((ok) => {
                                if (ok) {
                                  toast.success("Chapter saved offline", {
                                    description: `${chapterBundle.bookName} ${chapterBundle.chapter} is ready for offline playback.`,
                                  })
                                }
                              })
                          }
                        }}
                      >
                        {isSavingOffline ? (
                          <Loader2Icon className="size-3 animate-spin" />
                        ) : isCurrentChapterSavedOffline ? (
                          <CheckCircle2Icon className="size-3" />
                        ) : (
                          <DownloadIcon className="size-3" />
                        )}
                        {isSavingOffline
                          ? "Saving…"
                          : isCurrentChapterSavedOffline
                            ? "Saved Offline"
                            : "Save Offline"}
                      </Button>
                    )}

                    <Button
                      size="xs"
                      variant={isBroadcastLive && isPlaying ? "default" : "outline"}
                      className={cn(
                        "h-7 gap-1.5 text-xs font-semibold",
                        isBroadcastLive && isPlaying
                          ? "bg-emerald-600 text-white hover:bg-emerald-500"
                          : "border-emerald-500/45 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20"
                      )}
                      disabled={!chapterBundle || isLoadingChapter}
                      onClick={() => {
                        const readyToView = useAudioModeStore
                          .getState()
                          .sendToLive({ startPlayback: true })
                        if (readyToView) {
                          useAudioModeStore.getState().setConsoleOpen(false)
                          toast.success("Audio Bible Autopilot is Live", {
                            description:
                              "Preview, Live Display, Projector/NDI, and the main Bible panel now follow verses & chapters automatically.",
                          })
                        }
                      }}
                    >
                      <RadioIcon className={cn("size-3", isBroadcastLive && isPlaying && "animate-pulse")} />
                      {isBroadcastLive && isPlaying
                        ? "Live · View Dashboard"
                        : chapterBundle?.audioUrl
                          ? "Send to Live & Play"
                          : "Send to Live & NDI"}
                    </Button>
                  </div>
                </div>

                {/* Transport Controls Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/60 bg-muted/20 px-2.5 py-2">
                  <div className="flex items-center gap-1">
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      className="h-7 w-7"
                      title="Previous Chapter"
                      onClick={() => void useAudioModeStore.getState().prevChapter()}
                    >
                      <ChevronLeftIcon className="size-3.5" />
                    </Button>
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      className="h-7 w-7"
                      title="Previous Verse"
                      disabled={!chapterBundle || chapterBundle.verses.length === 0}
                      onClick={() => useAudioModeStore.getState().prevVerse()}
                    >
                      <SkipBackIcon className="size-3.5" />
                    </Button>
                    <Button
                      size="sm"
                      disabled={!chapterBundle?.audioUrl || isLoadingChapter}
                      className="h-7 gap-1.5 bg-sky-600 px-3 text-xs text-white hover:bg-sky-500"
                      onClick={() => {
                        if (isPlaying) {
                          useAudioModeStore.getState().pause()
                        } else {
                          useAudioModeStore.getState().requestPlay()
                        }
                      }}
                    >
                      {isPlaying ? (
                        <>
                          <PauseIcon className="size-3.5" />
                          Pause
                        </>
                      ) : (
                        <>
                          <PlayIcon className="size-3.5" />
                          Play Chapter
                        </>
                      )}
                    </Button>
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      className="h-7 w-7"
                      title="Next Verse"
                      disabled={!chapterBundle || chapterBundle.verses.length === 0}
                      onClick={() => useAudioModeStore.getState().nextVerse()}
                    >
                      <SkipForwardIcon className="size-3.5" />
                    </Button>
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      className="h-7 w-7"
                      title="Next Chapter"
                      onClick={() => void useAudioModeStore.getState().nextChapter()}
                    >
                      <ChevronRightIcon className="size-3.5" />
                    </Button>
                  </div>

                  <div className="flex items-center gap-3 text-xs">
                    <span className="font-mono text-[0.68rem] tabular-nums text-muted-foreground">
                      {formatSeconds(currentTimeSec)} / {formatSeconds(durationSec)}
                    </span>

                    <Select
                      value={String(playbackRate)}
                      onValueChange={(v) =>
                        useAudioModeStore.getState().setPlaybackRate(Number.parseFloat(v) || 1)
                      }
                    >
                      <SelectTrigger className="h-6 w-16 text-[0.68rem]" title="Playback Speed">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="0.75">0.75x</SelectItem>
                        <SelectItem value="1">1.0x</SelectItem>
                        <SelectItem value="1.25">1.25x</SelectItem>
                        <SelectItem value="1.5">1.5x</SelectItem>
                      </SelectContent>
                    </Select>

                    <div className="flex w-24 items-center gap-1.5" title="Audio Volume">
                      <Volume2Icon className="size-3.5 shrink-0 text-muted-foreground" />
                      <Slider
                        min={0}
                        max={100}
                        step={1}
                        value={[Math.round(volume * 100)]}
                        onValueChange={([v]) => useAudioModeStore.getState().setVolume(v / 100)}
                      />
                    </div>
                  </div>
                </div>

                {/* HDMI / Speaker Audio Output Selector Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/60 bg-muted/15 px-2.5 py-1.5 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <MonitorSpeakerIcon className={cn("size-3.5 shrink-0", audioOutputs.hasHdmiOutput ? "text-emerald-400" : "text-muted-foreground")} />
                    <span className="text-[0.68rem] font-medium text-muted-foreground">
                      Audio Output (HDMI / Speakers):
                    </span>
                    <Select
                      value={audioOutputDeviceId ?? "__default__"}
                      onValueChange={(v) =>
                        useSettingsStore
                          .getState()
                          .setAudioOutputDeviceId(v === "__default__" ? null : v)
                      }
                    >
                      <SelectTrigger className="h-6 w-56 text-[0.68rem]">
                        <SelectValue placeholder="System default output" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__default__">System Default Speakers</SelectItem>
                        {audioOutputs.browserOutputs
                          .filter((o) => o.sinkId !== "default")
                          .map((out) => (
                            <SelectItem key={out.sinkId} value={out.sinkId}>
                              {out.isHdmi ? `📺 HDMI · ${out.label}` : out.label}
                            </SelectItem>
                          ))}
                      </SelectContent>
                    </Select>
                    {audioOutputs.hasHdmiOutput && (
                      <Badge variant="outline" className="h-5 border-emerald-500/40 bg-emerald-500/10 px-1.5 text-[0.6rem] text-emerald-300">
                        HDMI Audio Detected
                      </Badge>
                    )}
                    {audioOutputs.hasRedactedLabels && (
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        className="h-6 text-[0.62rem]"
                        onClick={() => void audioOutputs.unlockDeviceLabels()}
                      >
                        Reveal HDMI Name
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      className="h-6 w-6"
                      title="Refresh HDMI / speaker audio outputs"
                      onClick={() => void audioOutputs.refreshOutputs()}
                    >
                      <RefreshCwIcon className={cn("size-3", audioOutputs.loading && "animate-spin")} />
                    </Button>
                  </div>
                  {!audioOutputs.hasHdmiOutput && (
                    <span className="text-[0.62rem] text-muted-foreground">
                      Connect an audio-capable HDMI TV/projector &amp; click Refresh to route Audio Bible over HDMI.
                    </span>
                  )}
                </div>

                {/* Verses / Fallback Display */}
                <ScrollArea className="h-48 rounded-lg border border-border/60 bg-background/60 p-2">
                  {isLoadingChapter ? (
                    <div className="flex h-36 items-center justify-center gap-2 text-xs text-muted-foreground">
                      <Loader2Icon className="size-4 animate-spin text-sky-400" />
                      <span>Loading chapter from Bible Brain...</span>
                    </div>
                  ) : !chapterBundle ? (
                    <p className="p-4 text-center text-xs text-muted-foreground">
                      Select a book and chapter above.
                    </p>
                  ) : chapterBundle.verses.length === 0 ? (
                    <div className="flex h-36 flex-col items-center justify-center gap-1.5 text-center text-xs">
                      <Badge variant="outline" className="border-sky-500/40 text-sky-300">
                        Audio Only — No Matching Text Fileset
                      </Badge>
                      <p className="max-w-md text-muted-foreground">
                        {selectedBible.vname || selectedBible.name} provides spoken audio for{" "}
                        <strong>
                          {chapterBundle.bookName} {chapterBundle.chapter}
                        </strong>{" "}
                        without a matching text fileset from the same version. Lifestone never mixes text from a different Bible version.
                      </p>
                    </div>
                  ) : (
                    <div
                      dir={activeTypography.direction}
                      style={{
                        fontFamily: activeTypography.fontFamily
                          ? `"${activeTypography.fontFamily}", serif`
                          : undefined,
                      }}
                      className="space-y-1"
                    >
                      {!chapterBundle.audioUrl && (
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-[0.68rem] text-amber-200">
                          <span className="inline-flex items-center gap-1.5">
                            <BookOpenIcon className="size-3 shrink-0" />
                            <span>
                              {selectedBible.capabilities.hasAudio
                                ? getAudioCoverageLabel(selectedBible) === "NT Audio"
                                  ? "Bible Brain only provides New Testament audio for this version — click any verse manually or switch to a New Testament book."
                                  : "Bible Brain does not include an audio recording for this specific book/chapter — click any verse manually or pick another book."
                                : "Text only version (no audio recording available from Bible Brain) — click any verse to display on screen."}
                            </span>
                          </span>
                          {selectedBible.capabilities.hasAudio &&
                            getAudioCoverageLabel(selectedBible) === "NT Audio" &&
                            selectedBookMeta?.testament.toUpperCase() !== "NT" && (() => {
                              const firstNt = selectedBible.books.find(
                                (b) => b.testament.toUpperCase() === "NT"
                              )
                              return firstNt ? (
                                <Button
                                  type="button"
                                  size="xs"
                                  variant="outline"
                                  className="h-6 border-amber-400/50 bg-amber-500/15 px-2 text-[0.62rem] text-amber-100 hover:bg-amber-500/25"
                                  onClick={() =>
                                    void useAudioModeStore
                                      .getState()
                                      .loadChapter(firstNt.bookId, firstNt.chapters[0] ?? 1, {
                                        autoPlay: false,
                                      })
                                  }
                                >
                                  Jump to {firstNt.name} {firstNt.chapters[0] ?? 1}
                                </Button>
                              ) : null
                            })()}
                        </div>
                      )}
                      {chapterBundle.verses.map((v, idx) => {
                        const isActive = idx === activeVerseIndex
                        return (
                          <div
                            key={`${v.verseLabel}-${idx}`}
                            id={`audio-console-verse-${idx}`}
                            onClick={() => useAudioModeStore.getState().selectVerseManually(idx)}
                            className={cn(
                              "flex cursor-pointer items-start gap-2.5 rounded-md px-2.5 py-1.5 text-sm transition-colors",
                              isActive
                                ? "border border-sky-500/50 bg-sky-500/15 text-foreground"
                                : "border border-transparent text-foreground/80 hover:bg-muted/40"
                            )}
                          >
                            <span className="shrink-0 font-mono text-xs font-semibold text-sky-400">
                              {v.verseLabel}
                            </span>
                            <p className="flex-1 leading-relaxed">{v.text}</p>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </ScrollArea>

                {/* Active Bible Copyright & Mandatory Source Attribution (Requirement 7) */}
                {copyright && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2 text-[0.65rem] text-muted-foreground">
                    <span className="line-clamp-2 flex-1">
                      {copyright.copyrightText} · <strong>{BIBLE_BRAIN_SOURCE_CREDIT}</strong>
                    </span>
                    <span>
                      {chapterBundle?.canPersistOffline ? "Offline-permitted fileset" : "Stream-only (in-memory buffer)"}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
