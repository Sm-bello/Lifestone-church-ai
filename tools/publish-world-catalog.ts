#!/usr/bin/env bun
/**
 * tools/publish-world-catalog.ts
 *
 * Resumable, polite publisher & monthly differential synchronizer for World Mode
 * offline Bible packs sourced from eBible.org.
 *
 * Modes:
 *  - Default (`resume`): reads `cleared: true` entries from `world-catalog/catalog.json`
 *    and builds/uploads any missing `.sqlite` assets.
 *  - `--force`: rebuilds & re-uploads every cleared pack.
 *  - `--sync-ebible`: fetches `ebible.org/Scriptures/translations.csv` and
 *    `ebible.org/find/`, compares `UpdateDate` & white/gray status against the live
 *    catalog on GitHub Releases, rebuilds ONLY updated or newly added cleared packs
 *    (with versioned filenames + 1-cycle grace pruning + automatic shard spillover),
 *    removes any pack that flipped white -> gray or lost its cleared license, and
 *    re-uploads `catalog.json` ONLY when something actually changed (preserving ETag).
 *
 * Every shard release (`world-catalog-v1`, `world-catalog-v1-p2`, ...) is created
 * with `--latest=false` so `releases/latest` stays locked to the Lifestone app release.
 */

import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { buildWorldPack } from "./build-pack";
import {
  deriveAbbr,
  extractFindIndexRows,
  FIND_INDEX_URL,
  normalizeIsoLang,
  parseCsv,
  sanityCheckPack,
  TRANSLATIONS_CSV_URL,
  triageCoprLicense,
  type CsvRow,
  type FindRow,
} from "./sync-ebible";
import {
  buildDifferentialSyncPlan,
  extractAssetFilenameFromUrl,
  extractReleaseTagFromUrl,
  extractSourceTranslationId,
  makeVersionedAssetFilename,
  PRIMARY_WORLD_TAG,
  selectAssetsToPrune,
  selectShardTag,
  type SyncCatalogEntry,
  type UpstreamIndexRecord,
} from "./world-sync-plan";

const REPO = "calvaryarmies/Lifestone-church-ai";
const USER_AGENT =
  "Lifestone-Bible-Pack-Builder/1.3.8 (+https://github.com/calvaryarmies/Lifestone-church-ai; free-open-source-church-software)";

interface CatalogFile {
  schemaVersion: number;
  updatedAt: string;
  packs: SyncCatalogEntry[];
}

interface NeedsReviewEntry {
  id: string;
  language: string;
  languageName: string;
  countries: string[];
  title: string;
  licenseName: string;
  licenseUrl: string;
  reason: string;
  licenseText: string;
  sourceUrl: string;
}

interface NeedsReviewFile {
  generatedAt: string;
  totalNeedsReview: number;
  entries: NeedsReviewEntry[];
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function getArgValue(argv: string[], flag: string): string | null {
  const idx = argv.indexOf(flag);
  if (idx === -1 || idx + 1 >= argv.length) return null;
  return argv[idx + 1];
}

function ghExec(args: string[]): { ok: boolean; stdout: string; stderr: string } {
  const res = spawnSync("gh", args, {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  return {
    ok: res.status === 0,
    stdout: res.stdout ?? "",
    stderr: res.stderr ?? "",
  };
}

function listExistingShardTags(): string[] {
  const res = ghExec([
    "api",
    "--paginate",
    `repos/${REPO}/releases?per_page=100`,
    "--jq",
    ".[] | .tag_name",
  ]);
  const found = new Set<string>([PRIMARY_WORLD_TAG]);
  if (res.ok) {
    for (const line of res.stdout.split(/\r?\n/)) {
      const tag = line.trim();
      if (tag === PRIMARY_WORLD_TAG || /^world-catalog-v1-p\d+$/.test(tag)) {
        found.add(tag);
      }
    }
  }
  return Array.from(found).sort((a, b) => {
    const na = a === PRIMARY_WORLD_TAG ? 1 : Number(a.replace(`${PRIMARY_WORLD_TAG}-p`, ""));
    const nb = b === PRIMARY_WORLD_TAG ? 1 : Number(b.replace(`${PRIMARY_WORLD_TAG}-p`, ""));
    return na - nb;
  });
}

function ensureRelease(tag: string, title: string, notes: string): void {
  const view = ghExec(["release", "view", tag, "--repo", REPO, "--json", "tagName"]);
  if (view.ok) return;

  console.log(`Creating release ${tag} (--latest=false)...`);
  const create = ghExec([
    "release",
    "create",
    tag,
    "--repo",
    REPO,
    "--title",
    title,
    "--notes",
    notes,
    "--latest=false",
  ]);
  if (!create.ok) {
    throw new Error(`Failed creating release ${tag}: ${create.stderr}`);
  }
}

function listAllReleaseAssetsViaApi(tag: string): Map<string, number> {
  const relRes = ghExec(["api", `repos/${REPO}/releases/tags/${tag}`, "--jq", ".id"]);
  if (!relRes.ok) return new Map();
  const relId = relRes.stdout.trim();
  if (!relId) return new Map();
  const assetsRes = ghExec([
    "api",
    "--paginate",
    `repos/${REPO}/releases/${relId}/assets?per_page=100`,
    "--jq",
    ".[] | [(.name), (.size|tostring)] | @tsv",
  ]);
  const map = new Map<string, number>();
  if (!assetsRes.ok) return map;
  for (const line of assetsRes.stdout.split(/\r?\n/)) {
    const [name, sizeStr] = line.split("\t");
    if (name && sizeStr) {
      map.set(name.trim(), Number(sizeStr.trim()));
    }
  }
  return map;
}

function deleteReleaseAsset(tag: string, assetName: string): boolean {
  const res = ghExec([
    "release",
    "delete-asset",
    tag,
    assetName,
    "--repo",
    REPO,
    "--yes",
  ]);
  return res.ok;
}

function computeShardStats(
  assetsByTag: Map<string, Map<string, number>>
): Map<string, { count: number; bytes: number }> {
  const stats = new Map<string, { count: number; bytes: number }>();
  for (const [tag, assets] of assetsByTag.entries()) {
    let bytes = 0;
    for (const sz of assets.values()) bytes += sz;
    stats.set(tag, { count: assets.size, bytes });
  }
  return stats;
}

function unzipArchive(zipPath: string, destDir: string): boolean {
  rmSync(destDir, { recursive: true, force: true });
  mkdirSync(destDir, { recursive: true });
  if (process.platform === "win32") {
    return spawnSync("tar", ["-xf", zipPath, "-C", destDir], { stdio: "pipe" }).status === 0;
  }
  return spawnSync("unzip", ["-qq", "-o", zipPath, "-d", destDir], { stdio: "pipe" }).status === 0;
}

async function fetchTextWithRetry(url: string, retries = 3): Promise<string | null> {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const resp = await fetch(url, {
        headers: { "User-Agent": USER_AGENT },
        signal: AbortSignal.timeout(45_000),
      });
      if (resp.status === 404) return null;
      if (!resp.ok) {
        if (attempt < retries) {
          await sleep(1200 * attempt);
          continue;
        }
        return null;
      }
      return await resp.text();
    } catch {
      if (attempt < retries) {
        await sleep(1500 * attempt);
        continue;
      }
      return null;
    }
  }
  return null;
}

async function downloadWithRetry(url: string, destPath: string, retries = 3): Promise<boolean> {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const resp = await fetch(url, {
        headers: { "User-Agent": USER_AGENT },
        signal: AbortSignal.timeout(45_000),
      });
      if (resp.status === 404) return false;
      if (!resp.ok) {
        if (attempt < retries) {
          await sleep(1000 * attempt);
          continue;
        }
        return false;
      }
      const buf = new Uint8Array(await resp.arrayBuffer());
      if (buf.byteLength < 100) return false;
      writeFileSync(destPath, buf);
      return true;
    } catch {
      if (attempt < retries) {
        await sleep(1200 * attempt);
        continue;
      }
      return false;
    }
  }
  return false;
}

async function uploadAssetWithRetry(tag: string, filePath: string, retries = 3): Promise<boolean> {
  for (let attempt = 1; attempt <= retries; attempt++) {
    const res = ghExec([
      "release",
      "upload",
      tag,
      filePath,
      "--repo",
      REPO,
      "--clobber",
    ]);
    if (res.ok) return true;
    console.warn(`  Upload retry ${attempt}/${retries} for ${filePath} -> ${tag}: ${res.stderr.trim()}`);
    await sleep(2000 * attempt);
  }
  return false;
}

async function fetchLiveCatalog(): Promise<CatalogFile | null> {
  try {
    const url = `https://github.com/${REPO}/releases/download/${PRIMARY_WORLD_TAG}/catalog.json`;
    const res = await fetch(url, {
      headers: { "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(25_000),
    });
    if (!res.ok) return null;
    const parsed = (await res.json()) as CatalogFile;
    if (!Array.isArray(parsed.packs)) return null;
    console.log(`Loaded live catalog.json (${parsed.packs.length} entries, updatedAt=${parsed.updatedAt}).`);
    return parsed;
  } catch {
    return null;
  }
}

function loadNeedsReviewFile(path: string): NeedsReviewFile {
  if (!existsSync(path)) {
    return { generatedAt: "1970-01-01T00:00:00.000Z", totalNeedsReview: 0, entries: [] };
  }
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as Partial<NeedsReviewFile>;
    const entries = Array.isArray(parsed.entries) ? parsed.entries : [];
    return {
      generatedAt: typeof parsed.generatedAt === "string" ? parsed.generatedAt : "1970-01-01T00:00:00.000Z",
      totalNeedsReview: entries.length,
      entries,
    };
  } catch {
    return { generatedAt: "1970-01-01T00:00:00.000Z", totalNeedsReview: 0, entries: [] };
  }
}

async function buildAndUploadPack(params: {
  tid: string;
  packId: string;
  abbr: string;
  name: string;
  language: string;
  languageName: string;
  countries: string[];
  licenseName: string;
  licenseUrl: string;
  licenseText: string;
  creditText: string;
  sourceUrl: string;
  releaseDate: string;
  packVersion: string;
  textDirection: string;
  filename: string;
  preferredTag?: string;
  workDir: string;
  assetsByTag: Map<string, Map<string, number>>;
  shardStats: Map<string, { count: number; bytes: number }>;
  politeWait: () => Promise<void>;
  pruneOlder: boolean;
  dryRun: boolean;
}): Promise<{ ok: true; entry: SyncCatalogEntry; tag: string; pruned: number } | { ok: false; reason: string }> {
  const { tid, packId, filename, workDir, assetsByTag, shardStats, politeWait } = params;
  const itemDir = join(workDir, packId);
  mkdirSync(itemDir, { recursive: true });
  const usfmZip = join(itemDir, `${tid}_usfm.zip`);
  const vplZip = join(itemDir, `${tid}_vpl.zip`);
  const extractDir = join(itemDir, "extract");
  const outSqlite = join(itemDir, filename);

  try {
    await politeWait();
    let format: "usfm" | "vpl" = "usfm";
    let zipPath = usfmZip;
    const okUsfm = await downloadWithRetry(`https://ebible.org/Scriptures/${tid}_usfm.zip`, usfmZip);
    if (!okUsfm) {
      await politeWait();
      const okVpl = await downloadWithRetry(`https://ebible.org/Scriptures/${tid}_vpl.zip`, vplZip);
      if (!okVpl) {
        return { ok: false, reason: `Neither _usfm.zip nor _vpl.zip found for ${tid}` };
      }
      format = "vpl";
      zipPath = vplZip;
    }

    if (!unzipArchive(zipPath, extractDir)) {
      return { ok: false, reason: "Failed extracting zip archive" };
    }

    let inputTarget = extractDir;
    if (format === "vpl") {
      const vplFiles = readdirSync(extractDir).filter((f) => /\.(txt|vpl)$/i.test(f));
      if (vplFiles.length === 0) {
        return { ok: false, reason: "No VPL file inside _vpl.zip" };
      }
      inputTarget = join(extractDir, vplFiles[0]);
    }

    const expectedRtl = params.textDirection.toLowerCase() === "rtl";
    const built = buildWorldPack({
      input: inputTarget,
      format,
      output: outSqlite,
      id: packId,
      abbr: params.abbr,
      name: params.name,
      language: params.language,
      "language-name": params.languageName,
      countries: params.countries.length > 0 ? params.countries.join(",") : "ZZ",
      "license-name": params.licenseName,
      "license-url": params.licenseUrl,
      "license-text": params.licenseText,
      "credit-text": params.creditText,
      "source-url": params.sourceUrl,
      "release-date": params.releaseDate,
      "pack-version": params.packVersion,
      "text-direction": expectedRtl ? "rtl" : "ltr",
      cleared: "true",
    });

    const check = sanityCheckPack(outSqlite, expectedRtl);
    if (!check.ok) {
      return { ok: false, reason: `Sanity check failed: ${check.reason}` };
    }

    const actualSize = statSync(outSqlite).size;
    const targetTag = selectShardTag(shardStats, actualSize, params.preferredTag);

    if (!params.dryRun) {
      if (!assetsByTag.has(targetTag)) {
        const label =
          targetTag === PRIMARY_WORLD_TAG
            ? "World Mode Catalog v1"
            : `World Mode Packs (${targetTag})`;
        ensureRelease(
          targetTag,
          label,
          "Cleared offline Bible packs from eBible.org referenced by catalog.json."
        );
        assetsByTag.set(targetTag, listAllReleaseAssetsViaApi(targetTag));
      }

      const uploaded = await uploadAssetWithRetry(targetTag, outSqlite);
      if (!uploaded) {
        return { ok: false, reason: `gh release upload failed for ${targetTag}` };
      }
    }

    const tagAssets = assetsByTag.get(targetTag) ?? new Map<string, number>();
    const prevSize = tagAssets.get(filename) ?? 0;
    const hadAsset = tagAssets.has(filename);
    tagAssets.set(filename, actualSize);
    assetsByTag.set(targetTag, tagAssets);
    const st = shardStats.get(targetTag) ?? { count: 0, bytes: 0 };
    st.count += hadAsset ? 0 : 1;
    st.bytes += actualSize - prevSize;
    shardStats.set(targetTag, st);

    let pruned = 0;
    if (params.pruneOlder && !params.dryRun) {
      const toPrune = selectAssetsToPrune(Array.from(tagAssets.keys()), packId, filename, 1);
      for (const oldName of toPrune) {
        if (deleteReleaseAsset(targetTag, oldName)) {
          const oldBytes = tagAssets.get(oldName) ?? 0;
          tagAssets.delete(oldName);
          st.count = Math.max(0, st.count - 1);
          st.bytes = Math.max(0, st.bytes - oldBytes);
          pruned++;
        }
      }
    }

    const entry: SyncCatalogEntry = {
      id: packId,
      abbreviation: params.abbr,
      name: params.name,
      language: params.language,
      languageName: params.languageName,
      countries: params.countries.length > 0 ? params.countries : ["ZZ"],
      coverage: built.coverage,
      licenseName: params.licenseName,
      licenseUrl: params.licenseUrl,
      licenseText: params.licenseText,
      creditText: params.creditText,
      sourceUrl: params.sourceUrl,
      releaseDate: params.releaseDate,
      packVersion: params.packVersion,
      textDirection: expectedRtl ? "rtl" : "ltr",
      cleared: true,
      downloadUrl: `https://github.com/${REPO}/releases/download/${targetTag}/${filename}`,
      sha256: built.sha256,
      sizeBytes: actualSize,
      bookCount: built.bookCount,
      verseCount: built.verseCount,
      contentChecksum: built.contentChecksum,
    };

    return { ok: true, entry, tag: targetTag, pruned };
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : String(err) };
  } finally {
    rmSync(itemDir, { recursive: true, force: true });
  }
}

function writeTextFileEnsuringDir(filePath: string, content: string): void {
  mkdirSync(dirname(resolve(filePath)), { recursive: true });
  writeFileSync(resolve(filePath), content, "utf8");
}

function createPoliteWait(delayMs: number): () => Promise<void> {
  let lastFetchAt = 0;
  return async () => {
    const now = Date.now();
    const wait = Math.max(0, lastFetchAt + delayMs - now);
    lastFetchAt = now + wait;
    if (wait > 0) await sleep(wait);
  };
}

async function runSyncEbible(opts: {
  forceAll: boolean;
  delayMs: number;
  concurrency: number;
  dryRun: boolean;
  seedCatalogPath: string;
  needsReviewPath: string;
  outCatalogPath: string | null;
  outNeedsReviewPath: string | null;
  summaryFile: string | null;
  alertFile: string | null;
}): Promise<void> {
  const politeWait = createPoliteWait(opts.delayMs);
  console.log(
    `[sync-ebible] Starting differential sync (delay=${opts.delayMs}ms, concurrency=${opts.concurrency}, force=${opts.forceAll}, dryRun=${opts.dryRun})`
  );

  const seedCatalog = JSON.parse(readFileSync(opts.seedCatalogPath, "utf8")) as CatalogFile;
  const liveCatalog = await fetchLiveCatalog();
  const baseCatalog = liveCatalog && liveCatalog.packs.length > 0 ? liveCatalog : seedCatalog;
  const existingPacks = baseCatalog.packs.filter((p) => p.cleared === true);

  const knownNeedsReview = loadNeedsReviewFile(opts.needsReviewPath);
  const knownNeedsReviewIds = new Set(knownNeedsReview.entries.map((e) => e.id.toLowerCase()));
  const knownNeedsReviewDate = knownNeedsReview.generatedAt.slice(0, 10);

  console.log("[1/4] Fetching eBible.org translations.csv and /find/ index...");
  await politeWait();
  const csvRaw = await fetchTextWithRetry(TRANSLATIONS_CSV_URL);
  await politeWait();
  const findRaw = await fetchTextWithRetry(FIND_INDEX_URL);
  if (!csvRaw || !findRaw) {
    throw new Error("Could not fetch eBible.org translations.csv or /find/ index. Aborting without changes.");
  }

  const csvRows = parseCsv(csvRaw);
  const findMap = extractFindIndexRows(findRaw);
  const csvByLowerId = new Map<string, CsvRow>();
  const findByLowerId = new Map<string, FindRow>();
  const upstreamRecords: UpstreamIndexRecord[] = [];

  for (const row of csvRows) {
    const tid = row.translationId?.trim();
    if (!tid) continue;
    csvByLowerId.set(tid.toLowerCase(), row);
    const findInfo = findMap.get(tid);
    if (findInfo) findByLowerId.set(tid.toLowerCase(), findInfo);
    const isWhite = row.Redistributable === "True" && Boolean(findInfo?.isWhite);
    upstreamRecords.push({
      translationId: tid,
      updateDate: row.UpdateDate || row.sourceDate || "",
      isWhite,
      countries: findInfo?.countries ?? [],
    });
  }

  const tags = listExistingShardTags();
  const assetsByTag = new Map<string, Map<string, number>>();
  for (const tag of tags) {
    if (!opts.dryRun) {
      const label = tag === PRIMARY_WORLD_TAG ? "World Mode Catalog v1" : `World Mode Packs (${tag})`;
      ensureRelease(tag, label, "Cleared offline Bible packs from eBible.org referenced by catalog.json.");
    }
    const assets = listAllReleaseAssetsViaApi(tag);
    assetsByTag.set(tag, assets);
    console.log(`  Shard ${tag}: ${assets.size} assets`);
  }
  const shardStats = computeShardStats(assetsByTag);

  const plan = buildDifferentialSyncPlan({
    existingPacks,
    upstreamRecords,
    assetsByTag,
    forceAll: opts.forceAll,
  });

  console.log(
    `[2/4] Diff plan: reuse=${plan.reuse.length}, rebuildExisting=${plan.rebuildExisting.length}, removed=${plan.removed.length}, unseenWhite=${plan.newCandidates.length}`
  );

  const workDir = resolve(".tmp-world-publish");
  rmSync(workDir, { recursive: true, force: true });
  mkdirSync(workDir, { recursive: true });

  const publishedEntries: SyncCatalogEntry[] = [...plan.reuse];
  const updatedList: Array<{ id: string; from: string; to: string; tag: string }> = [];
  const addedList: Array<{ id: string; version: string; tag: string }> = [];
  const removedList: Array<{ id: string; name: string; reason: string }> = plan.removed.map((r) => ({
    id: r.entry.id,
    name: r.entry.name,
    reason: r.reason,
  }));
  const newNeedsReview: NeedsReviewEntry[] = [];
  const transientFailures: Array<{ id: string; reason: string }> = [];
  const skippedNew: Array<{ id: string; reason: string }> = [];
  let totalPruned = 0;

  // Step 3a: Rebuild updated/missing existing packs (re-verifying copr.htm license first!)
  if (plan.rebuildExisting.length > 0) {
    console.log(`[3/4] Updating ${plan.rebuildExisting.length} existing cleared pack(s)...`);
    let cursor = 0;
    const worker = async () => {
      while (true) {
        const idx = cursor++;
        if (idx >= plan.rebuildExisting.length) break;
        const job = plan.rebuildExisting[idx];
        const row = csvByLowerId.get(job.translationId.toLowerCase());
        if (!row) {
          publishedEntries.push(job.entry);
          continue;
        }

        await politeWait();
        const coprHtml = await fetchTextWithRetry(`https://ebible.org/${job.translationId}/copr.htm`);
        const triage = triageCoprLicense(coprHtml, row);
        if (triage.status !== "cleared") {
          removedList.push({
            id: job.entry.id,
            name: job.entry.name,
            reason: `license-changed-to-needs-review (${triage.licenseName}: ${triage.reason})`,
          });
          newNeedsReview.push({
            id: job.entry.id,
            language: normalizeIsoLang(row.languageCode),
            languageName: row.languageName || row.languageNameInEnglish,
            countries: job.countries,
            title: row.title || row.shortTitle || job.entry.name,
            licenseName: triage.licenseName,
            licenseUrl: triage.licenseUrl,
            reason: triage.reason,
            licenseText: triage.licenseText,
            sourceUrl: `https://ebible.org/find/details.php?id=${job.translationId}`,
          });
          continue;
        }

        const useVersionedName = job.reason === "updated" || job.reason === "force";
        const filename = useVersionedName
          ? makeVersionedAssetFilename(job.entry.id, job.targetVersion)
          : extractAssetFilenameFromUrl(job.entry.downloadUrl, job.entry.id);
        const preferredTag = extractReleaseTagFromUrl(job.entry.downloadUrl);

        const res = await buildAndUploadPack({
          tid: job.translationId,
          packId: job.entry.id,
          abbr: job.entry.abbreviation,
          name: (row.title || row.shortTitle || job.entry.name).replace(/\s+/g, " ").trim(),
          language: normalizeIsoLang(row.languageCode) || job.entry.language,
          languageName: (row.languageName || row.languageNameInEnglish || job.entry.languageName)
            .replace(/\s+/g, " ")
            .trim(),
          countries: job.countries,
          licenseName: triage.licenseName,
          licenseUrl: triage.licenseUrl,
          licenseText: triage.licenseText,
          creditText: triage.creditText,
          sourceUrl: `https://ebible.org/find/details.php?id=${job.translationId}`,
          releaseDate: row.UpdateDate || row.sourceDate || new Date().toISOString().slice(0, 10),
          packVersion: job.targetVersion,
          textDirection: (row.textDirection || job.entry.textDirection || "ltr").toLowerCase() === "rtl" ? "rtl" : "ltr",
          filename,
          preferredTag,
          workDir,
          assetsByTag,
          shardStats,
          politeWait,
          pruneOlder: useVersionedName,
          dryRun: opts.dryRun,
        });

        if (res.ok) {
          publishedEntries.push(res.entry);
          updatedList.push({
            id: job.entry.id,
            from: job.entry.packVersion,
            to: job.targetVersion,
            tag: res.tag,
          });
          totalPruned += res.pruned;
          console.log(`  UPDATED ${job.entry.id}: v${job.entry.packVersion} -> v${job.targetVersion} (${res.tag})`);
        } else {
          // Keep the previously verified cleared entry live on transient fetch/build errors
          publishedEntries.push(job.entry);
          transientFailures.push({ id: job.entry.id, reason: res.reason });
          console.warn(`  WARN kept previous ${job.entry.id} (${res.reason})`);
        }
      }
    };
    await Promise.all(Array.from({ length: opts.concurrency }, () => worker()));
  }

  // Step 3b: Triage genuinely new white rows (skip already-known unchanged needs_review entries to stay polite)
  const candidatesToInspect = plan.newCandidates.filter((cand) => {
    const row = csvByLowerId.get(cand.translationId.toLowerCase());
    if (!row) return false;
    if (knownNeedsReviewIds.has(cand.packId.toLowerCase()) || knownNeedsReviewIds.has(cand.translationId.toLowerCase())) {
      const updated = (row.UpdateDate || "").slice(0, 10);
      return updated > knownNeedsReviewDate;
    }
    return true;
  });

  if (candidatesToInspect.length > 0) {
    console.log(
      `  Inspecting ${candidatesToInspect.length} new/updated white candidate(s) (skipped ${plan.newCandidates.length - candidatesToInspect.length} unchanged known needs_review rows)...`
    );
    let cursor = 0;
    const worker = async () => {
      while (true) {
        const idx = cursor++;
        if (idx >= candidatesToInspect.length) break;
        const cand = candidatesToInspect[idx];
        const row = csvByLowerId.get(cand.translationId.toLowerCase());
        const findInfo = findByLowerId.get(cand.translationId.toLowerCase());
        if (!row || !findInfo) continue;

        await politeWait();
        const coprHtml = await fetchTextWithRetry(`https://ebible.org/${cand.translationId}/copr.htm`);
        const triage = triageCoprLicense(coprHtml, row);
        if (triage.status !== "cleared") {
          const alreadyKnown =
            knownNeedsReviewIds.has(cand.packId.toLowerCase()) ||
            knownNeedsReviewIds.has(cand.translationId.toLowerCase());
          if (!alreadyKnown) {
            newNeedsReview.push({
              id: cand.packId,
              language: normalizeIsoLang(row.languageCode),
              languageName: row.languageName || row.languageNameInEnglish,
              countries: cand.countries,
              title: row.title || row.shortTitle || cand.translationId,
              licenseName: triage.licenseName,
              licenseUrl: triage.licenseUrl,
              reason: triage.reason,
              licenseText: triage.licenseText,
              sourceUrl: `https://ebible.org/find/details.php?id=${cand.translationId}`,
            });
          }
          continue;
        }

        const filename = makeVersionedAssetFilename(cand.packId, cand.targetVersion);
        const res = await buildAndUploadPack({
          tid: cand.translationId,
          packId: cand.packId,
          abbr: deriveAbbr(row),
          name: (row.title || row.shortTitle || row.languageNameInEnglish).replace(/\s+/g, " ").trim(),
          language: normalizeIsoLang(row.languageCode),
          languageName: (row.languageName || row.languageNameInEnglish || row.languageCode)
            .replace(/\s+/g, " ")
            .trim(),
          countries: cand.countries,
          licenseName: triage.licenseName,
          licenseUrl: triage.licenseUrl,
          licenseText: triage.licenseText,
          creditText: triage.creditText,
          sourceUrl: `https://ebible.org/find/details.php?id=${cand.translationId}`,
          releaseDate: row.UpdateDate || row.sourceDate || new Date().toISOString().slice(0, 10),
          packVersion: cand.targetVersion,
          textDirection: row.textDirection.toLowerCase() === "rtl" ? "rtl" : "ltr",
          filename,
          workDir,
          assetsByTag,
          shardStats,
          politeWait,
          pruneOlder: false,
          dryRun: opts.dryRun,
        });

        if (res.ok) {
          publishedEntries.push(res.entry);
          addedList.push({ id: cand.packId, version: cand.targetVersion, tag: res.tag });
          console.log(`  ADDED ${cand.packId}: v${cand.targetVersion} (${res.tag})`);
        } else {
          skippedNew.push({ id: cand.translationId, reason: res.reason });
        }
      }
    };
    await Promise.all(Array.from({ length: opts.concurrency }, () => worker()));
  }

  publishedEntries.sort((a, b) => a.id.localeCompare(b.id));
  const prevSorted = [...existingPacks].sort((a, b) => a.id.localeCompare(b.id));
  const catalogChanged =
    opts.forceAll || JSON.stringify(publishedEntries) !== JSON.stringify(prevSorted);

  const today = new Date().toISOString().slice(0, 10);
  const outCatalog: CatalogFile = {
    schemaVersion: 1,
    updatedAt: catalogChanged ? today : baseCatalog.updatedAt || today,
    packs: publishedEntries,
  };

  if (catalogChanged) {
    const serialized = JSON.stringify(outCatalog, null, 2) + "\n";
    const tmpCatalogPath = join(workDir, "catalog.json");
    writeFileSync(tmpCatalogPath, serialized, "utf8");
    if (!opts.dryRun) {
      console.log(`[4/4] Uploading updated catalog.json (${publishedEntries.length} packs) to ${PRIMARY_WORLD_TAG}...`);
      const catOk = await uploadAssetWithRetry(PRIMARY_WORLD_TAG, tmpCatalogPath);
      if (!catOk) throw new Error("Failed uploading master catalog.json to world-catalog-v1");
    }
    if (opts.outCatalogPath && !opts.dryRun) {
      writeTextFileEnsuringDir(opts.outCatalogPath, serialized);
    }
  } else {
    console.log(`[4/4] Zero catalog changes (${publishedEntries.length} packs unchanged) — skipping catalog.json upload to preserve ETag.`);
  }

  if (newNeedsReview.length > 0 && opts.outNeedsReviewPath && !opts.dryRun) {
    const mergedById = new Map<string, NeedsReviewEntry>();
    for (const e of knownNeedsReview.entries) mergedById.set(e.id.toLowerCase(), e);
    for (const e of newNeedsReview) mergedById.set(e.id.toLowerCase(), e);
    const mergedEntries = Array.from(mergedById.values()).sort((a, b) => a.id.localeCompare(b.id));
    const nextReview: NeedsReviewFile = {
      generatedAt: new Date().toISOString(),
      totalNeedsReview: mergedEntries.length,
      entries: mergedEntries,
    };
    writeTextFileEnsuringDir(opts.outNeedsReviewPath, JSON.stringify(nextReview, null, 2) + "\n");
  }

  rmSync(workDir, { recursive: true, force: true });

  const summaryLines = [
    `## World Mode eBible.org Sync (${today})`,
    ``,
    `- **Live cleared packs:** ${publishedEntries.length}`,
    `- **Reused unchanged:** ${plan.reuse.length}`,
    `- **Updated packs:** ${updatedList.length}`,
    `- **Newly added packs:** ${addedList.length}`,
    `- **Removed (gray / license changed / dropped):** ${removedList.length}`,
    `- **New \`needs_review\` translations:** ${newNeedsReview.length}`,
    `- **Old versioned assets pruned (1 grace copy kept):** ${totalPruned}`,
    `- **Transient rebuild errors (previous pack kept):** ${transientFailures.length}`,
    `- **Skipped new white rows (no zip / sanity check):** ${skippedNew.length}`,
    `- **Catalog re-uploaded:** ${catalogChanged ? (opts.dryRun ? "dry-run (would upload)" : "yes") : "no (ETag preserved)"}`,
  ];
  if (updatedList.length > 0) {
    summaryLines.push(``, `### Updated`, ...updatedList.slice(0, 50).map((u) => `- \`${u.id}\`: v${u.from} → v${u.to} (\`${u.tag}\`)`));
  }
  if (addedList.length > 0) {
    summaryLines.push(``, `### Added`, ...addedList.slice(0, 50).map((a) => `- \`${a.id}\`: v${a.version} (\`${a.tag}\`)`));
  }
  if (removedList.length > 0) {
    summaryLines.push(``, `### Removed from Catalog`, ...removedList.map((r) => `- \`${r.id}\` (${r.name}): ${r.reason}`));
  }
  if (transientFailures.length > 0) {
    summaryLines.push(``, `### Transient Errors (Retained Previous Pack)`, ...transientFailures.slice(0, 25).map((f) => `- \`${f.id}\`: ${f.reason}`));
  }
  const summaryMd = summaryLines.join("\n") + "\n";
  console.log("\n" + summaryMd);
  if (opts.summaryFile) writeTextFileEnsuringDir(opts.summaryFile, summaryMd);

  if (opts.alertFile && (removedList.length > 0 || newNeedsReview.length > 0)) {
    const alertLines = [
      `Automated monthly World Mode catalog sync (${today}) flagged license/availability changes that need attention:`,
      ``,
    ];
    if (removedList.length > 0) {
      alertLines.push(
        `### Removed from \`catalog.json\` (${removedList.length})`,
        `These translations are no longer listed as freely redistributable or cleared on eBible.org and were automatically excluded from the live catalog:`,
        ...removedList.map((r) => `- \`${r.id}\` (${r.name}) — ${r.reason}`),
        ``
      );
    }
    if (newNeedsReview.length > 0) {
      alertLines.push(
        `### Newly Discovered \`needs_review\` Translations (${newNeedsReview.length})`,
        `These newly added white rows on eBible.org were NOT published because their license page requires review (e.g. No Derivatives or unclear terms):`,
        ...newNeedsReview.slice(0, 40).map((n) => `- \`${n.id}\` (${n.title}) — **${n.licenseName}** (${n.reason}) — ${n.sourceUrl}`),
        ``
      );
    }
    writeTextFileEnsuringDir(opts.alertFile, alertLines.join("\n") + "\n");
  }
}

async function runResumeSeed(opts: {
  forceAll: boolean;
  delayMs: number;
  concurrency: number;
  dryRun: boolean;
  seedCatalogPath: string;
}): Promise<void> {
  const politeWait = createPoliteWait(opts.delayMs);
  const seed = JSON.parse(readFileSync(opts.seedCatalogPath, "utf8")) as CatalogFile;
  const clearedPacks = seed.packs.filter((p) => p.cleared === true);
  console.log(
    `Loaded ${clearedPacks.length} cleared packs from ${opts.seedCatalogPath} (delay=${opts.delayMs}ms, concurrency=${opts.concurrency}, force=${opts.forceAll})`
  );

  const tags = Array.from(
    new Set([PRIMARY_WORLD_TAG, ...clearedPacks.map((p) => extractReleaseTagFromUrl(p.downloadUrl))])
  ).sort();
  const assetsByTag = new Map<string, Map<string, number>>();
  for (const tag of tags) {
    if (!opts.dryRun) {
      const label = tag === PRIMARY_WORLD_TAG ? "World Mode Catalog v1" : `World Mode Packs (${tag})`;
      ensureRelease(tag, label, "Cleared offline Bible packs from eBible.org referenced by catalog.json.");
    }
    const fullAssets = listAllReleaseAssetsViaApi(tag);
    assetsByTag.set(tag, fullAssets);
    console.log(`  Verified ${tag}: ${fullAssets.size} existing assets`);
  }
  const shardStats = computeShardStats(assetsByTag);

  const liveCatalog = await fetchLiveCatalog();
  const liveCatalogById = new Map<string, SyncCatalogEntry>();
  for (const p of liveCatalog?.packs ?? []) liveCatalogById.set(p.id, p);

  const workDir = resolve(".tmp-world-publish");
  rmSync(workDir, { recursive: true, force: true });
  mkdirSync(workDir, { recursive: true });

  const publishedEntries: SyncCatalogEntry[] = [];
  const failedIds: Array<{ id: string; reason: string }> = [];
  let cursor = 0;
  let uploadedCount = 0;
  let reusedCount = 0;

  const worker = async () => {
    while (true) {
      const idx = cursor++;
      if (idx >= clearedPacks.length) break;
      const entry = clearedPacks[idx];
      const tag = extractReleaseTagFromUrl(entry.downloadUrl);
      const filename = extractAssetFilenameFromUrl(entry.downloadUrl, entry.id);
      const remoteSize = assetsByTag.get(tag)?.get(filename);
      const liveMeta = liveCatalogById.get(entry.id);

      if (!opts.forceAll && remoteSize !== undefined) {
        if (liveMeta && liveMeta.sizeBytes === remoteSize && liveMeta.sha256) {
          publishedEntries.push({ ...entry, ...liveMeta, cleared: true });
          reusedCount++;
          continue;
        }
        if (entry.sizeBytes === remoteSize && entry.sha256) {
          publishedEntries.push(entry);
          reusedCount++;
          continue;
        }
      }

      const tid = extractSourceTranslationId(entry);
      const res = await buildAndUploadPack({
        tid,
        packId: entry.id,
        abbr: entry.abbreviation,
        name: entry.name,
        language: entry.language,
        languageName: entry.languageName,
        countries: entry.countries,
        licenseName: entry.licenseName,
        licenseUrl: entry.licenseUrl,
        licenseText: entry.licenseText,
        creditText: entry.creditText,
        sourceUrl: entry.sourceUrl,
        releaseDate: entry.releaseDate,
        packVersion: entry.packVersion,
        textDirection: entry.textDirection,
        filename,
        preferredTag: tag,
        workDir,
        assetsByTag,
        shardStats,
        politeWait,
        pruneOlder: false,
        dryRun: opts.dryRun,
      });

      if (res.ok) {
        publishedEntries.push(res.entry);
        uploadedCount++;
      } else {
        failedIds.push({ id: entry.id, reason: res.reason });
      }
      const done = uploadedCount + reusedCount + failedIds.length;
      if (done % 20 === 0 || done === clearedPacks.length) {
        console.log(
          `[${done}/${clearedPacks.length}] uploaded=${uploadedCount} reused=${reusedCount} failed=${failedIds.length}`
        );
      }
    }
  };

  await Promise.all(Array.from({ length: opts.concurrency }, () => worker()));

  publishedEntries.sort((a, b) => a.id.localeCompare(b.id));
  const outCatalog: CatalogFile = {
    schemaVersion: 1,
    updatedAt: new Date().toISOString().slice(0, 10),
    packs: publishedEntries,
  };
  if (!opts.dryRun) {
    const outCatalogPath = join(workDir, "catalog.json");
    writeFileSync(outCatalogPath, JSON.stringify(outCatalog, null, 2) + "\n", "utf8");
    const catOk = await uploadAssetWithRetry(PRIMARY_WORLD_TAG, outCatalogPath);
    if (!catOk) throw new Error("Failed uploading master catalog.json to world-catalog-v1");
  }
  rmSync(workDir, { recursive: true, force: true });

  console.log(`\n=== PUBLISH COMPLETE ===`);
  console.log(`Published live: ${publishedEntries.length} (uploaded=${uploadedCount}, reused=${reusedCount})`);
  console.log(`Failed: ${failedIds.length}`);
  if (failedIds.length > 0 && publishedEntries.length < clearedPacks.length * 0.9) {
    process.exit(1);
  }
}

async function main() {
  const argv = process.argv.slice(2);
  const syncEbible = argv.includes("--sync-ebible");
  const forceAll = argv.includes("--force");
  const dryRun = argv.includes("--dry-run");
  const delayMs = Math.max(80, Number(getArgValue(argv, "--delay-ms")) || 200);
  const concurrency = Math.min(4, Math.max(1, Number(getArgValue(argv, "--concurrency")) || 3));
  const seedCatalogPath = resolve(getArgValue(argv, "--catalog") ?? "world-catalog/catalog.json");
  const needsReviewPath = resolve(getArgValue(argv, "--needs-review") ?? "world-catalog/needs_review.json");
  const outCatalogPath = getArgValue(argv, "--out-catalog");
  const outNeedsReviewPath = getArgValue(argv, "--out-needs-review");
  const summaryFile = getArgValue(argv, "--summary-file");
  const alertFile = getArgValue(argv, "--alert-file");

  if (syncEbible) {
    await runSyncEbible({
      forceAll,
      delayMs,
      concurrency,
      dryRun,
      seedCatalogPath,
      needsReviewPath,
      outCatalogPath,
      outNeedsReviewPath,
      summaryFile,
      alertFile,
    });
  } else {
    await runResumeSeed({
      forceAll,
      delayMs,
      concurrency,
      dryRun,
      seedCatalogPath,
    });
  }
}

if (import.meta.main) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
