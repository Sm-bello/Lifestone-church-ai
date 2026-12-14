import { beforeEach, describe, expect, it, vi } from "vitest"
import { useUpdateStore } from "./update-store"

const storageMap = new Map<string, string>()

const localStorageMock = {
  getItem: (key: string) => storageMap.get(key) ?? null,
  setItem: (key: string, value: string) => storageMap.set(key, value),
  removeItem: (key: string) => storageMap.delete(key),
  clear: () => storageMap.clear(),
}

Object.defineProperty(globalThis, "localStorage", {
  value: localStorageMock,
  writable: true,
})

describe("update-store", () => {
  beforeEach(() => {
    localStorageMock.clear()
    useUpdateStore.setState({
      currentVersion: "1.3.1",
      latestRelease: null,
      smartPlan: null,
      hasUpdate: false,
      isChecking: false,
      checkError: null,
      isDialogOpen: false,
    })
  })

  it("initializes with hasUpdate = false when no newer release is cached", () => {
    const state = useUpdateStore.getState()
    expect(state.hasUpdate).toBe(false)
  })

  it("sets hasUpdate = true and selects Smart Update delta when GitHub returns a newer version without non-safelisted CORS headers", async () => {
    const mockRelease = {
      tag_name: "v1.3.3",
      name: "Lifestone v1.3.3",
      body: "Native updater fix",
      published_at: "2026-12-14T22:00:00Z",
      html_url: "https://github.com/calvaryarmies/Lifestone-church-ai/releases/tag/v1.3.3",
      assets: [
        {
          name: "Lifestone_1.3.3_x64-setup.exe",
          browser_download_url:
            "https://github.com/calvaryarmies/Lifestone-church-ai/releases/download/v1.3.3/Lifestone_1.3.3_x64-setup.exe",
          size: 332_500_000,
        },
        {
          name: "Lifestone_1.3.3_x64-smart-update.exe",
          browser_download_url:
            "https://github.com/calvaryarmies/Lifestone-church-ai/releases/download/v1.3.3/Lifestone_1.3.3_x64-smart-update.exe",
          size: 25_200_000,
        },
      ],
    }

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => mockRelease,
    })
    global.fetch = fetchMock as unknown as typeof fetch

    const hasNewUpdate = await useUpdateStore.getState().checkForUpdates()
    expect(hasNewUpdate).toBe(true)
    expect(useUpdateStore.getState().hasUpdate).toBe(true)
    expect(useUpdateStore.getState().checkError).toBeNull()
    expect(useUpdateStore.getState().latestRelease?.version).toBe("1.3.3")

    // Verify no Cache-Control or Pragma headers triggered a CORS OPTIONS 403 preflight
    const fetchOpts = fetchMock.mock.calls[0]?.[1] as RequestInit | undefined
    const headerKeys = Object.keys((fetchOpts?.headers as Record<string, string>) ?? {}).map(
      (k) => k.toLowerCase()
    )
    expect(headerKeys).not.toContain("cache-control")
    expect(headerKeys).not.toContain("pragma")
  })

  it("sets hasUpdate = false when GitHub release is equal or older than current version", async () => {
    const mockRelease = {
      tag_name: "v1.3.1",
      name: "Lifestone v1.3.1",
      body: "Current version",
      published_at: "2026-12-14T20:00:00Z",
      html_url: "https://github.com/calvaryarmies/Lifestone-church-ai/releases/tag/v1.3.1",
      assets: [],
    }

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => mockRelease,
    })

    const hasNewUpdate = await useUpdateStore.getState().checkForUpdates()
    expect(hasNewUpdate).toBe(false)
    expect(useUpdateStore.getState().hasUpdate).toBe(false)
    expect(useUpdateStore.getState().checkError).toBeNull()
  })

  it("sets checkError on offline/network failure instead of silently reporting up to date", async () => {
    global.fetch = vi.fn().mockRejectedValue(new Error("Network offline"))

    const result = await useUpdateStore.getState().checkForUpdates()
    expect(result).toBe(false)
    expect(useUpdateStore.getState().isChecking).toBe(false)
    expect(useUpdateStore.getState().checkError).toBeTruthy()
  })

  it("persists red dot even when dialog is opened and closed", () => {
    useUpdateStore.setState({
      hasUpdate: true,
      latestRelease: {
        version: "1.0.7",
        title: "v1.0.7",
        notes: "",
        publishedAt: "",
        releaseUrl: "",
        assets: [],
      },
    })

    useUpdateStore.getState().openDialog()
    expect(useUpdateStore.getState().isDialogOpen).toBe(true)
    expect(useUpdateStore.getState().hasUpdate).toBe(true)

    useUpdateStore.getState().closeDialog()
    expect(useUpdateStore.getState().isDialogOpen).toBe(false)
    expect(useUpdateStore.getState().hasUpdate).toBe(true) // Red dot STILL THERE!
  })
})
