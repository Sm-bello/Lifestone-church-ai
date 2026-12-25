import { useState, useCallback, useEffect, useMemo } from "react"
import { invoke } from "@tauri-apps/api/core"
import { toast } from "sonner"
import { LevelMeter } from "@/components/ui/level-meter"
import { LiveIndicator } from "@/components/ui/live-indicator"
import { Badge } from "@/components/ui/badge"
import {
  MicIcon,
  PaletteIcon,
  CastIcon,
  SunIcon,
  MoonIcon,
  MonitorPlay,
  Music2,
  BellIcon,
  MessageSquareHeartIcon,
  ZapIcon,
  CpuIcon,
  FeatherIcon,
  DownloadIcon,
  FolderArchiveIcon,
  GlobeIcon,
  AwardIcon,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { SettingsDialog } from "@/components/settings-dialog"
import { CreditsDialog } from "@/components/credits-dialog"
import { useCreditsDialogStore } from "@/lib/credits-dialog-store"
import { WorldModePicker } from "@/components/world-mode-picker"
import { AudioModeConsole, AudioModeHeaderControl } from "@/components/audio-mode-console"
import { HymnConsole } from "@/components/hymn-console"
import { UpdateDialog } from "@/components/update-dialog"
import { FeedbackDialog } from "@/components/feedback-dialog"
import { ThemeDesigner } from "@/components/broadcast/theme-designer"
import { BroadcastSettings } from "@/components/broadcast/broadcast-settings"
import { HdmiProjectorBanner } from "@/components/broadcast/hdmi-projector-banner"
import {
  useAudioStore,
  useTranscriptStore,
  useBroadcastStore,
  useHymnStore,
  useUpdateStore,
  useFeedbackStore,
  useSessionStore,
  useWorldStore,
} from "@/stores"
import { useTutorialStore } from "@/stores/tutorial-store"
import { useTheme } from "@/components/theme-provider"
import { useHdmiMonitor } from "@/hooks/use-hdmi-monitor"
import { useGpuInfo } from "@/hooks/use-gpu-info"
import { useBuildEdition } from "@/hooks/use-build-edition"
import { formatMegabytes } from "@/stores/update-store"
import { getAvailablePackUpdates } from "@/lib/world-pack-updates"
import { cn } from "@/lib/utils"

function WorldModeToggleButton() {
  const enabled = useWorldStore((s) => s.enabled)
  const language = useWorldStore((s) => s.language)
  const country = useWorldStore((s) => s.country)
  const activePackId = useWorldStore((s) => s.activePackId)
  const installedPacks = useWorldStore((s) => s.installedPacks)
  const catalog = useWorldStore((s) => s.catalog)
  const activePack = installedPacks.find((p) => p.id === activePackId) ?? null
  const updateCount = useMemo(
    () => getAvailablePackUpdates(installedPacks, catalog).length,
    [installedPacks, catalog]
  )

  const summaryLabel = activePack
    ? `${country ? `${country} · ` : ""}${activePack.abbreviation}`
    : language
    ? `${country ? `${country} · ` : ""}${language.toUpperCase()}`
    : "Choose Language"

  return (
    <div data-tour="world-mode-toggle" className="flex items-center gap-1">
      <Button
        variant={enabled ? "secondary" : "ghost"}
        size="xs"
        aria-pressed={enabled}
        onClick={() => void useWorldStore.getState().toggleWorldMode()}
        title={
          enabled
            ? "World Mode active — click to return safely to Normal Lifestone (your downloaded packs stay saved offline)"
            : updateCount > 0
            ? `Open World Mode — ${updateCount} installed Bible pack update${updateCount === 1 ? "" : "s"} available`
            : "Open World Mode — choose your country/language, download & unwrap offline Bible packs"
        }
        className={cn(
          "relative h-6 gap-1 px-2 text-[0.65rem] font-medium transition-colors motion-reduce:transition-none",
          enabled
            ? "border border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25"
            : "border border-transparent text-muted-foreground hover:border-border/70 hover:text-foreground"
        )}
      >
        <GlobeIcon className="size-3" />
        <span>{enabled ? "World ON" : "World"}</span>
        {!enabled && updateCount > 0 && (
          <span
            aria-label={`${updateCount} pack update${updateCount === 1 ? "" : "s"} available`}
            className="ml-0.5 size-1.5 rounded-full bg-amber-400"
          />
        )}
      </Button>

      {enabled && (
        <Button
          variant="outline"
          size="xs"
          onClick={() => useWorldStore.getState().setPickerOpen(true)}
          title={
            updateCount > 0
              ? `Open World Mode picker — ${updateCount} installed Bible pack update${updateCount === 1 ? "" : "s"} available`
              : "Open World Mode picker — switch country/language, download or import offline packs"
          }
          className="h-6 gap-1 border-emerald-500/30 bg-emerald-500/5 px-1.5 font-mono text-[0.625rem] text-emerald-300 hover:bg-emerald-500/15"
        >
          <span>{summaryLabel}</span>
          {updateCount > 0 && (
            <span
              aria-label={`${updateCount} pack update${updateCount === 1 ? "" : "s"} available`}
              className="size-1.5 rounded-full bg-amber-400"
            />
          )}
        </Button>
      )}
    </div>
  )
}

export function TransportBar() {
  const { theme, setTheme } = useTheme()
  const audioLevel = useAudioStore((s) => s.level)
  const isTranscribing = useTranscriptStore((s) => s.isTranscribing)
  const isHymnOpen = useHymnStore((s) => s.isConsoleOpen)
  const activeStanzaId = useHymnStore((s) => s.activeStanzaId)
  const hasUpdate = useUpdateStore((s) => s.hasUpdate)
  const latestRelease = useUpdateStore((s) => s.latestRelease)
  const smartPlan = useUpdateStore((s) => s.smartPlan)
  const downloadStatus = useUpdateStore((s) => s.downloadStatus)
  const downloadPercent = useUpdateStore((s) => s.downloadPercent)
  const edition = useBuildEdition()
  const unreadFeedbackCount = useFeedbackStore((s) => s.unreadCount)
  const feedbackProfile = useFeedbackStore((s) => s.profile)
  const setFeedbackDialogOpen = useFeedbackStore((s) => s.setDialogOpen)
  const activeSession = useSessionStore((s) => s.activeSession)

  const [broadcastOpen, setBroadcastOpen] = useState(false)
  const [projectorOpen, setProjectorOpen] = useState(false)
  const [bannerVisible, setBannerVisible] = useState(false)

  const gpuInfo = useGpuInfo()

  const [hasSeenHymnNotification, setHasSeenHymnNotification] = useState<boolean>(() => {
    try {
      return localStorage.getItem("lifestone_v1_3_10_announcement_seen") === "true"
    } catch {
      return false
    }
  })

  const dismissHymnNotification = useCallback(() => {
    try {
      localStorage.setItem("lifestone_v1_3_10_announcement_seen", "true")
    } catch {
      // non-fatal
    }
    setHasSeenHymnNotification(true)
  }, [])

  // Initialize quiet background release listener & Command Center light-node beacon on startup
  useEffect(() => {
    void useUpdateStore.getState().init()
    useFeedbackStore.getState().init()
  }, [])

  // Trigger instant GPU / CPU recognition toast on startup
  useEffect(() => {
    const timer = setTimeout(() => {
      gpuInfo.triggerGpuStartupToast(false)
    }, 900)
    return () => clearTimeout(timer)
  }, [gpuInfo])

  // Flash a welcoming announcement toast on launch if not yet acknowledged
  useEffect(() => {
    if (!hasSeenHymnNotification) {
      const timer = setTimeout(() => {
        toast("🍎 v1.3.10 Update: Full macOS Parity & Cross-Platform Polish!", {
          description:
            "Every latest Lifestone feature is now built & tuned for macOS (Apple Silicon .dmg), Windows, and Linux — with native Microphone/NDI permissions, OS-aware HDMI & Audio guidance, and smarter in-app updater prompts.",
          action: {
            label: "What's New",
            onClick: () => {
              dismissHymnNotification()
              useUpdateStore.getState().openDialog()
            },
          },
          duration: 10000,
        })
      }, 2800)
      return () => clearTimeout(timer)
    }
  }, [hasSeenHymnNotification, dismissHymnNotification])

  const hdmiState = useHdmiMonitor()

  // Notify user whenever an HDMI cable is plugged in (Extended OR Windows Duplicate mode)
  useEffect(() => {
    if (hdmiState.hdmiDetected) {
      if (hdmiState.isDuplicateMode) {
        toast("🔌 HDMI Cable Connected (Mirror Mode Detected)!", {
          description:
            "Windows defaulted your HDMI cable to 'Duplicate' mode (mirroring your whole screen). Click to switch to Extend mode for clean projection!",
          action: {
            label: "Extend & Project",
            onClick: () => {
              setBannerVisible(true)
              void hdmiState.switchToExtendMode()
            },
          },
          duration: 10000,
        })
      } else {
        toast("🔌 HDMI Cable Connected!", {
          description: `${hdmiState.monitors.length} display(s) detected. Accept connection to select your projector screen.`,
          action: {
            label: "Accept HDMI",
            onClick: () => {
              setBannerVisible(true)
            },
          },
          duration: 8000,
        })
      }
    }
  }, [hdmiState.hdmiDetected, hdmiState.isDuplicateMode, hdmiState.monitors.length, hdmiState.switchToExtendMode])

  // Show banner whenever HDMI is detected, projector is active, or user toggles banner
  const showBanner = hdmiState.hdmiDetected || projectorOpen || bannerVisible

  const openProjector = useCallback(async () => {
    try {
      const { monitors } = hdmiState
      // Prefer secondary monitor (index 1), else primary (index 0)
      const monitorIndex = monitors.length > 1 ? 1 : 0
      await invoke("open_broadcast_window", { outputId: "main", monitorIndex })
      setProjectorOpen(true)
      useBroadcastStore.getState().syncBroadcastOutputFor("main")
      setTimeout(() => {
        useBroadcastStore.getState().syncBroadcastOutputFor("main")
      }, 200)
    } catch (e) {
      console.error("Failed to open projector:", e)
    }
  }, [hdmiState])

  const closeProjector = useCallback(async () => {
    try {
      await invoke("close_broadcast_window", { outputId: "main" })
      setProjectorOpen(false)
    } catch (e) {
      console.error("Failed to close projector:", e)
    }
  }, [])

  const handleProjectorButtonClick = () => {
    if (projectorOpen) {
      void closeProjector()
    } else {
      // Always show guided display selector so user chooses which screen and projects LIVE
      setBannerVisible(true)
    }
  }

  const handleBannerDismiss = () => {
    hdmiState.dismissHdmi()
    setBannerVisible(false)
  }

  return (
    <div className="col-span-4 flex flex-col border-b border-border bg-card">
      {/* ── Main bar ── */}
      <div
        data-slot="transport-bar"
        className="flex h-14 items-center justify-between px-3"
      >
        {/* Left: Logo + Plan Badge + World Mode Toggle + Hardware GPU Indicator */}
        <div className="flex items-center gap-2.5">
          <span className="text-sm font-semibold tracking-tight text-foreground">
            Lifestone
          </span>
          <Badge variant="outline" className="text-[0.5625rem] uppercase">
            Free
          </Badge>
          {edition.isLite && (
            <Badge
              variant="outline"
              className="gap-1 border-cyan-500/40 bg-cyan-500/10 text-[0.5625rem] font-semibold uppercase text-cyan-300"
              title="Lifestone Lite Edition — Full worship projection, World Mode, Audio Mode & Motion Video Themes without heavy local GPU AI bloat"
            >
              <FeatherIcon className="size-2.5" />
              Lite
            </Badge>
          )}

          {/* Optional World Mode toggle (OFF = unchanged default Lifestone) */}
          <WorldModeToggleButton />

          {/* Optional Online Audio Mode control (OFF = zero network calls) */}
          <AudioModeHeaderControl />

          {/* Hardware GPU / CPU Status Badge */}
          <button
            type="button"
            data-tour="gpu-status"
            onClick={() => gpuInfo.triggerGpuStartupToast(true)}
            title={
              gpuInfo.hasGpu
                ? `yay! there GPU lets fly — ${gpuInfo.gpuName} (${gpuInfo.latencyHint})`
                : `i notice there is no GPU here, well the ai voice recognition will still work but expect it to have some delay (${gpuInfo.gpuName})`
            }
            className={cn(
              "flex items-center gap-1 rounded-full border px-2 py-0.5 text-[0.6rem] font-medium transition-colors",
              gpuInfo.hasGpu
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20"
                : "border-amber-500/30 bg-amber-500/10 text-amber-400 hover:bg-amber-500/20"
            )}
          >
            {gpuInfo.hasGpu ? (
              <>
                <ZapIcon className="size-2.5 fill-current" />
                <span>GPU Ready</span>
              </>
            ) : (
              <>
                <CpuIcon className="size-2.5" />
                <span>CPU Mode</span>
              </>
            )}
          </button>
        </div>

        {/* Right: Audio + Status + Projector + Hymnal + Talk to Developer + Settings */}
        <div className="flex items-center gap-2.5">
          <div className="flex items-center gap-2">
            <MicIcon className="size-3.5 text-muted-foreground" />
            <LevelMeter level={audioLevel.rms} bars={4} />
          </div>
          <LiveIndicator active={isTranscribing} />

          {/* HDMI / Monitor badge when external display detected */}
          {hdmiState.monitors.length > 1 && (
            <span
              className={cn(
                "flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[0.55rem] font-medium uppercase tracking-wide transition-colors",
                projectorOpen
                  ? "bg-lime-500/15 text-lime-400"
                  : "bg-amber-500/12 text-amber-400"
              )}
              title={`${hdmiState.monitors.length} displays detected`}
            >
              {hdmiState.monitors.length} screens
            </span>
          )}

          {/* Projector Toggle Button */}
          <Button
            variant={projectorOpen ? "default" : "ghost"}
            size="icon-sm"
            data-tour="projector-toggle"
            title={
              projectorOpen
                ? "Projector active – click to close"
                : hdmiState.monitors.length > 1
                ? "External display detected – click to project"
                : "Open Projector"
            }
            onClick={handleProjectorButtonClick}
            className={cn(
              projectorOpen && "bg-lime-600 hover:bg-lime-500 text-white",
              !projectorOpen &&
                hdmiState.hdmiDetected &&
                "animate-pulse text-amber-400"
            )}
          >
            <MonitorPlay className="size-3.5" />
          </Button>

          {/* Hymnal / Worship Console Toggle with Pulsating Announcement Badge */}
          <div className="relative flex items-center">
            <Button
              variant={isHymnOpen || activeStanzaId ? "default" : "ghost"}
              size="icon-sm"
              data-tour="hymnal-toggle"
              title={
                activeStanzaId
                  ? "Hymn presenting – click to view console"
                  : !hasSeenHymnNotification
                  ? "🎵 New: Church Hymnal (2,000+ Hymns) – Click to explore"
                  : "Hymnal & Worship Songs"
              }
              onClick={() => {
                dismissHymnNotification()
                useHymnStore.getState().openConsole()
              }}
              className={cn(
                activeStanzaId && "bg-emerald-600 hover:bg-emerald-500 text-white animate-pulse"
              )}
            >
              <Music2 className="size-3.5" />
            </Button>
            {!hasSeenHymnNotification && !activeStanzaId && (
              <span
                className="pointer-events-none absolute -top-1 -right-1 flex h-2.5 w-2.5"
                title="New Feature: Church Hymnal is live!"
              >
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-cyan-400 opacity-75" />
                <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-cyan-500 ring-2 ring-card" />
              </span>
            )}
          </div>

          <Button
            variant="ghost"
            size="icon-sm"
            title="Toggle theme"
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
          >
            {theme === "dark" ? (
              <SunIcon className="size-3.5" />
            ) : (
              <MoonIcon className="size-3.5" />
            )}
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            title="Broadcast Settings"
            data-tour="broadcast"
            onClick={() => setBroadcastOpen(true)}
          >
            <CastIcon className="size-3.5" />
          </Button>
          <BroadcastSettings open={broadcastOpen} onOpenChange={setBroadcastOpen} />
          <Button
            variant="ghost"
            size="icon-sm"
            title="Theme Designer"
            data-tour="theme"
            onClick={() => useBroadcastStore.getState().setDesignerOpen(true)}
          >
            <PaletteIcon className="size-3.5" />
          </Button>
          <ThemeDesigner />

          {/* Service Sessions (Save to Desktop / Resume Dated Folder) */}
          <Button
            variant="outline"
            size="sm"
            data-tour="sessions-button"
            className="h-7 gap-1.5 px-2.5 text-xs border-amber-500/30 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20"
            title={
              activeSession
                ? `Active Session: ${activeSession.name} (${activeSession.dateLabel}) — Click to Save or Switch`
                : "Save or Resume Service Sessions (Desktop/Lifestone Sessions)"
            }
            onClick={() => useSessionStore.getState().openDialog("manage")}
          >
            <FolderArchiveIcon className="size-3.5" />
            <span className="hidden xl:inline max-w-[110px] truncate">
              {activeSession ? activeSession.name : "Sessions"}
            </span>
          </Button>

          {/* Release Notification Bell + Smart Update Action Pill */}
          <div className="relative flex items-center gap-1">
            {hasUpdate && (
              <Button
                variant="outline"
                size="xs"
                onClick={() => {
                  dismissHymnNotification()
                  useUpdateStore.getState().openDialog()
                }}
                title={
                  downloadStatus === "ready-to-install"
                    ? `v${latestRelease?.version} downloaded — click to Install & Restart`
                    : downloadStatus === "downloading"
                      ? `Downloading Smart Update (${Math.round(downloadPercent)}%)`
                      : `Smart Update v${latestRelease?.version} available`
                }
                className={cn(
                  "h-7 gap-1 px-2 text-[0.65rem] font-semibold",
                  downloadStatus === "ready-to-install"
                    ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25"
                    : downloadStatus === "downloading"
                      ? "border-cyan-500/40 bg-cyan-500/10 text-cyan-300 hover:bg-cyan-500/20"
                      : "border-rose-500/45 bg-rose-500/15 text-rose-300 hover:bg-rose-500/25"
                )}
              >
                <DownloadIcon className="size-3" />
                <span>
                  {downloadStatus === "ready-to-install"
                    ? "Ready · Restart"
                    : downloadStatus === "downloading"
                      ? `Updating ${Math.round(downloadPercent)}%`
                      : smartPlan
                        ? `Update · ${formatMegabytes(smartPlan.asset.size)}`
                        : `Update v${latestRelease?.version}`}
                </span>
              </Button>
            )}
            <div className="relative flex items-center">
              <Button
                variant="ghost"
                size="icon-sm"
                title={
                  hasUpdate
                    ? `New update available: v${latestRelease?.version}`
                    : !hasSeenHymnNotification
                    ? "v1.3.10 New Features: Full macOS Parity & Cross-Platform Polish!"
                    : "Notifications & Updates"
                }
                onClick={() => {
                  dismissHymnNotification()
                  useUpdateStore.getState().openDialog()
                }}
              >
                <BellIcon className="size-3.5" />
              </Button>
              {(hasUpdate || !hasSeenHymnNotification) && (
                <span
                  className={cn(
                    "pointer-events-none absolute top-1.5 right-1.5 size-2 rounded-full ring-2 ring-card animate-pulse",
                    hasUpdate ? "bg-rose-500" : "bg-cyan-400"
                  )}
                  title={
                    hasUpdate
                      ? `New release available: v${latestRelease?.version}`
                      : "v1.3.10 New features: Full macOS Parity & Cross-Platform Polish"
                  }
                />
              )}
            </div>
          </div>

          {/* ── Top Corner "Talk to the Developer" Button ── */}
          <div className="relative flex items-center">
            <Button
              variant="outline"
              size="sm"
              data-tour="developer-feedback"
              onClick={() => setFeedbackDialogOpen(true)}
              title={
                feedbackProfile.isAuthenticated
                  ? `Talk to the Developer (${feedbackProfile.signature})`
                  : "Talk to the Developer — Connect with Lifestone Command Center"
              }
              className="h-7 gap-1.5 border-cyan-500/35 bg-cyan-500/10 px-2.5 text-[0.68rem] font-medium text-cyan-300 hover:bg-cyan-500/20 hover:text-cyan-200"
            >
              <MessageSquareHeartIcon className="size-3.5 text-cyan-400" />
              <span className="hidden sm:inline">Talk to the Developer</span>
              <span className="inline sm:hidden">Developer</span>
            </Button>
            {unreadFeedbackCount > 0 && (
              <span className="pointer-events-none absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[0.55rem] font-bold text-white ring-2 ring-card">
                {unreadFeedbackCount}
              </span>
            )}
          </div>

          <Button
            variant="ghost"
            size="icon-sm"
            data-tour="credits-button"
            title="About Lifestone — Credits, Permissions & Licences"
            aria-label="About Lifestone — Credits, Permissions & Licences"
            onClick={() => useCreditsDialogStore.getState().openCredits()}
          >
            <AwardIcon className="size-3.5" />
          </Button>

          <UpdateDialog />
          <FeedbackDialog screenCount={hdmiState.monitors.length || 1} />
          <SettingsDialog />
          <CreditsDialog />
          <WorldModePicker />
          <AudioModeConsole />
          <HymnConsole />
        </div>
      </div>

      {/* ── HDMI / Projector guidance banner (slides in below the bar) ── */}
      {showBanner && (
        <div className="border-t border-border/60 bg-muted/30 px-3 py-1.5">
          <HdmiProjectorBanner
            {...hdmiState}
            hdmiDetected={hdmiState.hdmiDetected || bannerVisible}
            projectorOpen={projectorOpen}
            onProjectorOpen={setProjectorOpen}
            dismissHdmi={handleBannerDismiss}
            initialStep={bannerVisible ? "select" : undefined}
          />
        </div>
      )}
    </div>
  )
}
