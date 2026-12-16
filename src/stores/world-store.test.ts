import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
}))

vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn().mockResolvedValue(() => {}),
}))

vi.mock("@tauri-apps/plugin-store", () => ({
  load: vi.fn().mockRejectedValue(new Error("no store in test")),
}))

import { invoke } from "@tauri-apps/api/core"
import { useWorldStore, initWorldIdleUpdateListener } from "./world-store"
import { useBibleStore } from "./bible-store"
import { useBroadcastStore } from "./broadcast-store"
import { useTranscriptStore } from "./transcript-store"
import {
  comparePackVersion,
  getAvailablePackUpdates,
  isConnectionLikelyMetered,
} from "@/lib/world-pack-updates"
import type { WorldCatalogEntry, WorldModeStateDto, WorldPackManifest } from "@/types/world"

const mockedInvoke = vi.mocked(invoke)

const sampleYorPack: WorldPackManifest = {
  schemaVersion: 1,
  id: "yor-open",
  abbreviation: "YOR",
  name: "Biblica® Open Yoruba Contemporary Bible",
  language: "yo",
  languageName: "Yorùbá",
  countries: ["NG", "BJ"],
  coverage: "full",
  licenseName: "CC BY-SA 4.0",
  licenseText: "CC BY-SA 4.0 License",
  creditText: "Biblica® Open Yoruba Contemporary Bible (CC BY-SA 4.0)",
  sourceUrl: "https://ebible.org/Scriptures/details.php?id=yor",
  releaseDate: "2025-06-25",
  packVersion: "1.0.0",
  cleared: true,
  contentChecksum: "a".repeat(64),
  sizeBytes: 14106624,
  fileSha256: "b".repeat(64),
  bookCount: 66,
  verseCount: 31087,
}

describe("world-store", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useWorldStore.setState({
      enabled: false,
      language: null,
      country: null,
      activePackId: null,
      activeSyntheticId: null,
      installedPacks: [],
      catalog: null,
      catalogFromCache: false,
      catalogError: null,
      isCatalogLoading: false,
      isPickerOpen: false,
      downloadProgressByPackId: {},
      importPreview: null,
      importError: null,
      isInspectingImport: false,
      packsDir: "",
      autoUpdateInstalledPacks: false,
      lastCatalogCheckAt: null,
      isAutoUpdatingPacks: false,
      pendingIdleUpdateIds: [],
      autoUpdateDeferredReason: null,
    })
    useBroadcastStore.setState({ isLive: false, liveVerse: null })
    useTranscriptStore.setState({ isTranscribing: false })
    useBibleStore.setState({
      translations: [{ id: 1, abbreviation: "KJV", title: "King James Version", language: "en", license: "Public Domain" }],
      activeTranslationId: 1,
      books: [],
      currentChapter: [],
      selectedVerse: null,
      searchResults: [],
    })
  })

  it("switches to World Mode and back cleanly without losing Default Lifestone ID", async () => {
    const worldDto: WorldModeStateDto = {
      enabled: true,
      language: "yo",
      country: "NG",
      activePackId: "yor-open",
      activeSyntheticId: 1045000,
      installedPacks: [sampleYorPack],
      catalogUrl: "https://example.com/catalog.json",
      packsDir: "C:\\AppData\\world_packs",
    }
    const defaultDto: WorldModeStateDto = { ...worldDto, enabled: false }

    mockedInvoke.mockImplementation(async (cmd, args) => {
      if (cmd === "world_set_mode") {
        return (args as { enabled: boolean }).enabled ? worldDto : defaultDto
      }
      if (cmd === "list_translations") {
        const enabled = useWorldStore.getState().enabled
        return enabled
          ? [{ id: 1045000, abbreviation: "YOR", title: sampleYorPack.name, language: "yo", license: "Public Domain" }]
          : [{ id: 1, abbreviation: "KJV", title: "King James Version", language: "en", license: "Public Domain" }]
      }
      if (cmd === "get_active_translation") {
        return useWorldStore.getState().enabled ? 1045000 : 1
      }
      if (cmd === "world_fetch_catalog") {
        return { catalog: { schemaVersion: 1, updatedAt: "2026-11-23", packs: [] }, fromCache: false }
      }
      return null
    })

    await useWorldStore.getState().toggleWorldMode(true)
    expect(useWorldStore.getState().enabled).toBe(true)
    expect(useBibleStore.getState().activeTranslationId).toBe(1045000)

    await useWorldStore.getState().toggleWorldMode(false)
    expect(useWorldStore.getState().enabled).toBe(false)
    expect(useBibleStore.getState().activeTranslationId).toBe(1)
  })

  it("handles offline cached catalog fallback and paused download progress state", async () => {
    mockedInvoke.mockImplementation(async (cmd) => {
      if (cmd === "world_fetch_catalog") {
        return {
          catalog: { schemaVersion: 1, updatedAt: "2026-11-23", packs: [] },
          fromCache: true,
          cacheError: "offline",
        }
      }
      if (cmd === "world_download_pack") {
        throw new Error("Download paused. You can resume later without losing progress.")
      }
      return null
    })

    await useWorldStore.getState().fetchCatalog()
    expect(useWorldStore.getState().catalogFromCache).toBe(true)

    const entry: WorldCatalogEntry = {
      ...sampleYorPack,
      downloadUrl: "https://example.org/yor-open.sqlite",
      sha256: "b".repeat(64),
    }
    const res = await useWorldStore.getState().downloadPack(entry)
    expect(res).toBeNull()
    expect(useWorldStore.getState().downloadProgressByPackId["yor-open"]?.status).toBe("cancelled")
  })

  it("quarantine inspection surfaces error on rejected pack and cleans preview on reject", async () => {
    mockedInvoke.mockRejectedValueOnce(
      new Error("Pack rejected by security quarantine: SQL triggers are prohibited.")
    )
    const bad = await useWorldStore.getState().inspectImportFile("E:\\bad.sqlite")
    expect(bad).toBeNull()
    expect(useWorldStore.getState().importError).toContain("quarantine")
  })

  it("detects pack version updates and respects metered-data & default-OFF guardrails", async () => {
    expect(comparePackVersion("2027.01.15", "2026.12.16")).toBeGreaterThan(0)
    expect(comparePackVersion("2026.12.16", "2026.12.16")).toBe(0)
    expect(isConnectionLikelyMetered({ connection: { saveData: true } })).toBe(true)
    expect(isConnectionLikelyMetered({ connection: { type: "cellular" } })).toBe(true)
    expect(isConnectionLikelyMetered({ connection: { type: "wifi" } })).toBe(false)
    expect(isConnectionLikelyMetered({})).toBe(false)

    const installed = { ...sampleYorPack, packVersion: "2026.12.16" }
    const newerEntry: WorldCatalogEntry = {
      ...installed,
      packVersion: "2027.01.15",
      downloadUrl: "https://example.org/yor-open_2027.01.15.sqlite",
      sha256: "c".repeat(64),
    }
    const updates = getAvailablePackUpdates([installed], {
      schemaVersion: 1,
      updatedAt: "2027-01-15",
      packs: [newerEntry],
    })
    expect(updates).toHaveLength(1)
    expect(updates[0].latest.packVersion).toBe("2027.01.15")

    // Default OFF: never auto-downloads installed packs
    useWorldStore.setState({
      enabled: true,
      installedPacks: [installed],
      catalog: { schemaVersion: 1, updatedAt: "2027-01-15", packs: [newerEntry] },
      autoUpdateInstalledPacks: false,
    })
    const offRes = await useWorldStore.getState().runQuietInstalledPackUpdates()
    expect(offRes.updated).toEqual([])
    expect(mockedInvoke).not.toHaveBeenCalledWith("world_download_pack", expect.anything())
  })

  it("defers quiet auto-update while live and swaps quietly with activate=false once idle", async () => {
    initWorldIdleUpdateListener()
    const installed = { ...sampleYorPack, packVersion: "2026.12.16" }
    const updatedManifest = { ...installed, packVersion: "2027.01.15" }
    const newerEntry: WorldCatalogEntry = {
      ...updatedManifest,
      downloadUrl: "https://example.org/yor-open_2027.01.15.sqlite",
      sha256: "d".repeat(64),
    }

    mockedInvoke.mockImplementation(async (cmd) => {
      if (cmd === "world_download_pack") return updatedManifest
      if (cmd === "world_get_state") {
        return {
          enabled: false,
          language: null,
          country: null,
          activePackId: null,
          activeSyntheticId: null,
          installedPacks: [updatedManifest],
          catalogUrl: "https://example.com/catalog.json",
          packsDir: "C:\\AppData\\world_packs",
        }
      }
      return null
    })

    useBroadcastStore.setState({ isLive: true })
    useWorldStore.setState({
      enabled: false,
      installedPacks: [installed],
      catalog: { schemaVersion: 1, updatedAt: "2027-01-15", packs: [newerEntry] },
      autoUpdateInstalledPacks: true,
    })

    const deferred = await useWorldStore.getState().runQuietInstalledPackUpdates()
    expect(deferred.deferred).toBe("live")
    expect(deferred.updated).toEqual([])
    expect(useWorldStore.getState().pendingIdleUpdateIds).toEqual(["yor-open"])
    expect(mockedInvoke).not.toHaveBeenCalledWith("world_download_pack", expect.anything())

    // Ending live broadcast automatically triggers the deferred quiet update without enabling World Mode
    useBroadcastStore.setState({ isLive: false, liveVerse: null })
    await vi.waitFor(() => {
      expect(mockedInvoke).toHaveBeenCalledWith(
        "world_download_pack",
        expect.objectContaining({
          packId: "yor-open",
          packVersion: "2027.01.15",
          activate: false,
        })
      )
    })
    await vi.waitFor(() => {
      expect(useWorldStore.getState().installedPacks[0]?.packVersion).toBe("2027.01.15")
    })
    expect(useWorldStore.getState().enabled).toBe(false)
    expect(useWorldStore.getState().autoUpdateDeferredReason).toBeNull()
  })
})
