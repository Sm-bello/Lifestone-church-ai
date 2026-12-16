import { describe, expect, it } from "vitest"
import {
  buildDifferentialSyncPlan,
  compareDotVersions,
  makeVersionedAssetFilename,
  MAX_SHARD_BYTES,
  MIN_EXPECTED_WHITE_ROWS,
  normalizePackVersion,
  PRIMARY_WORLD_TAG,
  selectAssetsToPrune,
  selectShardTag,
  type SyncCatalogEntry,
  type UpstreamIndexRecord,
} from "../../tools/world-sync-plan"

function makeEntry(overrides: Partial<SyncCatalogEntry> = {}): SyncCatalogEntry {
  const id = overrides.id ?? "hausa"
  return {
    id,
    abbreviation: id.toUpperCase(),
    name: `Bible ${id}`,
    language: "ha",
    languageName: "Hausa",
    countries: ["NG"],
    coverage: "full",
    licenseName: "CC BY-SA 4.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
    licenseText: "License",
    creditText: "Credit",
    sourceUrl: `https://ebible.org/find/details.php?id=${id}`,
    releaseDate: "2025-05-03",
    packVersion: "2025.05.03",
    textDirection: "ltr",
    cleared: true,
    downloadUrl: `https://github.com/calvaryarmies/Lifestone-church-ai/releases/download/${PRIMARY_WORLD_TAG}/${id}.sqlite`,
    sha256: "a".repeat(64),
    sizeBytes: 12_000_000,
    bookCount: 66,
    verseCount: 31_100,
    contentChecksum: "b".repeat(64),
    ...overrides,
  }
}

function makeFillerWhiteRows(count: number, startIdx = 0): UpstreamIndexRecord[] {
  return Array.from({ length: count }, (_, i) => ({
    translationId: `filler${startIdx + i}`,
    updateDate: "2025-01-01",
    isWhite: true,
    countries: ["ZZ"],
  }))
}

describe("world-sync-plan", () => {
  it("normalizes and compares dot versions cleanly", () => {
    expect(normalizePackVersion("2026-12-5")).toBe("2026.12.05")
    expect(normalizePackVersion("v2027.01.15")).toBe("2027.01.15")
    expect(compareDotVersions("2027.01.15", "2026.12.16")).toBeGreaterThan(0)
    expect(compareDotVersions("2025.05.03", "2025.5.3")).toBe(0)
    expect(makeVersionedAssetFilename("hausa", "2027-01-15")).toBe("hausa_2027.01.15.sqlite")
  })

  it("aborts when upstream white count falls below safety circuit breaker", () => {
    expect(() =>
      buildDifferentialSyncPlan({
        existingPacks: [makeEntry()],
        upstreamRecords: makeFillerWhiteRows(MIN_EXPECTED_WHITE_ROWS - 1),
        assetsByTag: new Map(),
      })
    ).toThrow(/safety abort/i)
  })

  it("classifies unchanged, updated, missing-asset, flipped-gray, removed, and new white rows", () => {
    const unchanged = makeEntry({ id: "hausa", packVersion: "2025.05.03", sizeBytes: 1000 })
    const updated = makeEntry({ id: "yor", packVersion: "2025.06.01", sizeBytes: 2000 })
    const missing = makeEntry({ id: "ibo", packVersion: "2025.06.01", sizeBytes: 3000 })
    const nowGray = makeEntry({ id: "oldwhite", packVersion: "2025.01.01", sizeBytes: 4000 })
    const dropped = makeEntry({ id: "gone", packVersion: "2025.01.01", sizeBytes: 5000 })

    const assetsByTag = new Map<string, Map<string, number>>([
      [
        PRIMARY_WORLD_TAG,
        new Map([
          ["hausa.sqlite", 1000],
          ["yor.sqlite", 2000],
          // ibo.sqlite intentionally missing
          ["oldwhite.sqlite", 4000],
          ["gone.sqlite", 5000],
        ]),
      ],
    ])

    const upstream: UpstreamIndexRecord[] = [
      ...makeFillerWhiteRows(MIN_EXPECTED_WHITE_ROWS),
      { translationId: "hausa", updateDate: "2025-05-03", isWhite: true, countries: ["NG"] },
      { translationId: "yor", updateDate: "2026-12-20", isWhite: true, countries: ["NG"] },
      { translationId: "ibo", updateDate: "2025-06-01", isWhite: true, countries: ["NG"] },
      { translationId: "oldwhite", updateDate: "2026-12-20", isWhite: false, countries: ["NG"] },
      { translationId: "brandnew", updateDate: "2026-12-20", isWhite: true, countries: ["GH"] },
      { translationId: "graynew", updateDate: "2026-12-20", isWhite: false, countries: ["GH"] },
    ]

    const plan = buildDifferentialSyncPlan({
      existingPacks: [unchanged, updated, missing, nowGray, dropped],
      upstreamRecords: upstream,
      assetsByTag,
    })

    expect(plan.reuse.map((p) => p.id)).toEqual(["hausa"])
    expect(plan.rebuildExisting.map((r) => [r.entry.id, r.reason, r.targetVersion])).toEqual([
      ["yor", "updated", "2026.12.20"],
      ["ibo", "missing-asset", "2025.06.01"],
    ])
    expect(plan.removed.map((r) => [r.entry.id, r.reason])).toEqual([
      ["oldwhite", "flipped-to-gray"],
      ["gone", "removed-from-ebible"],
    ])
    const newIds = plan.newCandidates.map((c) => c.packId)
    expect(newIds).toContain("brandnew")
    expect(newIds).not.toContain("graynew")
  })

  it("keeps the newly uploaded version and one grace copy while pruning older assets", () => {
    const assets = [
      "hausa.sqlite",
      "hausa_2026.06.01.sqlite",
      "hausa_2027.01.01.sqlite",
      "hausa-other.sqlite",
      "catalog.json",
    ]
    const pruned = selectAssetsToPrune(assets, "hausa", "hausa_2027.01.01.sqlite", 1)
    expect(pruned).toEqual(["hausa.sqlite"])
  })

  it("keeps packs on their preferred shard when room exists and spills over to p4 when full", () => {
    const full = MAX_SHARD_BYTES - 1_000_000
    const stats = new Map([
      [PRIMARY_WORLD_TAG, { count: 185, bytes: full }],
      [`${PRIMARY_WORLD_TAG}-p2`, { count: 199, bytes: full }],
      [`${PRIMARY_WORLD_TAG}-p3`, { count: 100, bytes: full }],
    ])
    expect(selectShardTag(stats, 5_000_000, `${PRIMARY_WORLD_TAG}-p2`)).toBe(
      `${PRIMARY_WORLD_TAG}-p4`
    )
    expect(selectShardTag(stats, 500_000, `${PRIMARY_WORLD_TAG}-p2`)).toBe(
      `${PRIMARY_WORLD_TAG}-p2`
    )
  })
})
