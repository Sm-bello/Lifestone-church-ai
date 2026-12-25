import { useState } from "react"
import { openExternalUrl } from "@/lib/open-external"
import {
  SparklesIcon,
  CheckCircle2Icon,
  RefreshCwIcon,
  DownloadIcon,
  ExternalLinkIcon,
  InfoIcon,
  GraduationCapIcon,
  ShieldCheckIcon,
  PauseCircleIcon,
  RocketIcon,
  ZapIcon,
} from "lucide-react"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { ReleaseNotesView } from "@/components/release-notes-view"
import { useUpdateStore } from "@/stores"
import { formatMegabytes } from "@/stores/update-store"
import { useTutorialStore } from "@/stores/tutorial-store"

export function UpdateDialog() {
  const isDialogOpen = useUpdateStore((s) => s.isDialogOpen)
  const closeDialog = useUpdateStore((s) => s.closeDialog)
  const currentVersion = useUpdateStore((s) => s.currentVersion)
  const editionInfo = useUpdateStore((s) => s.editionInfo)
  const latestRelease = useUpdateStore((s) => s.latestRelease)
  const smartPlan = useUpdateStore((s) => s.smartPlan)
  const hasUpdate = useUpdateStore((s) => s.hasUpdate)
  const isChecking = useUpdateStore((s) => s.isChecking)
  const lastCheckedAt = useUpdateStore((s) => s.lastCheckedAt)
  const checkError = useUpdateStore((s) => s.checkError)
  const checkForUpdates = useUpdateStore((s) => s.checkForUpdates)

  const downloadStatus = useUpdateStore((s) => s.downloadStatus)
  const downloadedBytes = useUpdateStore((s) => s.downloadedBytes)
  const totalBytes = useUpdateStore((s) => s.totalBytes)
  const downloadPercent = useUpdateStore((s) => s.downloadPercent)
  const downloadError = useUpdateStore((s) => s.downloadError)
  const approveAndStartSmartDownload = useUpdateStore(
    (s) => s.approveAndStartSmartDownload
  )
  const pauseSmartDownload = useUpdateStore((s) => s.pauseSmartDownload)
  const installReadyUpdateNow = useUpdateStore((s) => s.installReadyUpdateNow)

  const [feedback, setFeedback] = useState<string | null>(null)

  const handleOpenRelease = async () => {
    const targetUrl =
      latestRelease?.releaseUrl ||
      "https://github.com/calvaryarmies/Lifestone-church-ai/releases/latest"
    await openExternalUrl(targetUrl)
  }

  const handleManualCheck = async () => {
    setFeedback(null)
    const update = await checkForUpdates(false)
    if (!update && !useUpdateStore.getState().checkError) {
      setFeedback("You're on the latest version!")
      setTimeout(() => setFeedback(null), 3000)
    }
  }

  const planSizeLabel = smartPlan ? formatMegabytes(smartPlan.asset.size) : null
  const savedSizeLabel =
    smartPlan && smartPlan.savedBytes > 0
      ? formatMegabytes(smartPlan.savedBytes)
      : null
  const remainingBytes =
    smartPlan && downloadedBytes > 0
      ? Math.max(0, smartPlan.asset.size - downloadedBytes)
      : smartPlan?.asset.size ?? 0

  return (
    <Dialog open={isDialogOpen} onOpenChange={(open) => !open && closeDialog()}>
      <DialogContent className="sm:max-w-lg w-[92vw]">
        <DialogHeader>
          <div className="flex items-center gap-2.5">
            <div className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
              {hasUpdate ? (
                <SparklesIcon className="size-4 text-rose-500" />
              ) : (
                <CheckCircle2Icon className="size-4 text-emerald-500" />
              )}
            </div>
            <div>
              <DialogTitle className="text-base font-semibold">
                {hasUpdate
                  ? "Smart In-App Update Available"
                  : "Notifications & Updates"}
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground">
                Installed: v{currentVersion} (
                {editionInfo.edition === "lite"
                  ? "Lite Edition"
                  : "Standard GPU Edition"}
                )
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {hasUpdate && latestRelease ? (
          <div className="space-y-4 pt-1">
            {/* Version announcement banner */}
            <div className="space-y-1.5 rounded-lg border border-rose-500/30 bg-rose-500/5 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                  <span className="size-2 animate-pulse rounded-full bg-rose-500" />
                  {latestRelease.title}
                </span>
                <Badge
                  variant="outline"
                  className="border-rose-500/40 font-mono text-[0.65rem] text-rose-400"
                >
                  v{latestRelease.version}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                Upgrade directly inside Lifestone in the background while keeping
                your existing Bible translations, themes, sessions, and local AI
                models intact.
              </p>
            </div>

            {/* Smart Update Explicit Data Permission & Progress Box */}
            {smartPlan ? (
              <div className="space-y-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <ZapIcon className="size-3.5 text-emerald-400" />
                    <span className="text-xs font-semibold text-foreground">
                      {smartPlan.kind === "smart-delta"
                        ? editionInfo.edition === "lite"
                          ? "Lite Smart Delta Update (Keeps Local Bibles)"
                          : "Smart Delta Package (Keeps AI & Bible Data)"
                        : smartPlan.kind === "lite"
                          ? "Lifestone Lite Full Update"
                          : "Verified In-App Installer"}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Badge className="bg-emerald-600/90 font-mono text-[0.65rem] text-white hover:bg-emerald-600">
                      {planSizeLabel}
                    </Badge>
                    {savedSizeLabel && (
                      <Badge
                        variant="outline"
                        className="border-emerald-500/40 text-[0.62rem] text-emerald-300"
                      >
                        Saves {savedSizeLabel}
                      </Badge>
                    )}
                  </div>
                </div>

                {downloadStatus === "idle" && (
                  <div className="space-y-2.5">
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      <strong className="text-foreground">Data Permission:</strong>{" "}
                      Allow Lifestone to use{" "}
                      <strong className="text-emerald-300">{planSizeLabel}</strong>{" "}
                      of internet data to download{" "}
                      <strong>v{latestRelease.version}</strong> in the background?
                      {smartPlan.kind === "smart-delta" &&
                        (editionInfo.edition === "lite"
                          ? " Your existing offline Bible library stays vaulted on your PC so you don't re-download the full Lite setup."
                          : " Your existing AI models & Bible library stay vaulted on your PC so you don't re-download 317+ MB.")}
                    </p>
                    <Button
                      size="sm"
                      onClick={() => void approveAndStartSmartDownload()}
                      className="w-full gap-2 bg-emerald-600 text-xs font-semibold text-white hover:bg-emerald-500"
                    >
                      <ShieldCheckIcon className="size-3.5" />
                      Approve {planSizeLabel} &amp; Update in Background
                    </Button>
                  </div>
                )}

                {downloadStatus === "downloading" && (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-emerald-300">
                        Downloading in background…
                      </span>
                      <span className="font-mono text-[0.68rem] text-muted-foreground">
                        {formatMegabytes(downloadedBytes)} /{" "}
                        {formatMegabytes(totalBytes || smartPlan.asset.size)} (
                        {Math.round(downloadPercent)}%)
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-background/80">
                      <div
                        className="h-full rounded-full bg-emerald-500 transition-all duration-200"
                        style={{
                          width: `${Math.max(3, Math.min(100, downloadPercent))}%`,
                        }}
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <span className="text-[0.65rem] text-muted-foreground">
                        You can close this window and keep projecting while it
                        finishes.
                      </span>
                      <Button
                        variant="outline"
                        size="xs"
                        onClick={() => void pauseSmartDownload()}
                        className="gap-1 text-[0.65rem]"
                      >
                        <PauseCircleIcon className="size-3" />
                        Pause
                      </Button>
                    </div>
                  </div>
                )}

                {(downloadStatus === "paused" || downloadStatus === "error") && (
                  <div className="space-y-2.5">
                    <p className="text-xs text-amber-300">
                      {downloadStatus === "paused"
                        ? `Download paused at ${formatMegabytes(downloadedBytes)}. Progress is saved — resume using the remaining ${formatMegabytes(remainingBytes)}.`
                        : downloadError || "Download interrupted."}
                    </p>
                    <Button
                      size="sm"
                      onClick={() => void approveAndStartSmartDownload()}
                      className="w-full gap-2 bg-emerald-600 text-xs font-semibold text-white hover:bg-emerald-500"
                    >
                      <DownloadIcon className="size-3.5" />
                      Resume Update ({formatMegabytes(remainingBytes)} remaining)
                    </Button>
                  </div>
                )}

                {(downloadStatus === "ready-to-install" ||
                  downloadStatus === "applying") && (
                  <div className="space-y-2.5">
                    <div className="flex items-center gap-2 text-xs font-medium text-emerald-300">
                      <CheckCircle2Icon className="size-4 shrink-0 text-emerald-400" />
                      <span>
                        {editionInfo.platform === "macos"
                          ? `Update verified & ready on disk! Click below to open the macOS disk image (.dmg) for v${latestRelease.version} and drag Lifestone into Applications (your Bible packs, themes & sessions stay intact).`
                          : editionInfo.platform === "linux"
                            ? `Update verified & ready on disk! Click below to open the Linux package for v${latestRelease.version}.`
                            : `Update verified & ready on disk! Click below to close Lifestone and open the Windows Setup Wizard for v${latestRelease.version}.`}
                      </span>
                    </div>
                    <Button
                      size="sm"
                      disabled={downloadStatus === "applying"}
                      onClick={() => void installReadyUpdateNow()}
                      className="w-full gap-2 bg-emerald-600 text-xs font-semibold text-white hover:bg-emerald-500"
                    >
                      <RocketIcon className="size-3.5" />
                      {downloadStatus === "applying"
                        ? editionInfo.platform === "macos"
                          ? "Opening macOS Disk Image…"
                          : editionInfo.platform === "linux"
                            ? "Opening Linux Package…"
                            : "Opening Windows Setup Wizard…"
                        : editionInfo.platform === "macos"
                          ? `Open v${latestRelease.version} Disk Image (.dmg)`
                          : editionInfo.platform === "linux"
                            ? `Open v${latestRelease.version} Linux Package`
                            : `Install v${latestRelease.version} & Open Windows Setup`}
                    </Button>
                  </div>
                )}
              </div>
            ) : null}

            {/* Release notes scrollbox */}
            {latestRelease.notes && (
              <div className="space-y-1.5">
                <div className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
                  <InfoIcon className="size-3.5" />
                  <span>What&apos;s New in this Release:</span>
                </div>
                <div className="custom-scroll h-40 w-full overflow-y-auto rounded-md border border-border bg-muted/20 p-3.5">
                  <ReleaseNotesView notes={latestRelease.notes} />
                </div>
              </div>
            )}

            {/* Actions */}
            <div className="flex items-center justify-between gap-2 pt-1">
              <Button
                variant="outline"
                size="sm"
                onClick={handleManualCheck}
                disabled={isChecking || downloadStatus === "downloading"}
                className="gap-1.5 text-xs"
              >
                <RefreshCwIcon
                  className={`size-3.5 ${isChecking ? "animate-spin" : ""}`}
                />
                {isChecking ? "Checking..." : "Re-check"}
              </Button>

              <div className="flex items-center gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleOpenRelease}
                  className="gap-1 text-xs text-muted-foreground hover:text-foreground"
                >
                  <span>Full Website Installer</span>
                  <ExternalLinkIcon className="size-3 opacity-70" />
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={closeDialog}
                  className="text-xs"
                >
                  {downloadStatus === "downloading"
                    ? "Run in Background"
                    : "Close"}
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-4 pt-2">
            {/* Feature Spotlight Card for v1.3.10 */}
            <div className="space-y-2.5 rounded-xl border border-cyan-500/30 bg-cyan-500/5 p-4 text-left">
              <div className="flex items-center gap-2">
                <span className="flex size-2 animate-pulse rounded-full bg-cyan-400" />
                <span className="text-xs font-semibold uppercase tracking-wider text-cyan-400">
                  What&apos;s New in v1.3.10 • Full macOS Parity &amp; Cross-Platform Polish
                </span>
              </div>
              <h4 className="text-sm font-semibold text-foreground">
                Every Lifestone Feature Now Live &amp; Tuned for macOS, Windows &amp; Linux
              </h4>
              <ul className="space-y-2 pt-1 text-xs text-muted-foreground">
                <li className="flex items-start gap-2">
                  <span className="text-emerald-400">🍎</span>
                  <span>
                    <strong>Full macOS Apple Silicon Build &amp; Permissions:</strong>{" "}
                    Fresh macOS `.dmg` with World Mode, Audio Mode, Motion Video Themes,
                    Desktop Sessions, 3-Step Search, About the Developer, plus native
                    Microphone, Local Network (NDI/OSC), and system NDI library detection.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-amber-400">🖥️</span>
                  <span>
                    <strong>OS-Aware HDMI, Audio &amp; Updater Guidance:</strong>{" "}
                    Tailored macOS instructions for Extended Display projection, HDMI
                    Sound Output routing, and `.dmg` in-app updates alongside Windows
                    Add/Re-install Smart Updates.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-cyan-400">📖</span>
                  <span>
                    <strong>About the Developer &amp; Support Hub:</strong> Includes the
                    full story, tap-to-zoom portrait, and optional Selar + USD/GBP/EUR/NGN
                    support details from v1.3.9.
                  </span>
                </li>
              </ul>
              <div className="pt-2">
                <Button
                  size="sm"
                  variant="outline"
                  className="w-full cursor-pointer gap-2 border-cyan-500/40 text-xs text-cyan-300 hover:bg-cyan-500/10"
                  onClick={() => {
                    closeDialog()
                    useTutorialStore.getState().startTutorial()
                  }}
                >
                  <GraduationCapIcon className="size-3.5" />
                  Start Interactive Tutorial Guide
                </Button>
              </div>
            </div>

            {checkError ? (
              <div className="space-y-1 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-center">
                <p className="text-xs font-medium text-amber-300">{checkError}</p>
                {lastCheckedAt && (
                  <p className="text-[0.65rem] text-muted-foreground/70">
                    Last successful check: {new Date(lastCheckedAt).toLocaleTimeString()}
                  </p>
                )}
              </div>
            ) : (
              <div className="space-y-1 rounded-lg border border-border bg-muted/20 p-3 text-center">
                <p className="text-xs text-muted-foreground">
                  You are currently running the latest official release:{" "}
                  <strong>v{currentVersion}</strong>
                </p>
                {lastCheckedAt && (
                  <p className="text-[0.65rem] text-muted-foreground/70">
                    Last checked: {new Date(lastCheckedAt).toLocaleTimeString()}
                  </p>
                )}
              </div>
            )}

            {feedback && (
              <div className="text-center text-xs text-emerald-400">
                {feedback}
              </div>
            )}

            <div className="flex items-center justify-between gap-2 pt-1">
              <Button
                variant="outline"
                size="sm"
                onClick={handleManualCheck}
                disabled={isChecking}
                className="gap-1.5 text-xs"
              >
                <RefreshCwIcon
                  className={`size-3.5 ${isChecking ? "animate-spin" : ""}`}
                />
                {isChecking ? "Checking GitHub..." : "Check for Updates"}
              </Button>
              <Button
                variant="default"
                size="sm"
                onClick={closeDialog}
                className="text-xs"
              >
                Dismiss
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
