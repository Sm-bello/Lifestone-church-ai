/**
 * tools/world-sync-plan.ts
 *
 * Pure, runtime-agnostic planning helpers for the monthly differential
 * eBible.org -> GitHub Releases World Mode catalog sync.
 * Kept free of `bun:sqlite` and network I/O so it can be unit-tested in Vitest.
 */

export const PRIMARY_WORLD_TAG = "world-catalog-v1";
export const MAX_SHARD_ASSETS = 850;
export const MAX_SHARD_BYTES = Math.floor(1.65 * 1024 * 1024 * 1024); // ~1.65 GiB headroom
export const MIN_EXPECTED_WHITE_ROWS = 200; // Circuit breaker against eBible HTML/CSV breakage

export interface SyncCatalogEntry {
  id: string;
  abbreviation: string;
  name: string;
  language: string;
  languageName: string;
  countries: string[];
  coverage: string;
  licenseName: string;
  licenseUrl: string;
  licenseText: string;
  creditText: string;
  sourceUrl: string;
  releaseDate: string;
  packVersion: string;
  textDirection: string;
  cleared: boolean;
  downloadUrl: string;
  sha256: string;
  sizeBytes: number;
  bookCount: number;
  verseCount: number;
  contentChecksum: string;
}

export interface UpstreamIndexRecord {
  translationId: string;
  updateDate: string;
  isWhite: boolean;
  countries: string[];
}

export interface SyncPlan {
  reuse: SyncCatalogEntry[];
  rebuildExisting: Array<{
    entry: SyncCatalogEntry;
    translationId: string;
    targetVersion: string;
    countries: string[];
    reason: "updated" | "missing-asset" | "force" | "countries-changed";
  }>;
  newCandidates: Array<{
    translationId: string;
    packId: string;
    targetVersion: string;
    countries: string[];
  }>;
  removed: Array<{
    entry: SyncCatalogEntry;
    reason: "flipped-to-gray" | "removed-from-ebible";
  }>;
}

export function normalizePackVersion(updateDate: string | undefined | null): string {
  const cleaned = (updateDate ?? "").trim().replace(/^v/i, "").replace(/-/g, ".");
  if (/^\d{4}\.\d{1,2}\.\d{1,2}$/.test(cleaned)) {
    const [y, m, d] = cleaned.split(".");
    return `${y}.${m.padStart(2, "0")}.${d.padStart(2, "0")}`;
  }
  if (/^\d+\.\d+\.\d+/.test(cleaned)) {
    return cleaned.split(/\s+/)[0];
  }
  return "1.0.0";
}

export function compareDotVersions(a: string, b: string): number {
  const pa = a
    .trim()
    .replace(/^v/i, "")
    .split(".")
    .map((n) => parseInt(n, 10) || 0);
  const pb = b
    .trim()
    .replace(/^v/i, "")
    .split(".")
    .map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export function extractSourceTranslationId(entry: Pick<SyncCatalogEntry, "id" | "sourceUrl">): string {
  const m = entry.sourceUrl.match(/[?&]id=([^&]+)/);
  if (m && m[1]) return decodeURIComponent(m[1]).trim();
  return entry.id;
}

export function extractReleaseTagFromUrl(downloadUrl: string): string {
  const m = downloadUrl.match(/\/releases\/download\/([^/]+)\//);
  return m ? m[1] : PRIMARY_WORLD_TAG;
}

export function extractAssetFilenameFromUrl(downloadUrl: string, fallbackId: string): string {
  try {
    const pathname = new URL(downloadUrl).pathname;
    const last = pathname.split("/").filter(Boolean).pop();
    if (last && last.endsWith(".sqlite")) return decodeURIComponent(last);
  } catch {
    // Fall back to canonical id filename
  }
  return `${fallbackId}.sqlite`;
}

export function makeVersionedAssetFilename(packId: string, packVersion: string): string {
  const safeVer = normalizePackVersion(packVersion).replace(/[^0-9A-Za-z.-]/g, "");
  return `${packId}_${safeVer}.sqlite`;
}

export function sameStringSet(a: string[], b: string[]): boolean {
  const sa = Array.from(new Set(a.map((s) => s.trim().toUpperCase()).filter(Boolean))).sort();
  const sb = Array.from(new Set(b.map((s) => s.trim().toUpperCase()).filter(Boolean))).sort();
  if (sa.length !== sb.length) return false;
  return sa.every((v, i) => v === sb[i]);
}

export function deriveStablePackId(translationId: string, usedIds: Set<string>): string {
  let packId = translationId.toLowerCase().replace(/[^a-z0-9_-]/g, "-");
  if (packId.length < 2) packId = `pack-${packId}`;
  packId = packId.slice(0, 64);
  if (usedIds.has(packId)) {
    let suffix = 2;
    while (usedIds.has(`${packId}-${suffix}`)) suffix++;
    packId = `${packId}-${suffix}`.slice(0, 64);
  }
  return packId;
}

/**
 * Pick which shard release tag should hold a pack of `estimatedBytes`.
 * Keeps an existing pack on its current shard if there is still headroom;
 * otherwise chooses the lowest-numbered existing shard with room or mints
 * `world-catalog-v1-pN`.
 */
export function selectShardTag(
  shardStats: Map<string, { count: number; bytes: number }>,
  estimatedBytes: number,
  preferredTag?: string
): string {
  const fits = (tag: string): boolean => {
    const st = shardStats.get(tag) ?? { count: 0, bytes: 0 };
    return st.count < MAX_SHARD_ASSETS && (st.count === 0 || st.bytes + estimatedBytes <= MAX_SHARD_BYTES);
  };

  if (preferredTag && fits(preferredTag)) {
    return preferredTag;
  }

  for (let part = 1; part <= 50; part++) {
    const tag = part === 1 ? PRIMARY_WORLD_TAG : `${PRIMARY_WORLD_TAG}-p${part}`;
    if (fits(tag)) return tag;
  }

  return `${PRIMARY_WORLD_TAG}-p51`;
}

/**
 * Given all asset filenames currently on a release, return outdated assets for `packId`
 * that can safely be pruned while preserving the newly uploaded `keepFilename` AND
 * `graceCount` (default 1) most-recent prior asset(s) so users mid-download against
 * a cached catalog don't hit 404 immediately.
 */
export function selectAssetsToPrune(
  allAssetNames: string[],
  packId: string,
  keepFilename: string,
  graceCount = 1
): string[] {
  const escaped = packId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`^${escaped}(?:_([0-9]+(?:\\.[0-9]+)*))?\\.sqlite$`);

  const priors: Array<{ name: string; version: string }> = [];
  for (const name of allAssetNames) {
    if (name === keepFilename) continue;
    const m = name.match(pattern);
    if (!m) continue;
    priors.push({ name, version: m[1] ?? "0.0.0" });
  }

  if (priors.length <= graceCount) return [];

  priors.sort((a, b) => compareDotVersions(b.version, a.version));
  return priors.slice(graceCount).map((p) => p.name);
}

/**
 * Compute a strict differential sync plan comparing the live catalog + release assets
 * against fresh upstream eBible.org rows.
 */
export function buildDifferentialSyncPlan(params: {
  existingPacks: SyncCatalogEntry[];
  upstreamRecords: UpstreamIndexRecord[];
  assetsByTag: Map<string, Map<string, number>>;
  forceAll?: boolean;
}): SyncPlan {
  const { existingPacks, upstreamRecords, assetsByTag, forceAll = false } = params;

  const whiteCount = upstreamRecords.filter((r) => r.isWhite).length;
  if (whiteCount < MIN_EXPECTED_WHITE_ROWS) {
    throw new Error(
      `Upstream safety abort: only ${whiteCount} white rows parsed (minimum ${MIN_EXPECTED_WHITE_ROWS}). Refusing to modify live catalog.`
    );
  }

  const upstreamByLowerId = new Map<string, UpstreamIndexRecord>();
  for (const rec of upstreamRecords) {
    upstreamByLowerId.set(rec.translationId.trim().toLowerCase(), rec);
  }

  const reuse: SyncPlan["reuse"] = [];
  const rebuildExisting: SyncPlan["rebuildExisting"] = [];
  const removed: SyncPlan["removed"] = [];
  const matchedUpstreamIds = new Set<string>();
  const usedPackIds = new Set<string>();

  for (const entry of existingPacks) {
    if (!entry.cleared) continue;
    usedPackIds.add(entry.id);
    const tid = extractSourceTranslationId(entry);
    const upstream =
      upstreamByLowerId.get(tid.toLowerCase()) ??
      upstreamByLowerId.get(entry.id.toLowerCase());

    if (!upstream) {
      removed.push({ entry, reason: "removed-from-ebible" });
      continue;
    }

    matchedUpstreamIds.add(upstream.translationId.trim().toLowerCase());

    if (!upstream.isWhite) {
      removed.push({ entry, reason: "flipped-to-gray" });
      continue;
    }

    const targetVersion = normalizePackVersion(upstream.updateDate || entry.releaseDate || entry.packVersion);
    const tag = extractReleaseTagFromUrl(entry.downloadUrl);
    const filename = extractAssetFilenameFromUrl(entry.downloadUrl, entry.id);
    const remoteSize = assetsByTag.get(tag)?.get(filename);
    const hasExactAsset = remoteSize !== undefined && remoteSize === entry.sizeBytes && /^[0-9a-f]{64}$/i.test(entry.sha256);
    const countries = upstream.countries.length > 0 ? upstream.countries : entry.countries;
    const isNewer = compareDotVersions(targetVersion, entry.packVersion) > 0;
    const countriesChanged =
      upstream.countries.length > 0 && !sameStringSet(upstream.countries, entry.countries);

    if (forceAll) {
      rebuildExisting.push({ entry, translationId: upstream.translationId, targetVersion, countries, reason: "force" });
    } else if (!hasExactAsset) {
      rebuildExisting.push({ entry, translationId: upstream.translationId, targetVersion, countries, reason: "missing-asset" });
    } else if (isNewer) {
      rebuildExisting.push({ entry, translationId: upstream.translationId, targetVersion, countries, reason: "updated" });
    } else if (countriesChanged) {
      // Metadata-only refresh still preserves pack file if unchanged, or updates catalog countries in place
      reuse.push({ ...entry, countries });
    } else {
      reuse.push(entry);
    }
  }

  const newCandidates: SyncPlan["newCandidates"] = [];
  for (const rec of upstreamRecords) {
    if (!rec.isWhite) continue;
    const key = rec.translationId.trim().toLowerCase();
    if (matchedUpstreamIds.has(key)) continue;
    const packId = deriveStablePackId(rec.translationId, usedPackIds);
    usedPackIds.add(packId);
    newCandidates.push({
      translationId: rec.translationId,
      packId,
      targetVersion: normalizePackVersion(rec.updateDate),
      countries: rec.countries.length > 0 ? rec.countries : ["ZZ"],
    });
  }

  return { reuse, rebuildExisting, newCandidates, removed };
}
