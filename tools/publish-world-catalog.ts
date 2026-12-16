#!/usr/bin/env bun
/**
 * tools/publish-world-catalog.ts
 *
 * Resumable, polite publisher that reads the already-triaged `cleared: true`
 * entries from `world-catalog/catalog.json`, builds any missing `.sqlite` packs
 * from eBible.org (using exact vetted license/credit metadata — never adding
 * gray or `needs_review` translations), uploads them to their shard release tags
 * (`world-catalog-v1`, `world-catalog-v1-p2`, `world-catalog-v1-p3`) on
 * `calvaryarmies/Lifestone-church-ai` with `make_latest=false`, and finally
 * publishes the exact matching `catalog.json` to `world-catalog-v1`.
 */

import { Database } from "bun:sqlite";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { buildWorldPack } from "./build-pack";

const REPO = "calvaryarmies/Lifestone-church-ai";
const PRIMARY_TAG = "world-catalog-v1";
const USER_AGENT =
  "Lifestone-Bible-Pack-Builder/1.3.7 (+https://github.com/calvaryarmies/Lifestone-church-ai; free-open-source-church-software)";

interface CatalogEntry {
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

interface CatalogFile {
  schemaVersion: number;
  updatedAt: string;
  packs: CatalogEntry[];
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function extractReleaseTag(downloadUrl: string): string {
  const m = downloadUrl.match(/\/releases\/download\/([^/]+)\//);
  return m ? m[1] : PRIMARY_TAG;
}

function extractSourceTranslationId(entry: CatalogEntry): string {
  const m = entry.sourceUrl.match(/[?&]id=([^&]+)/);
  if (m && m[1]) return decodeURIComponent(m[1]).trim();
  return entry.id;
}

function ghExec(args: string[]): { ok: boolean; stdout: string; stderr: string } {
  const res = spawnSync("gh", args, {
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  });
  return {
    ok: res.status === 0,
    stdout: res.stdout ?? "",
    stderr: res.stderr ?? "",
  };
}

function ensureRelease(tag: string, title: string, notes: string): Map<string, number> {
  const view = ghExec([
    "release",
    "view",
    tag,
    "--repo",
    REPO,
    "--json",
    "assets",
  ]);
  if (view.ok) {
    const parsed = JSON.parse(view.stdout) as { assets?: Array<{ name: string; size: number }> };
    const map = new Map<string, number>();
    for (const a of parsed.assets ?? []) {
      map.set(a.name, a.size);
    }
    console.log(`Release ${tag}: exists (${map.size} existing assets)`);
    return map;
  }

  console.log(`Creating release ${tag} (latest=false)...`);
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
  return new Map<string, number>();
}

function listAllReleaseAssetsViaApi(tag: string): Map<string, number> {
  const relRes = ghExec([
    "api",
    `repos/${REPO}/releases/tags/${tag}`,
    "--jq",
    ".id",
  ]);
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

function unzipArchive(zipPath: string, destDir: string): boolean {
  rmSync(destDir, { recursive: true, force: true });
  mkdirSync(destDir, { recursive: true });
  if (process.platform === "win32") {
    return spawnSync("tar", ["-xf", zipPath, "-C", destDir], { stdio: "pipe" }).status === 0;
  }
  return spawnSync("unzip", ["-qq", "-o", zipPath, "-d", destDir], { stdio: "pipe" }).status === 0;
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

function sanityCheckPack(packPath: string, expectedRtl: boolean): { ok: boolean; reason?: string } {
  const db = new Database(packPath, { readonly: true });
  try {
    const books = db.query("SELECT book_number FROM books").all();
    if (books.length === 0) return { ok: false, reason: "0 books" };
    const total = (db.query("SELECT COUNT(*) as c FROM verses").get() as { c: number } | null)?.c ?? 0;
    if (total < 15) return { ok: false, reason: `too few verses (${total})` };
    const empty =
      (db.query("SELECT COUNT(*) as c FROM verses WHERE length(trim(text)) = 0").get() as { c: number } | null)
        ?.c ?? 0;
    if (empty > 0) return { ok: false, reason: `${empty} empty verses` };
    if (expectedRtl) {
      const sample = db.query("SELECT text FROM verses LIMIT 25").all() as Array<{ text: string }>;
      const combined = sample.map((s) => s.text).join(" ");
      if (!/[\u0590-\u07BF\u07C0-\u07FF\uFB1D-\uFDFF\uFE70-\uFEFF\u{1E900}-\u{1E95F}]/u.test(combined)) {
        return { ok: false, reason: "missing RTL glyphs" };
      }
    }
    return { ok: true };
  } finally {
    db.close();
  }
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

async function fetchLiveCatalog(): Promise<Map<string, CatalogEntry>> {
  const map = new Map<string, CatalogEntry>();
  try {
    const url = `https://github.com/${REPO}/releases/download/${PRIMARY_TAG}/catalog.json`;
    const res = await fetch(url, { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(20_000) });
    if (!res.ok) return map;
    const parsed = (await res.json()) as CatalogFile;
    for (const p of parsed.packs ?? []) {
      map.set(p.id, p);
    }
    console.log(`Loaded live catalog.json (${map.size} entries) for resume verification.`);
  } catch {
    // First publish or unreachable
  }
  return map;
}

async function main() {
  const argv = process.argv.slice(2);
  const forceAll = argv.includes("--force");
  const delayArgIdx = argv.indexOf("--delay-ms");
  const delayMs = delayArgIdx !== -1 ? Math.max(80, Number(argv[delayArgIdx + 1]) || 200) : 200;
  const concArgIdx = argv.indexOf("--concurrency");
  const concurrency = concArgIdx !== -1 ? Math.min(4, Math.max(1, Number(argv[concArgIdx + 1]) || 3)) : 3;

  const catalogPath = resolve("world-catalog/catalog.json");
  const seed = JSON.parse(readFileSync(catalogPath, "utf8")) as CatalogFile;
  const clearedPacks = seed.packs.filter((p) => p.cleared === true);
  console.log(`Loaded ${clearedPacks.length} cleared packs from ${catalogPath} (delay=${delayMs}ms, concurrency=${concurrency}, force=${forceAll})`);

  const tags = Array.from(new Set([PRIMARY_TAG, ...clearedPacks.map((p) => extractReleaseTag(p.downloadUrl))])).sort();
  const assetsByTag = new Map<string, Map<string, number>>();
  for (const tag of tags) {
    const label = tag === PRIMARY_TAG ? "World Mode Catalog v1" : `World Mode Packs (${tag})`;
    ensureRelease(tag, label, "Cleared offline Bible packs from eBible.org referenced by catalog.json.");
    const fullAssets = listAllReleaseAssetsViaApi(tag);
    assetsByTag.set(tag, fullAssets);
    console.log(`  Verified ${tag}: ${fullAssets.size} existing assets`);
  }

  const liveCatalogById = await fetchLiveCatalog();

  const workDir = resolve(".tmp-world-publish");
  rmSync(workDir, { recursive: true, force: true });
  mkdirSync(workDir, { recursive: true });

  const publishedEntries: CatalogEntry[] = [];
  const failedIds: Array<{ id: string; reason: string }> = [];
  let cursor = 0;
  let uploadedCount = 0;
  let reusedCount = 0;

  let lastFetchAt = 0;
  const politeWait = async () => {
    const now = Date.now();
    const wait = Math.max(0, lastFetchAt + delayMs - now);
    lastFetchAt = now + wait;
    if (wait > 0) await sleep(wait);
  };

  const worker = async () => {
    while (true) {
      const idx = cursor++;
      if (idx >= clearedPacks.length) break;
      const entry = clearedPacks[idx];
      const tag = extractReleaseTag(entry.downloadUrl);
      const filename = `${entry.id}.sqlite`;
      const existingAssets = assetsByTag.get(tag) ?? new Map<string, number>();
      const remoteSize = existingAssets.get(filename);
      const liveMeta = liveCatalogById.get(entry.id);

      // Fast resume: if exact file size already exists on the target release AND matches live catalog or seed
      if (!forceAll && remoteSize !== undefined) {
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
      const itemDir = join(workDir, entry.id);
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
            failedIds.push({ id: entry.id, reason: `Neither _usfm.zip nor _vpl.zip found for ${tid}` });
            continue;
          }
          format = "vpl";
          zipPath = vplZip;
        }

        if (!unzipArchive(zipPath, extractDir)) {
          failedIds.push({ id: entry.id, reason: "Failed extracting zip archive" });
          continue;
        }

        let inputTarget = extractDir;
        if (format === "vpl") {
          const vplFiles = readdirSync(extractDir).filter((f) => /\.(txt|vpl)$/i.test(f));
          if (vplFiles.length === 0) {
            failedIds.push({ id: entry.id, reason: "No VPL file inside _vpl.zip" });
            continue;
          }
          inputTarget = join(extractDir, vplFiles[0]);
        }

        const expectedRtl = entry.textDirection.toLowerCase() === "rtl";
        const built = buildWorldPack({
          input: inputTarget,
          format,
          output: outSqlite,
          id: entry.id,
          abbr: entry.abbreviation,
          name: entry.name,
          language: entry.language,
          "language-name": entry.languageName,
          countries: entry.countries.length > 0 ? entry.countries.join(",") : "ZZ",
          "license-name": entry.licenseName,
          "license-url": entry.licenseUrl,
          "license-text": entry.licenseText,
          "credit-text": entry.creditText,
          "source-url": entry.sourceUrl,
          "release-date": entry.releaseDate,
          "pack-version": entry.packVersion,
          "text-direction": expectedRtl ? "rtl" : "ltr",
          cleared: "true",
        });

        const check = sanityCheckPack(outSqlite, expectedRtl);
        if (!check.ok) {
          failedIds.push({ id: entry.id, reason: `Sanity check failed: ${check.reason}` });
          continue;
        }

        const uploaded = await uploadAssetWithRetry(tag, outSqlite);
        if (!uploaded) {
          failedIds.push({ id: entry.id, reason: `gh release upload failed for ${tag}` });
          continue;
        }

        const actualSize = statSync(outSqlite).size;
        publishedEntries.push({
          ...entry,
          coverage: built.coverage,
          sha256: built.sha256,
          sizeBytes: actualSize,
          bookCount: built.bookCount,
          verseCount: built.verseCount,
          contentChecksum: built.contentChecksum,
          cleared: true,
        });
        uploadedCount++;
        const done = uploadedCount + reusedCount + failedIds.length;
        if (done % 20 === 0 || done === clearedPacks.length) {
          console.log(
            `[${done}/${clearedPacks.length}] uploaded=${uploadedCount} reused=${reusedCount} failed=${failedIds.length} (last: ${entry.id} -> ${tag})`
          );
        }
      } catch (err) {
        failedIds.push({ id: entry.id, reason: err instanceof Error ? err.message : String(err) });
      } finally {
        rmSync(itemDir, { recursive: true, force: true });
      }
    }
  };

  await Promise.all(Array.from({ length: concurrency }, () => worker()));

  publishedEntries.sort((a, b) => a.id.localeCompare(b.id));
  const outCatalog: CatalogFile = {
    schemaVersion: 1,
    updatedAt: new Date().toISOString().slice(0, 10),
    packs: publishedEntries,
  };
  const outCatalogPath = join(workDir, "catalog.json");
  writeFileSync(outCatalogPath, JSON.stringify(outCatalog, null, 2), "utf8");

  console.log(`\nUploading updated catalog.json (${publishedEntries.length} verified live packs) to ${PRIMARY_TAG}...`);
  const catOk = await uploadAssetWithRetry(PRIMARY_TAG, outCatalogPath);
  if (!catOk) {
    throw new Error("Failed uploading master catalog.json to world-catalog-v1");
  }

  rmSync(workDir, { recursive: true, force: true });

  console.log(`\n=== PUBLISH COMPLETE ===`);
  console.log(`Published live: ${publishedEntries.length} (uploaded=${uploadedCount}, reused=${reusedCount})`);
  console.log(`Failed: ${failedIds.length}`);
  if (failedIds.length > 0) {
    for (const f of failedIds.slice(0, 30)) {
      console.warn(`  FAIL ${f.id}: ${f.reason}`);
    }
    if (publishedEntries.length < clearedPacks.length * 0.9) {
      process.exit(1);
    }
  }
}

await main();
