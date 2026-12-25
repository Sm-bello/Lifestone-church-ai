/**
 * HdmiProjectorBanner
 *
 * Appears automatically when a new monitor/projector is detected (HDMI plug-in),
 * including when Windows defaults an HDMI cable to Duplicate (Mirror) mode!
 */

import { useState, useCallback, useEffect } from "react"
import { invoke } from "@tauri-apps/api/core"
import {
  MonitorPlay,
  Plug,
  CheckCircle2,
  ChevronRight,
  X,
  Monitor,
  RefreshCw,
  Columns2Icon,
  AlertTriangleIcon,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { useBroadcastStore } from "@/stores"
import { useBuildEdition } from "@/hooks/use-build-edition"
import type { HdmiMonitorState } from "@/hooks/use-hdmi-monitor"
import type { Monitor as TauriMonitor } from "@tauri-apps/api/window"

export type Step = "notify" | "select" | "done"

export interface HdmiProjectorBannerProps extends HdmiMonitorState {
  projectorOpen: boolean
  onProjectorOpen: (open: boolean) => void
  initialStep?: Step
}

function MonitorCard({
  monitor,
  index,
  selected,
  onSelect,
}: {
  monitor: TauriMonitor
  index: number
  selected: boolean
  onSelect: () => void
}) {
  const { width, height } = monitor.size
  const isPrimary = index === 0
  const ratio = width / height

  return (
    <button
      type="button"
      onClick={onSelect}
      className={cn(
        "group relative flex flex-col items-center gap-1.5 rounded-lg border p-3 text-left transition-all",
        selected
          ? "border-lime-500/60 bg-lime-500/10 text-lime-300"
          : "border-border bg-card text-muted-foreground hover:border-border/80 hover:bg-card/80 hover:text-foreground"
      )}
    >
      <div
        className={cn(
          "flex items-center justify-center rounded border-2 transition-colors",
          selected ? "border-lime-500/60 bg-lime-500/10" : "border-border bg-background"
        )}
        style={{
          width: Math.round(48 * Math.min(ratio, 2)),
          height: 48,
        }}
      >
        <Monitor
          className={cn(
            "size-5 transition-colors",
            selected ? "text-lime-400" : "text-muted-foreground group-hover:text-foreground"
          )}
        />
      </div>

      <div className="text-center">
        <p className="text-xs font-medium leading-tight">
          {isPrimary ? "Primary Laptop Screen" : `Display ${index + 1} (HDMI / Projector)`}
        </p>
        <p className="text-[0.625rem] leading-tight text-muted-foreground">
          {width}×{height}
        </p>
        {monitor.name && (
          <p className="max-w-[110px] truncate text-[0.6rem] leading-tight text-muted-foreground/70">
            {monitor.name}
          </p>
        )}
      </div>

      {selected && (
        <CheckCircle2 className="absolute top-1.5 right-1.5 size-3.5 text-lime-400" />
      )}
    </button>
  )
}

export function HdmiProjectorBanner({
  monitors,
  physicalDisplayCount,
  isDuplicateMode,
  hdmiDetected,
  projectorMonitor,
  dismissHdmi,
  refresh,
  switchToExtendMode,
  projectorOpen,
  onProjectorOpen,
  initialStep,
}: HdmiProjectorBannerProps) {
  const [step, setStep] = useState<Step>(() => initialStep || (hdmiDetected ? "notify" : "select"))
  const [selectedMonitorIdx, setSelectedMonitorIdx] = useState<number>(
    projectorMonitor?.index ?? (monitors.length > 1 ? 1 : 0)
  )
  const [launching, setLaunching] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [switchingExtend, setSwitchingExtend] = useState(false)
  const edition = useBuildEdition()
  const isWindows = edition.platform === "windows"
  const isMac = edition.platform === "macos"

  useEffect(() => {
    if (initialStep) {
      setStep(initialStep)
    } else if (hdmiDetected) {
      setStep("notify")
    }
  }, [initialStep, hdmiDetected])

  useEffect(() => {
    if (projectorMonitor) {
      setSelectedMonitorIdx(projectorMonitor.index)
    } else if (monitors.length > 1) {
      setSelectedMonitorIdx(1)
    } else {
      setSelectedMonitorIdx(0)
    }
  }, [projectorMonitor, monitors.length])

  const handleAccept = () => {
    const idx = projectorMonitor?.index ?? (monitors.length > 1 ? 1 : 0)
    setSelectedMonitorIdx(idx)
    setStep("select")
  }

  const handleSwitchExtend = async () => {
    setSwitchingExtend(true)
    await switchToExtendMode()
    setTimeout(() => {
      setSwitchingExtend(false)
      setStep("select")
    }, 1800)
  }

  const handleRefresh = async () => {
    setRefreshing(true)
    await refresh()
    setRefreshing(false)
  }

  const handleProject = useCallback(async () => {
    setLaunching(true)
    try {
      if (projectorOpen) {
        await invoke("close_broadcast_window", { outputId: "main" })
        onProjectorOpen(false)
      } else {
        await invoke("open_broadcast_window", {
          outputId: "main",
          monitorIndex: selectedMonitorIdx,
        })
        onProjectorOpen(true)
        useBroadcastStore.getState().syncBroadcastOutputFor("main")
        setTimeout(() => {
          useBroadcastStore.getState().syncBroadcastOutputFor("main")
        }, 200)
      }
      setStep("done")
      setTimeout(() => {
        dismissHdmi()
      }, 1800)
    } catch (e) {
      console.error("[HdmiProjectorBanner] Failed to toggle projector:", e)
    } finally {
      setLaunching(false)
    }
  }, [projectorOpen, selectedMonitorIdx, onProjectorOpen, dismissHdmi])

  const handleDismiss = () => {
    setStep("notify")
    dismissHdmi()
  }

  if (!hdmiDetected && !projectorOpen && !initialStep) return null

  if (!hdmiDetected && projectorOpen) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-lg border border-lime-500/30 bg-lime-500/5 px-3 py-2 text-xs">
        <div className="flex items-center gap-2 text-lime-400">
          <MonitorPlay className="size-3.5 shrink-0" />
          <span className="font-medium">
            Live on {selectedMonitorIdx === 0 ? "Primary Laptop Screen" : `Display ${selectedMonitorIdx + 1} (HDMI)`}
          </span>
          {monitors[selectedMonitorIdx] && (
            <span className="text-muted-foreground">
              ({monitors[selectedMonitorIdx].size.width}×
              {monitors[selectedMonitorIdx].size.height})
            </span>
          )}
        </div>
        <Button
          size="xs"
          variant="ghost"
          className="h-6 gap-1 px-2 text-[0.625rem] text-muted-foreground hover:text-foreground"
          onClick={async () => {
            try {
              await invoke("close_broadcast_window", { outputId: "main" })
              onProjectorOpen(false)
            } catch {}
          }}
        >
          <X className="size-3" />
          Stop Projector
        </Button>
      </div>
    )
  }

  if (step === "done") {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-lime-500/30 bg-lime-500/8 px-3 py-2.5 text-xs text-lime-400">
        <CheckCircle2 className="size-4 shrink-0" />
        <span className="font-medium">
          {projectorOpen ? "Projector active and LIVE!" : "Projector closed."}
        </span>
      </div>
    )
  }

  if (step === "notify") {
    return (
      <div
        role="alert"
        aria-live="assertive"
        className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 shadow-md"
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex size-7 shrink-0 items-center justify-center rounded-full bg-amber-500/20">
            <Plug className="size-4 animate-pulse text-amber-400" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-bold leading-tight text-foreground">
              {isDuplicateMode
                ? `🔌 HDMI Cable Detected (${physicalDisplayCount} displays in Windows Mirror/Duplicate Mode)`
                : "🔌 New HDMI / External Display Detected"}
            </p>
            <p className="text-[0.68rem] leading-tight text-muted-foreground">
              {isDuplicateMode
                ? "Windows is mirroring your whole screen onto the TV. Click 'Switch to Extend Mode' so the TV shows ONLY Scripture while you control Lifestone here."
                : `${monitors.length} display${monitors.length === 1 ? "" : "s"} ready — Accept to choose your projector screen`}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <Button
            size="xs"
            variant="ghost"
            className="h-7 gap-1 px-2 text-[0.68rem] text-muted-foreground hover:text-foreground"
            onClick={handleDismiss}
          >
            <X className="size-3" />
            Dismiss
          </Button>
          {isDuplicateMode ? (
            <Button
              size="xs"
              disabled={switchingExtend}
              className="h-7 gap-1.5 bg-amber-500 px-3 text-[0.68rem] font-bold text-black shadow-sm hover:bg-amber-400"
              onClick={() => void handleSwitchExtend()}
            >
              <Columns2Icon className="size-3.5" />
              {switchingExtend ? "Switching to Extend..." : "Accept & Switch to Extend Mode"}
            </Button>
          ) : (
            <Button
              size="xs"
              className="h-7 gap-1 bg-amber-500 px-3 text-[0.68rem] font-bold text-black shadow-sm hover:bg-amber-400"
              onClick={handleAccept}
            >
              Accept HDMI
              <ChevronRight className="size-3.5" />
            </Button>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-3 rounded-lg border border-border bg-card p-3 shadow-lg">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex size-6 items-center justify-center rounded-full bg-lime-500/15">
            <MonitorPlay className="size-3.5 text-lime-400" />
          </div>
          <span className="text-xs font-semibold text-foreground">
            Select projector screen to project LIVE
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          {isWindows && (isDuplicateMode || monitors.length <= 1) && (
            <Button
              variant="outline"
              size="xs"
              disabled={switchingExtend}
              onClick={() => void handleSwitchExtend()}
              className="h-6 gap-1 border-amber-500/40 bg-amber-500/10 px-2 text-[0.625rem] text-amber-300 hover:bg-amber-500/20"
              title="Switches Windows from Duplicate (Mirror) mode to Extend mode (same as Win+P → Extend)"
            >
              <Columns2Icon className="size-3" />
              {switchingExtend ? "Extending..." : "Switch Windows to Extend Mode"}
            </Button>
          )}
          <Button
            variant="ghost"
            size="xs"
            disabled={refreshing}
            onClick={handleRefresh}
            className="h-6 gap-1 px-1.5 text-[0.625rem] text-muted-foreground"
          >
            <RefreshCw className={cn("size-3", refreshing && "animate-spin")} />
            Refresh Displays
          </Button>
          <button
            type="button"
            onClick={handleDismiss}
            className="text-muted-foreground transition-colors hover:text-foreground"
            aria-label="Dismiss"
          >
            <X className="size-3.5" />
          </button>
        </div>
      </div>

      {isMac && monitors.length <= 1 && (
        <div className="flex items-center justify-between gap-2 rounded-md border border-cyan-500/35 bg-cyan-500/10 px-3 py-2 text-[0.7rem] text-cyan-200">
          <span className="flex items-center gap-1.5">
            <AlertTriangleIcon className="size-3.5 shrink-0 text-cyan-400" />
            <span>
              Using a MacBook with HDMI? If your TV mirrors your screen, open{" "}
              <strong>System Settings → Displays</strong> and choose{" "}
              <strong>Use as Extended Display</strong>, then click <strong>Refresh Displays</strong>.
            </span>
          </span>
        </div>
      )}

      {isWindows && isDuplicateMode && (
        <div className="flex items-center justify-between gap-2 rounded-md border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[0.7rem] text-amber-200">
          <span className="flex items-center gap-1.5">
            <AlertTriangleIcon className="size-3.5 shrink-0 text-amber-400" />
            <span>
              Windows is currently in <strong>Duplicate (Mirror)</strong> mode, which mirrors your whole laptop onto the TV. Click <strong>Switch Windows to Extend Mode</strong> (or press <kbd className="rounded bg-black/40 px-1">Win + P</kbd> → <strong>Extend</strong>) for separate projection!
            </span>
          </span>
        </div>
      )}

      <div
        className="grid gap-2"
        style={{
          gridTemplateColumns: `repeat(${Math.max(1, Math.min(monitors.length, 4))}, minmax(0, 1fr))`,
        }}
      >
        {monitors.length === 0 ? (
          <p className="col-span-full py-3 text-center text-[0.625rem] text-muted-foreground">
            No displays detected — plug in your HDMI cable and click Refresh Displays
          </p>
        ) : (
          monitors.map((m, i) => (
            <MonitorCard
              key={i}
              monitor={m}
              index={i}
              selected={selectedMonitorIdx === i}
              onSelect={() => setSelectedMonitorIdx(i)}
            />
          ))
        )}
      </div>

      {monitors[selectedMonitorIdx] && (
        <p className="text-center text-[0.625rem] text-muted-foreground">
          {selectedMonitorIdx === 0 ? (
            <>
              Projecting on <span className="font-medium text-amber-300">Primary Laptop Screen</span> will cover this window (press <kbd className="rounded bg-muted px-1">Esc</kbd> anytime to exit). Connect HDMI in <strong>{isMac ? "Extended Display" : "Extend"}</strong> mode for a separate projector screen.
            </>
          ) : (
            <>
              Will project fullscreen on{" "}
              <span className="font-medium text-lime-400">
                Display {selectedMonitorIdx + 1} (HDMI / Projector)
              </span>{" "}
              — {monitors[selectedMonitorIdx].size.width}×
              {monitors[selectedMonitorIdx].size.height} while your laptop keeps Lifestone controls.
            </>
          )}
        </p>
      )}

      <div className="flex justify-end gap-2">
        <Button size="xs" variant="ghost" onClick={handleDismiss} className="h-7 text-xs">
          Cancel
        </Button>
        <Button
          size="xs"
          disabled={launching || monitors.length === 0}
          onClick={() => void handleProject()}
          className="h-7 gap-1.5 bg-lime-600 px-3 text-xs font-semibold text-white hover:bg-lime-500"
        >
          <MonitorPlay className="size-3.5" />
          {launching
            ? "Launching..."
            : projectorOpen
            ? "Close Projector"
            : selectedMonitorIdx === 0
            ? "Project on This Screen"
            : `Project LIVE on Display ${selectedMonitorIdx + 1}`}
        </Button>
      </div>
    </div>
  )
}
