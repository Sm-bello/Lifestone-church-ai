import { create } from "zustand"
import { getVersion } from "@tauri-apps/api/app"
import { invoke } from "@tauri-apps/api/core"
import { listen } from "@tauri-apps/api/event"
import { toast } from "sonner"
import { compareVersions, normalizeVersion } from "@/lib/semver"
import {
  fetchBuildEdition,
  getCachedBuildEdition,
  type BuildEditionInfo,
} from "@/hooks/use-build-edition"
import type { ReleaseAsset, SmartUpdatePlan, UpdateInfo } from "@/types/update"

const GITHUB_API_LATEST =
  "https://api.github.com/repos/calvaryarmies/Lifestone-church-ai/releases/latest"
const STORAGE_KEY = "lifestone_latest_update"
const FALLBACK_VERSION = "1.3.10"

interface GitHubLatestReleaseWire {
  tag_name?: string
  name?: string
  body?: string
  published_at?: string
  html_url?: string
  assets?: Array<{
    name?: string
    browser_download_url?: string
    size?: number
  }>
}

export type SmartDownloadStatus =
  | "idle"
  | "downloading"
  | "ready-to-install"
  | "applying"
  | "paused"
  | "error"

interface SmartUpdateProgressEvent {
  version: string
  assetName: string
  downloadedBytes: number
  totalBytes: number
  percent: number
  status: "downloading" | "completed" | "cancelled" | "error"
  installerPath?: string | null
  error?: string | null
}

interface SmartUpdateDiskStateWire {
  status: "ready-to-install" | "paused" | "idle"
  installerPath: string | null
  downloadedBytes: number
}

async function probeSmartUpdateDiskState(
  smartPlan: SmartUpdatePlan | null,
  hasUpdate: boolean
): Promise<SmartUpdateDiskStateWire | null> {
  if (!hasUpdate || !smartPlan) return null
  try {
    const res = await invoke<SmartUpdateDiskStateWire>(
      "get_smart_update_disk_state",
      {
        assetName: smartPlan.asset.name,
        expectedSize: smartPlan.asset.size > 0 ? smartPlan.asset.size : null,
      }
    )
    if (res && typeof res === "object" && typeof res.status === "string") {
      return res
    }
  } catch {
    // Non-Tauri environment or unit test without Tauri runtime
  }
  return null
}

function buildDiskStatePatch(
  diskState: SmartUpdateDiskStateWire,
  smartPlan: SmartUpdatePlan
): Partial<UpdateState> {
  const planSize = smartPlan.asset.size
  if (diskState.status === "ready-to-install" && diskState.installerPath) {
    const bytes = diskState.downloadedBytes || planSize
    return {
      downloadStatus: "ready-to-install",
      readyInstallerPath: diskState.installerPath,
      downloadedBytes: bytes,
      totalBytes: planSize || bytes,
      downloadPercent: 100,
      downloadError: null,
    }
  }
  if (diskState.status === "paused" && diskState.downloadedBytes > 0) {
    const pct =
      planSize > 0
        ? Math.min(99.9, (diskState.downloadedBytes / planSize) * 100)
        : 0
    return {
      downloadStatus: "paused",
      readyInstallerPath: null,
      downloadedBytes: diskState.downloadedBytes,
      totalBytes: planSize,
      downloadPercent: pct,
      downloadError: null,
    }
  }
  return {
    downloadStatus: "idle",
    readyInstallerPath: null,
    downloadedBytes: 0,
    totalBytes: planSize,
    downloadPercent: 0,
    downloadError: null,
  }
}

export function formatMegabytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0.0 MB"
  const mb = bytes / (1024 * 1024)
  return `${mb >= 100 ? mb.toFixed(0) : mb.toFixed(1)} MB`
}

/**
 * Pure selector that chooses the optimal lightweight in-app update asset
 * based on the user's OS, edition (Standard vs Lite), and AI Model Vault readiness.
 */
export function selectSmartUpdateAsset(
  assets: ReleaseAsset[],
  edition: BuildEditionInfo
): SmartUpdatePlan | null {
  if (!Array.isArray(assets) || assets.length === 0) return null

  const isLiteSmartDeltaAsset = (a: ReleaseAsset) => {
    const lower = a.name.toLowerCase()
    return (
      lower.includes("lite") &&
      lower.includes("smart-update") &&
      lower.endsWith(".exe")
    )
  }

  const isLiteFullAsset = (a: ReleaseAsset) => {
    const lower = a.name.toLowerCase()
    return (
      lower.includes("lite") &&
      !lower.includes("smart-update") &&
      (lower.endsWith(".exe") || lower.endsWith(".msi"))
    )
  }

  const isStandardSmartDeltaAsset = (a: ReleaseAsset) => {
    const lower = a.name.toLowerCase()
    return (
      !lower.includes("lite") &&
      lower.includes("smart-update") &&
      lower.endsWith(".exe")
    )
  }

  const isFullWindowsAsset = (a: ReleaseAsset) => {
    const lower = a.name.toLowerCase()
    return (
      !lower.includes("lite") &&
      !lower.includes("smart-update") &&
      (lower.endsWith("setup.exe") || lower.endsWith(".exe"))
    )
  }

  if (edition.platform === "macos") {
    const isArmHint =
      typeof navigator !== "undefined" && /arm|apple/i.test(navigator.userAgent)
    const dmg =
      (isArmHint
        ? assets.find(
            (a) =>
              a.name.toLowerCase().includes("aarch64") &&
              a.name.toLowerCase().endsWith(".dmg")
          )
        : assets.find(
            (a) =>
              (a.name.toLowerCase().includes("x64") ||
                a.name.toLowerCase().includes("x86_64")) &&
              a.name.toLowerCase().endsWith(".dmg")
          )) ?? assets.find((a) => a.name.toLowerCase().endsWith(".dmg"))
    return dmg
      ? { kind: "full", asset: dmg, fullAsset: dmg, savedBytes: 0 }
      : null
  }

  if (edition.platform === "linux") {
    const linuxPkg =
      assets.find((a) => a.name.toLowerCase().endsWith(".deb")) ??
      assets.find((a) => a.name.toLowerCase().endsWith(".appimage"))
    return linuxPkg
      ? { kind: "full", asset: linuxPkg, fullAsset: linuxPkg, savedBytes: 0 }
      : null
  }

  const fullAsset = assets.find(isFullWindowsAsset) ?? null
  const liteFullAsset = assets.find(isLiteFullAsset) ?? null
  const liteSmartDeltaAsset = assets.find(isLiteSmartDeltaAsset) ?? null
  const standardSmartDeltaAsset = assets.find(isStandardSmartDeltaAsset) ?? null

  // 1. Lifestone Lite Edition -> strictly stay on Lite builds (never cross-upgrade to Standard!)
  if (edition.edition === "lite" || !edition.hasLocalWhisper) {
    if (edition.bibleVaultReady && liteSmartDeltaAsset) {
      const baseline = liteFullAsset ?? fullAsset
      const savedBytes = baseline
        ? Math.max(0, baseline.size - liteSmartDeltaAsset.size)
        : edition.bibleVaultSavedBytes ?? 0
      return {
        kind: "smart-delta",
        asset: liteSmartDeltaAsset,
        fullAsset: liteFullAsset,
        savedBytes,
      }
    }
    if (liteFullAsset) {
      const savedBytes = fullAsset
        ? Math.max(0, fullAsset.size - liteFullAsset.size)
        : 0
      return {
        kind: "lite",
        asset: liteFullAsset,
        fullAsset: liteFullAsset,
        savedBytes,
      }
    }
    return null
  }

  // 2. Standard Edition with local AI & Bible vaults preserved -> ~20-25 MB Smart Delta package!
  if (edition.aiVaultReady && edition.bibleVaultReady && standardSmartDeltaAsset) {
    const savedBytes = fullAsset
      ? Math.max(0, fullAsset.size - standardSmartDeltaAsset.size)
      : edition.aiVaultSavedBytes + (edition.bibleVaultSavedBytes ?? 0)
    return {
      kind: "smart-delta",
      asset: standardSmartDeltaAsset,
      fullAsset,
      savedBytes,
    }
  }

  // 3. Fallback to full Windows Standard setup
  if (fullAsset) {
    return {
      kind: "full",
      asset: fullAsset,
      fullAsset,
      savedBytes: 0,
    }
  }

  return null
}

interface UpdateState {
  currentVersion: string
  editionInfo: BuildEditionInfo
  latestRelease: UpdateInfo | null
  smartPlan: SmartUpdatePlan | null
  hasUpdate: boolean
  isChecking: boolean
  lastCheckedAt: number | null
  checkError: string | null
  isDialogOpen: boolean

  // Background Smart Update state
  downloadStatus: SmartDownloadStatus
  downloadedBytes: number
  totalBytes: number
  downloadPercent: number
  readyInstallerPath: string | null
  downloadError: string | null

  // Actions
  checkForUpdates: (silent?: boolean) => Promise<boolean>
  approveAndStartSmartDownload: () => Promise<void>
  pauseSmartDownload: () => Promise<void>
  installReadyUpdateNow: () => Promise<void>
  openDialog: () => void
  closeDialog: () => void
  init: () => Promise<void>
}

function loadCachedRelease(): UpdateInfo | null {
  try {
    if (typeof localStorage === "undefined") return null
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    return JSON.parse(raw) as UpdateInfo
  } catch {
    return null
  }
}

function saveCachedRelease(release: UpdateInfo | null) {
  try {
    if (typeof localStorage === "undefined") return
    if (release) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(release))
    } else {
      localStorage.removeItem(STORAGE_KEY)
    }
  } catch {
    // Ignore localStorage errors
  }
}

const initialCached = loadCachedRelease()
const initialEdition = getCachedBuildEdition()
const initialHasUpdate = initialCached
  ? compareVersions(initialCached.version, FALLBACK_VERSION) > 0
  : false
const initialPlan = initialCached
  ? selectSmartUpdateAsset(initialCached.assets, initialEdition)
  : null

let progressListenerAttached = false
let announcedVersionsThisSession = new Set<string>()

export const useUpdateStore = create<UpdateState>((set, get) => ({
  currentVersion: FALLBACK_VERSION,
  editionInfo: initialEdition,
  latestRelease: initialCached,
  smartPlan: initialPlan,
  hasUpdate: initialHasUpdate,
  isChecking: false,
  lastCheckedAt: null,
  checkError: null,
  isDialogOpen: false,

  downloadStatus: "idle",
  downloadedBytes: 0,
  totalBytes: initialPlan?.asset.size ?? 0,
  downloadPercent: 0,
  readyInstallerPath: null,
  downloadError: null,

  openDialog: () => {
    set({ isDialogOpen: true })
    const { hasUpdate, smartPlan, downloadStatus } = get()
    if (
      hasUpdate &&
      smartPlan &&
      downloadStatus !== "downloading" &&
      downloadStatus !== "applying"
    ) {
      void probeSmartUpdateDiskState(smartPlan, hasUpdate).then((diskState) => {
        if (!diskState) return
        const cur = get()
        if (
          cur.downloadStatus === "downloading" ||
          cur.downloadStatus === "applying" ||
          !cur.smartPlan
        ) {
          return
        }
        set(buildDiskStatePatch(diskState, cur.smartPlan))
      })
    }
  },
  closeDialog: () => set({ isDialogOpen: false }),

  init: async () => {
    let resolvedVersion = FALLBACK_VERSION
    try {
      resolvedVersion = await getVersion()
    } catch {
      // Fallback for non-tauri or test environments
    }

    const editionInfo = await fetchBuildEdition(true)
    const cached = get().latestRelease
    const hasUpdate = cached
      ? compareVersions(cached.version, resolvedVersion) > 0
      : false
    const smartPlan = cached
      ? selectSmartUpdateAsset(cached.assets, editionInfo)
      : null

    const diskState = await probeSmartUpdateDiskState(smartPlan, hasUpdate)
    const diskPatch =
      diskState && smartPlan ? buildDiskStatePatch(diskState, smartPlan) : {}

    set({
      currentVersion: resolvedVersion,
      editionInfo,
      hasUpdate,
      smartPlan,
      totalBytes: smartPlan?.asset.size ?? 0,
      ...diskPatch,
    })

    if (!progressListenerAttached && typeof window !== "undefined") {
      progressListenerAttached = true
      listen<SmartUpdateProgressEvent>("updater:download-progress", (ev) => {
        const p = ev.payload
        if (p.status === "downloading") {
          set({
            downloadStatus: "downloading",
            downloadedBytes: p.downloadedBytes,
            totalBytes: p.totalBytes || get().smartPlan?.asset.size || 0,
            downloadPercent: p.percent,
            downloadError: null,
          })
        } else if (p.status === "completed") {
          set({
            downloadStatus: "ready-to-install",
            downloadedBytes: p.downloadedBytes,
            totalBytes: p.totalBytes || p.downloadedBytes,
            downloadPercent: 100,
            readyInstallerPath: p.installerPath ?? null,
            downloadError: null,
          })
          toast.success(`Lifestone v${p.version} is downloaded & verified!`, {
            description:
              "Smart Update finished in the background. Click Install & Restart whenever your service is ready.",
            action: {
              label: "Install & Restart",
              onClick: () => {
                void get().installReadyUpdateNow()
              },
            },
            duration: 15000,
          })
        } else if (p.status === "cancelled") {
          set({
            downloadStatus: "paused",
            downloadedBytes: p.downloadedBytes,
            totalBytes: p.totalBytes,
            downloadPercent: p.percent,
          })
        } else if (p.status === "error") {
          set({
            downloadStatus: "error",
            downloadedBytes: p.downloadedBytes,
            totalBytes: p.totalBytes,
            downloadPercent: p.percent,
            downloadError: p.error ?? "Download interrupted",
          })
        }
      }).catch(() => {
        // non-Tauri test runner
      })
    }

    if (typeof window !== "undefined") {
      window.addEventListener("online", () => {
        void get().checkForUpdates(true)
      })

      setTimeout(() => {
        void get().checkForUpdates(true)
      }, 3500)
    }
  },

  checkForUpdates: async (silent = true) => {
    const { isChecking, currentVersion } = get()
    if (isChecking) return false

    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      set({
        checkError: "You appear to be offline. Connect to the internet and try again.",
      })
      return false
    }

    set({ isChecking: true, checkError: null })

    const editionInfo = await fetchBuildEdition(true)

    try {
      let data: GitHubLatestReleaseWire | null = null

      // Primary path (Desktop Tauri): native Rust reqwest client (0 CORS restrictions)
      try {
        const nativeRes = await invoke<GitHubLatestReleaseWire>("check_latest_release")
        if (nativeRes && typeof nativeRes === "object" && nativeRes.tag_name) {
          data = nativeRes
        }
      } catch {
        // Fall through to simple CORS fetch (for older binaries, web preview, or unit tests)
      }

      // Secondary path (Browser / fallback): strict CORS-simple GET (no Cache-Control/Pragma headers!)
      if (!data) {
        const controller =
          typeof AbortController !== "undefined" ? new AbortController() : null
        const timeoutId = controller
          ? setTimeout(() => controller.abort(), 15_000)
          : null

        try {
          const url = `${GITHUB_API_LATEST}?_t=${Date.now()}`
          const response = await fetch(url, {
            ...(controller ? { signal: controller.signal } : {}),
            headers: {
              Accept: "application/vnd.github+json",
            },
          })
          if (timeoutId) clearTimeout(timeoutId)

          if (response.ok) {
            data = (await response.json()) as GitHubLatestReleaseWire
          }
        } catch {
          if (timeoutId) clearTimeout(timeoutId)
        }
      }

      if (!data) {
        set({
          isChecking: false,
          editionInfo,
          checkError:
            "Could not reach GitHub Releases. Please check your internet connection and click Check for Updates.",
        })
        return false
      }

      const rawTag = data.tag_name || ""
      const version = normalizeVersion(rawTag)

      if (!version) {
        set({
          isChecking: false,
          editionInfo,
          checkError: "Received an invalid release response from GitHub.",
        })
        return false
      }

      const updateInfo: UpdateInfo = {
        version,
        title: data.name || `Lifestone v${version}`,
        notes: data.body || "",
        publishedAt: data.published_at || new Date().toISOString(),
        releaseUrl:
          data.html_url ||
          "https://github.com/calvaryarmies/Lifestone-church-ai/releases/latest",
        assets: Array.isArray(data.assets)
          ? data.assets.map((a) => ({
              name: String(a.name ?? ""),
              browser_download_url: String(a.browser_download_url ?? ""),
              size: Number(a.size ?? 0),
            }))
          : [],
      }

      const hasUpdate = compareVersions(version, currentVersion) > 0
      const smartPlan = selectSmartUpdateAsset(updateInfo.assets, editionInfo)

      saveCachedRelease(updateInfo)

      const prevState = get()
      const prevVersion = prevState.latestRelease?.version
      const resetDownloadState = prevVersion !== version
      const isActivelyTransferring =
        prevState.downloadStatus === "downloading" ||
        prevState.downloadStatus === "applying"

      const diskState = !isActivelyTransferring
        ? await probeSmartUpdateDiskState(smartPlan, hasUpdate)
        : null

      set((prev) => ({
        latestRelease: updateInfo,
        editionInfo,
        smartPlan,
        hasUpdate,
        isChecking: false,
        lastCheckedAt: Date.now(),
        checkError: null,
        ...(diskState && smartPlan
          ? buildDiskStatePatch(diskState, smartPlan)
          : resetDownloadState
            ? {
                downloadStatus: "idle" as const,
                downloadedBytes: 0,
                totalBytes: smartPlan?.asset.size ?? 0,
                downloadPercent: 0,
                readyInstallerPath: null,
                downloadError: null,
              }
            : {
                totalBytes: prev.totalBytes || smartPlan?.asset.size || 0,
              }),
      }))

      // Notify user politely once per session when a new build is detected (never auto-downloads without data permission!)
      if (hasUpdate && !announcedVersionsThisSession.has(version)) {
        announcedVersionsThisSession.add(version)
        const alreadyReady = get().downloadStatus === "ready-to-install"
        const sizeLabel = smartPlan
          ? formatMegabytes(smartPlan.asset.size)
          : null
        const desc = alreadyReady
          ? editionInfo.platform === "macos"
            ? `Lifestone v${version} (.dmg) is downloaded & verified. Click to open it and drag Lifestone into Applications.`
            : editionInfo.platform === "linux"
              ? `Lifestone v${version} is downloaded & verified. Click to open the installer package.`
              : `Lifestone v${version} is already downloaded & verified on your PC. Click to open Windows Setup whenever you're ready.`
          : smartPlan?.kind === "smart-delta"
            ? `Smart In-App Update available (${sizeLabel} — saves ${formatMegabytes(smartPlan.savedBytes)} by keeping your existing AI engine). Click to review & approve data usage.`
            : sizeLabel
              ? `New build ready (${sizeLabel}). Click to review & approve in-app update.`
              : "A new Lifestone build is available. Click to view release notes."
        if (silent) {
          toast(
            alreadyReady
              ? `✅ Lifestone v${version} Ready to Install!`
              : `🚀 New Lifestone Build in Town (v${version})!`,
            {
              description: desc,
              action: {
                label: alreadyReady ? "Install Now" : "Review Update",
                onClick: () => get().openDialog(),
              },
              duration: 12000,
            }
          )
        }
      }

      return hasUpdate
    } catch {
      set({
        isChecking: false,
        editionInfo,
        checkError:
          "Could not reach GitHub Releases. Please check your internet connection and click Check for Updates.",
      })
      return false
    }
  },

  approveAndStartSmartDownload: async () => {
    const { latestRelease, smartPlan, downloadStatus } = get()
    if (!latestRelease || !smartPlan) return
    if (downloadStatus === "downloading" || downloadStatus === "applying") return

    set({
      downloadStatus: "downloading",
      totalBytes: smartPlan.asset.size,
      downloadError: null,
    })

    try {
      const installerPath = await invoke<string>("start_smart_update_download", {
        version: latestRelease.version,
        assetName: smartPlan.asset.name,
        downloadUrl: smartPlan.asset.browser_download_url,
        expectedSize: smartPlan.asset.size > 0 ? smartPlan.asset.size : null,
      })
      set({
        downloadStatus: "ready-to-install",
        downloadedBytes: smartPlan.asset.size,
        totalBytes: smartPlan.asset.size,
        downloadPercent: 100,
        readyInstallerPath: installerPath,
        downloadError: null,
      })
    } catch (err) {
      const msg = String(err)
      if (msg.toLowerCase().includes("paused") || msg.toLowerCase().includes("cancelled")) {
        set({ downloadStatus: "paused" })
      } else {
        set({
          downloadStatus: "error",
          downloadError: msg,
        })
      }
    }
  },

  pauseSmartDownload: async () => {
    try {
      await invoke("cancel_smart_update_download")
    } catch {
      // ignore
    }
  },

  installReadyUpdateNow: async () => {
    const { readyInstallerPath } = get()
    if (!readyInstallerPath) return
    set({ downloadStatus: "applying", downloadError: null })
    try {
      await invoke("apply_smart_update", {
        installerPath: readyInstallerPath,
      })
      setTimeout(() => {
        if (get().downloadStatus === "applying") {
          set({ downloadStatus: "ready-to-install" })
        }
      }, 2000)
    } catch (err) {
      const msg = String(err)
      set({
        downloadStatus: "error",
        downloadError: msg,
      })
      toast.error("Could not launch update installer", { description: msg })
    }
  },
}))
