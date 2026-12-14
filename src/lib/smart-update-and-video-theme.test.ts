import { describe, expect, it, vi } from "vitest"
import {
  formatMegabytes,
  selectSmartUpdateAsset,
} from "@/stores/update-store"
import { extractThemeVideoFileName } from "@/lib/theme-video-pool"
import { renderVerse } from "@/lib/verse-renderer"
import type { BroadcastTheme, ReleaseAsset } from "@/types"
import type { BuildEditionInfo } from "@/hooks/use-build-edition"

const SAMPLE_ASSETS: ReleaseAsset[] = [
  {
    name: "Lifestone_1.3.1_x64-setup.exe",
    browser_download_url:
      "https://github.com/calvaryarmies/Lifestone-church-ai/releases/download/v1.3.1/Lifestone_1.3.1_x64-setup.exe",
    size: 332_398_592, // ~317.0 MB
  },
  {
    name: "Lifestone.Lite_1.3.1_x64-setup.exe",
    browser_download_url:
      "https://github.com/calvaryarmies/Lifestone-church-ai/releases/download/v1.3.1/Lifestone.Lite_1.3.1_x64-setup.exe",
    size: 49_283_072, // ~47.0 MB
  },
  {
    name: "Lifestone.Lite_1.3.1_x64-smart-update.exe",
    browser_download_url:
      "https://github.com/calvaryarmies/Lifestone-church-ai/releases/download/v1.3.1/Lifestone.Lite_1.3.1_x64-smart-update.exe",
    size: 18_874_368, // ~18.0 MB
  },
  {
    name: "Lifestone_1.3.1_x64-smart-update.exe",
    browser_download_url:
      "https://github.com/calvaryarmies/Lifestone-church-ai/releases/download/v1.3.1/Lifestone_1.3.1_x64-smart-update.exe",
    size: 23_068_672, // ~22.0 MB
  },
  {
    name: "Lifestone_1.3.1_aarch64.dmg",
    browser_download_url:
      "https://github.com/calvaryarmies/Lifestone-church-ai/releases/download/v1.3.1/Lifestone_1.3.1_aarch64.dmg",
    size: 318_000_000,
  },
  {
    name: "Lifestone_1.3.1_amd64.deb",
    browser_download_url:
      "https://github.com/calvaryarmies/Lifestone-church-ai/releases/download/v1.3.1/Lifestone_1.3.1_amd64.deb",
    size: 315_000_000,
  },
]

describe("Smart In-App Delta Updater asset selection & MB data permission", () => {
  it("picks the ~22 MB Standard Smart Delta package on Windows only when BOTH AI and Bible vaults are ready", () => {
    const edition: BuildEditionInfo = {
      edition: "standard",
      hasLocalWhisper: true,
      hasLocalOnnx: true,
      appVersion: "1.3.1",
      platform: "windows",
      aiVaultReady: true,
      aiVaultSavedBytes: 307_000_000,
      bibleVaultReady: true,
      bibleVaultSavedBytes: 111_693_824,
    }

    const plan = selectSmartUpdateAsset(SAMPLE_ASSETS, edition)
    expect(plan).not.toBeNull()
    expect(plan?.kind).toBe("smart-delta")
    expect(plan?.asset.name).toBe("Lifestone_1.3.1_x64-smart-update.exe")
    expect(formatMegabytes(plan!.asset.size)).toBe("22.0 MB")
    expect(plan!.savedBytes).toBe(332_398_592 - 23_068_672)
  })

  it("falls back to full Standard installer (never Lite or smart-update) when either AI or Bible vault is not ready", () => {
    const edition: BuildEditionInfo = {
      edition: "standard",
      hasLocalWhisper: true,
      hasLocalOnnx: true,
      appVersion: "1.3.0",
      platform: "windows",
      aiVaultReady: true,
      aiVaultSavedBytes: 307_000_000,
      bibleVaultReady: false,
      bibleVaultSavedBytes: 0,
    }

    const plan = selectSmartUpdateAsset(SAMPLE_ASSETS, edition)
    expect(plan).not.toBeNull()
    expect(plan?.kind).toBe("full")
    expect(plan?.asset.name).toBe("Lifestone_1.3.1_x64-setup.exe")
  })

  it("picks the ~18 MB Lite Smart Delta package on Lite Windows when Bible vault is ready (never crosses to Standard)", () => {
    const edition: BuildEditionInfo = {
      edition: "lite",
      hasLocalWhisper: false,
      hasLocalOnnx: false,
      appVersion: "1.3.1",
      platform: "windows",
      aiVaultReady: false,
      aiVaultSavedBytes: 0,
      bibleVaultReady: true,
      bibleVaultSavedBytes: 111_693_824,
    }

    const plan = selectSmartUpdateAsset(SAMPLE_ASSETS, edition)
    expect(plan).not.toBeNull()
    expect(plan?.kind).toBe("smart-delta")
    expect(plan?.asset.name).toBe("Lifestone.Lite_1.3.1_x64-smart-update.exe")
    expect(formatMegabytes(plan!.asset.size)).toBe("18.0 MB")
  })

  it("falls back strictly to full Lifestone Lite installer when Bible vault is not ready (never crosses to Standard)", () => {
    const edition: BuildEditionInfo = {
      edition: "lite",
      hasLocalWhisper: false,
      hasLocalOnnx: false,
      appVersion: "1.3.0",
      platform: "windows",
      aiVaultReady: false,
      aiVaultSavedBytes: 0,
      bibleVaultReady: false,
      bibleVaultSavedBytes: 0,
    }

    const plan = selectSmartUpdateAsset(SAMPLE_ASSETS, edition)
    expect(plan).not.toBeNull()
    expect(plan?.kind).toBe("lite")
    expect(plan?.asset.name).toBe("Lifestone.Lite_1.3.1_x64-setup.exe")
    expect(formatMegabytes(plan!.asset.size)).toBe("47.0 MB")
  })

  it("picks macOS .dmg and Linux .deb appropriately", () => {
    const macPlan = selectSmartUpdateAsset(SAMPLE_ASSETS, {
      edition: "standard",
      hasLocalWhisper: true,
      hasLocalOnnx: true,
      appVersion: "1.3.1",
      platform: "macos",
      aiVaultReady: true,
      aiVaultSavedBytes: 0,
      bibleVaultReady: true,
    })
    expect(macPlan?.asset.name).toBe("Lifestone_1.3.1_aarch64.dmg")

    const linuxPlan = selectSmartUpdateAsset(SAMPLE_ASSETS, {
      edition: "standard",
      hasLocalWhisper: true,
      hasLocalOnnx: true,
      appVersion: "1.3.1",
      platform: "linux",
      aiVaultReady: true,
      aiVaultSavedBytes: 0,
      bibleVaultReady: true,
    })
    expect(linuxPlan?.asset.name).toBe("Lifestone_1.3.1_amd64.deb")
  })
})

describe("Theme Designer Motion Video Background rendering & Scripture overlay", () => {
  it("extracts clean filename from imported AppData theme_media path", () => {
    expect(
      extractThemeVideoFileName(
        "C:\\Users\\Church\\AppData\\Roaming\\com.lifestone.church\\theme_media\\golden-worship-clouds-1796759123456.mp4"
      )
    ).toBe("golden-worship-clouds.mp4")
  })

  it("renders uncropped contain video with ambient backdrop, dimming scrim, and Scripture text overlaid on top", () => {
    const drawImageCalls: Array<{ x: number; y: number; w: number; h: number; filter: string }> = []
    const fillTextCalls: string[] = []
    const fillRectCalls: Array<{ fillStyle: string }> = []

    const mockCtx = {
      filter: "none",
      fillStyle: "#000000",
      strokeStyle: "#000000",
      globalAlpha: 1,
      font: "",
      direction: "ltr",
      textAlign: "center",
      textBaseline: "top",
      lineWidth: 1,
      shadowColor: "transparent",
      shadowBlur: 0,
      shadowOffsetX: 0,
      shadowOffsetY: 0,
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      arcTo: vi.fn(),
      closePath: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      strokeText: vi.fn(),
      clearRect: vi.fn(),
      measureText: (txt: string) => ({ width: txt.length * 14 }),
      fillRect: vi.fn(function (this: { fillStyle: string }) {
        fillRectCalls.push({ fillStyle: String(this.fillStyle) })
      }),
      drawImage: vi.fn(function (
        this: { filter: string },
        _src: unknown,
        x: number,
        y: number,
        w: number,
        h: number
      ) {
        drawImageCalls.push({ x, y, w, h, filter: this.filter })
      }),
      fillText: vi.fn((txt: string) => {
        fillTextCalls.push(txt)
      }),
    } as unknown as CanvasRenderingContext2D

    // 4:3 worship video (1440x1080) inside a 16:9 (1920x1080) broadcast theme
    const mockVideo = {
      readyState: 4,
      videoWidth: 1440,
      videoHeight: 1080,
    } as unknown as HTMLVideoElement

    const videoTheme: BroadcastTheme = {
      id: "video-worship-1",
      name: "Motion Worship Loop",
      builtin: false,
      pinned: false,
      createdAt: 1,
      updatedAt: 1,
      resolution: { width: 1920, height: 1080 },
      background: {
        type: "video",
        color: "#000000",
        gradient: null,
        image: null,
        video: {
          url: "C:\\theme_media\\worship-loop.mp4",
          fit: "contain",
          blur: 0,
          brightness: 62,
          tint: "#00000059",
          loop: true,
          muted: true,
        },
      },
      textBox: {
        enabled: false,
        color: "#000000",
        opacity: 0.5,
        borderRadius: 12,
        padding: 24,
      },
      verseText: {
        fontFamily: "Georgia",
        fontSize: 48,
        fontWeight: 400,
        color: "#ffffff",
        lineHeight: 1.4,
        letterSpacing: 0,
        shadow: { color: "#000000b3", blur: 10, x: 0, y: 3 },
        outline: null,
      },
      verseNumbers: {
        visible: true,
        fontSize: 32,
        color: "#d4a843",
        superscript: true,
      },
      reference: {
        fontFamily: "Inter",
        fontSize: 28,
        fontWeight: 600,
        color: "#d4a843",
        uppercase: true,
        letterSpacing: 2,
        position: "above",
      },
      layout: {
        anchor: "center",
        offsetX: 0,
        offsetY: 0,
        padding: { top: 80, right: 120, bottom: 80, left: 120 },
        textAlign: "center",
        backgroundWidth: 1920,
        backgroundHeight: 1080,
        textAreaWidth: 1500,
        textAreaHeight: 700,
      },
      transition: {
        type: "fade",
        duration: 300,
        easing: "ease-in-out",
        direction: "up",
      },
    }

    const metrics = renderVerse(
      mockCtx,
      videoTheme,
      {
        reference: "Psalm 23:1 (KJV)",
        segments: [{ verseNumber: 1, text: "The LORD is my shepherd; I shall not want." }],
      },
      { videoElement: mockVideo }
    )

    expect(metrics).not.toBeNull()
    // 1st drawImage = ambient blurred 16:9 edge fill; 2nd drawImage = centered 1440x1080 uncropped video
    expect(drawImageCalls.length).toBe(2)
    expect(drawImageCalls[0].filter).toContain("blur(")
    expect(drawImageCalls[1].w).toBeCloseTo(1440, 1)
    expect(drawImageCalls[1].h).toBeCloseTo(1080, 1)
    expect(drawImageCalls[1].x).toBeCloseTo(240, 1) // centered (1920 - 1440) / 2, zero cut-off!

    // Hardware-fast brightness dimming + dark scrim tint applied over video
    expect(fillRectCalls.some((c) => c.fillStyle === "rgba(0, 0, 0, 0.38)")).toBe(true)
    expect(fillRectCalls.some((c) => c.fillStyle === "#00000059")).toBe(true)

    // Scripture reference & verse text overlaid right on top of the dimmed video!
    expect(fillTextCalls.some((t) => t.includes("PSALM 23:1"))).toBe(true)
    expect(fillTextCalls.some((t) => t.includes("shepherd"))).toBe(true)
  })
})
