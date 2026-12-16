#!/usr/bin/env bun
/**
 * tools/sync-ebible.ts
 *
 * Polite, cached, resumable eBible.org bulk pack builder & license triage pipeline.
 *
 * Sources:
 *  - https://ebible.org/Scriptures/translations.csv (canonical machine-readable index)
 *  - https://ebible.org/find/ (exact white `class='redist'` vs gray `class='restricted'` + territory ISO codes)
 *  - https://ebible.org/<id>/copr.htm (per-translation verbatim copyright & license page)
 *  - https://ebible.org/Scriptures/<id>_usfm.zip (or _vpl.zip fallback)
 *
 * Never includes gray (non-redistributable) translations.
 * Triages No-Derivatives ("ND") or unclear licenses into needs_review.json.
 */

import { Database } from "bun:sqlite";
import { spawnSync } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { buildWorldPack, type BuildPackResult } from "./build-pack";

const USER_AGENT =
  "Lifestone-Bible-Pack-Builder/1.2.0 (+https://github.com/calvaryarmies/Lifestone-church-ai; free-open-source-church-software)";
export const TRANSLATIONS_CSV_URL = "https://ebible.org/Scriptures/translations.csv";
export const FIND_INDEX_URL = "https://ebible.org/find/";
const GITHUB_REPO = "calvaryarmies/Lifestone-church-ai";
const PRIMARY_RELEASE_TAG = "world-catalog-v1";
const MAX_ASSETS_PER_RELEASE = 850;
const MAX_BYTES_PER_RELEASE = 1.6 * 1024 * 1024 * 1024; // ~1.6 GiB headroom below GitHub limits

interface CliOpts {
  phase: "triage" | "all";
  delayMs: number;
  concurrency: number;
  cacheDir: string;
  packsDir: string;
  outDir: string;
  limit: number | null;
  onlyIds: Set<string> | null;
}

export interface CsvRow {
  languageCode: string;
  translationId: string;
  languageName: string;
  languageNameInEnglish: string;
  dialect: string;
  title: string;
  description: string;
  Redistributable: string;
  Copyright: string;
  UpdateDate: string;
  publicationURL: string;
  OTbooks: string;
  NTbooks: string;
  DCbooks: string;
  textDirection: string;
  downloadable: string;
  shortTitle: string;
  script: string;
  sourceDate: string;
}

export interface FindRow {
  id: string;
  isWhite: boolean;
  htmlClass: string;
  countries: string[];
  territoryNames: string[];
}

export interface LicenseTriage {
  status: "cleared" | "needs_review";
  licenseName: string;
  licenseUrl: string;
  creditText: string;
  licenseText: string;
  reason: string;
}

interface ReviewItem {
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

interface SkippedItem {
  id: string;
  language: string;
  title: string;
  stage: string;
  reason: string;
}

function parseArgs(): CliOpts {
  const argv = process.argv.slice(2);
  const map: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) continue;
    const eq = a.indexOf("=");
    if (eq !== -1) {
      map[a.slice(2, eq)] = a.slice(eq + 1);
    } else if (argv[i + 1] && !argv[i + 1].startsWith("--")) {
      map[a.slice(2)] = argv[i + 1];
      i++;
    } else {
      map[a.slice(2)] = "true";
    }
  }
  return {
    phase: map.phase === "triage" ? "triage" : "all",
    delayMs: Math.max(80, parseInt(map["delay-ms"] || "150", 10) || 150),
    concurrency: Math.min(4, Math.max(1, parseInt(map.concurrency || "3", 10) || 3)),
    cacheDir: resolve(map["cache-dir"] || ".cache/ebible"),
    packsDir: resolve(map["packs-dir"] || "world-catalog/packs"),
    outDir: resolve(map["out-dir"] || "world-catalog"),
    limit: map.limit ? Math.max(1, parseInt(map.limit, 10)) : null,
    onlyIds: map.ids
      ? new Set(
          map.ids
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean)
        )
      : null,
  };
}

function parseCsvRow(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

export function parseCsv(raw: string): CsvRow[] {
  const lines = raw.replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];
  const headers = parseCsvRow(lines[0]);
  return lines.slice(1).map((line) => {
    const vals = parseCsvRow(line);
    const obj: Record<string, string> = {};
    headers.forEach((h, i) => {
      obj[h] = vals[i] ?? "";
    });
    return obj as unknown as CsvRow;
  });
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, " ")
    .replace(/&copy;/gi, "©")
    .replace(/&reg;/gi, "®")
    .replace(/&trade;/gi, "™")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, d) => {
      const code = Number(d);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : "";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => {
      const code = parseInt(h, 16);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : "";
    });
}

export function extractFindIndexRows(html: string): Map<string, FindRow> {
  const map = new Map<string, FindRow>();
  const trRegex = /<tr([^>]*)>([\s\S]*?)<\/tr>/gi;
  let m: RegExpExecArray | null;
  while ((m = trRegex.exec(html)) !== null) {
    const attrs = m[1];
    const body = m[2];
    const idMatch = body.match(/details\.php\?id=([A-Za-z0-9_-]+)/);
    if (!idMatch) continue;
    const id = idMatch[1];
    const clsMatch = attrs.match(/class=['"]([^'"]+)['"]/i);
    const htmlClass = (clsMatch?.[1] ?? "").trim();
    const isWhite = htmlClass.split(/\s+/).includes("redist");
    const countries = Array.from(
      new Set(
        Array.from(body.matchAll(/country\.php\?c=([A-Z]{2})/gi)).map((c) => c[1].toUpperCase())
      )
    );
    const territories = Array.from(
      body.matchAll(/<a[^>]*country\.php\?c=[A-Z]{2}[^>]*>([\s\S]*?)<\/a>/gi)
    ).map((t) => decodeHtmlEntities(t[1].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim());

    const prev = map.get(id);
    if (prev) {
      for (const c of countries) {
        if (!prev.countries.includes(c)) prev.countries.push(c);
      }
      for (const tn of territories) {
        if (tn && !prev.territoryNames.includes(tn)) prev.territoryNames.push(tn);
      }
      prev.isWhite = prev.isWhite && isWhite;
    } else {
      map.set(id, {
        id,
        isWhite,
        htmlClass,
        countries,
        territoryNames: territories.filter(Boolean),
      });
    }
  }
  return map;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let nextSlotPromise: Promise<void> = Promise.resolve();
let nextSlotTime = 0;

function reserveRateSlot(delayMs: number): Promise<void> {
  const prev = nextSlotPromise;
  let release!: () => void;
  nextSlotPromise = new Promise<void>((r) => {
    release = r;
  });
  return prev.then(async () => {
    const now = Date.now();
    const wait = nextSlotTime - now;
    if (wait > 0) await sleep(wait);
    nextSlotTime = Date.now() + delayMs;
    release();
  });
}

async function politeFetch(
  url: string,
  delayMs: number,
  timeoutMs = 20000,
  extraHeaders?: Record<string, string>
): Promise<Response> {
  for (let attempt = 0; attempt < 3; attempt++) {
    await reserveRateSlot(delayMs);

    try {
      const resp = await fetch(url, {
        headers: { "User-Agent": USER_AGENT, ...(extraHeaders ?? {}) },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (resp.status === 429 || resp.status >= 500) {
        await sleep(delayMs * (attempt + 2) * 4);
        continue;
      }
      return resp;
    } catch {
      await sleep(delayMs * (attempt + 2) * 3);
    }
  }
  throw new Error(`HTTP request failed after retries: ${url}`);
}

async function fetchCachedText(url: string, cacheFile: string, delayMs: number): Promise<string | null> {
  if (existsSync(cacheFile) && statSync(cacheFile).size > 0) {
    return readFileSync(cacheFile, "utf8");
  }
  const missFile = `${cacheFile}.404`;
  if (existsSync(missFile)) {
    return null;
  }
  const resp = await politeFetch(url, delayMs, 25000);
  if (resp.status === 404) {
    mkdirSync(join(cacheFile, ".."), { recursive: true });
    writeFileSync(missFile, "404\n", "utf8");
    return null;
  }
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status} for ${url}`);
  }
  const text = await Promise.race([
    resp.text(),
    new Promise<never>((_, rej) => setTimeout(() => rej(new Error(`Body timeout: ${url}`)), 25000)),
  ]);
  mkdirSync(join(cacheFile, ".."), { recursive: true });
  const tmp = `${cacheFile}.tmp`;
  writeFileSync(tmp, text, "utf8");
  renameSync(tmp, cacheFile);
  return text;
}

async function fetchCachedBinary(url: string, cacheFile: string, delayMs: number): Promise<boolean> {
  if (existsSync(cacheFile) && statSync(cacheFile).size > 100) {
    return true;
  }
  const missFile = `${cacheFile}.404`;
  if (existsSync(missFile)) {
    return false;
  }

  mkdirSync(join(cacheFile, ".."), { recursive: true });
  const partFile = `${cacheFile}.part`;

  for (let attempt = 0; attempt < 4; attempt++) {
    const existingBytes = existsSync(partFile) ? statSync(partFile).size : 0;
    const headers: Record<string, string> = existingBytes > 0 ? { Range: `bytes=${existingBytes}-` } : {};

    await reserveRateSlot(delayMs);
    const controller = new AbortController();
    let idleTimer = setTimeout(() => controller.abort(), 35000);
    const resetIdle = () => {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => controller.abort(), 35000);
    };

    try {
      const resp = await fetch(url, {
        headers: { "User-Agent": USER_AGENT, ...headers },
        signal: controller.signal,
      });

      if (resp.status === 404) {
        clearTimeout(idleTimer);
        rmSync(partFile, { force: true });
        writeFileSync(missFile, "404\n", "utf8");
        return false;
      }

      if (resp.status === 416) {
        clearTimeout(idleTimer);
        // Either already complete or stale offset: clear .part and retry cleanly
        rmSync(partFile, { force: true });
        continue;
      }

      if (resp.status === 429 || resp.status >= 500) {
        clearTimeout(idleTimer);
        await sleep(delayMs * (attempt + 2) * 5);
        continue;
      }

      if (!resp.ok || !resp.body) {
        clearTimeout(idleTimer);
        throw new Error(`HTTP ${resp.status} for ${url}`);
      }

      const isResumed = existingBytes > 0 && resp.status === 206;
      if (!isResumed && existingBytes > 0) {
        rmSync(partFile, { force: true });
      }

      const reader = resp.body.getReader();
      while (true) {
        resetIdle();
        const { done, value } = await reader.read();
        if (done) break;
        if (value && value.byteLength > 0) {
          appendFileSync(partFile, Buffer.from(value));
        }
      }
      clearTimeout(idleTimer);

      const finalSize = existsSync(partFile) ? statSync(partFile).size : 0;
      if (finalSize < 100) {
        rmSync(partFile, { force: true });
        return false;
      }
      renameSync(partFile, cacheFile);
      return true;
    } catch {
      clearTimeout(idleTimer);
      await sleep(delayMs * (attempt + 2) * 3);
    }
  }

  throw new Error(`Download stalled or failed after resume retries: ${url}`);
}

function extractCoprSections(coprHtml: string, row: CsvRow): {
  licenseText: string;
  creditText: string;
  urls: string[];
} {
  // Remove head, nav bars (<ul class='tnav'>...</ul>), scripts/styles, and Haiola footer/tiny links
  let body = coprHtml;
  const bodyMatch = body.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  if (bodyMatch) body = bodyMatch[1];

  body = body
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<ul[^>]*class=['"]?tnav['"]?[^>]*>[\s\S]*?<\/ul>/gi, "")
    .replace(/<div[^>]*class=['"]?fine['"]?[^>]*>[\s\S]*?<\/div>/gi, "")
    .replace(/<div[^>]*class=['"]?footnote['"]?[^>]*>[\s\S]*?<\/div>/gi, "");

  // Collect all HTTP links from copr content
  const urls = Array.from(
    new Set(Array.from(body.matchAll(/href=['"](https?:\/\/[^'"]+)['"]/gi)).map((m) => m[1]))
  );

  // Convert structural tags to newlines and clean whitespace line by line
  const plain = decodeHtmlEntities(
    body
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|li|h[1-6]|div|tr)>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
  )
    .split(/\r?\n/)
    .map((l) => l.replace(/[\x00-\x09\x0b-\x1f\u202a-\u202e]+/g, "").replace(/[ \t]+/g, " ").trim())
    .filter((l) => l.length > 0 && l !== "^" && l !== "<" && l !== ">");

  // Drop duplicate consecutive identical lines (copr headers repeat title)
  const deduped: string[] = [];
  for (const line of plain) {
    if (deduped[deduped.length - 1] !== line) {
      deduped.push(line);
    }
  }

  const licenseText = deduped.join("\n").slice(0, 28000);
  const titleLine = row.title || row.shortTitle || deduped[0] || row.translationId;
  const copyrightLine =
    deduped.find((l) => /copyright\s*©|public domain|creative commons/i.test(l)) ||
    row.Copyright ||
    "See license notice";
  const licenseSummaryLine = deduped.find((l) =>
    /(creative commons|public domain|cc\s*by|cc0)/i.test(l)
  );
  const creditParts = [titleLine, copyrightLine];
  if (licenseSummaryLine && licenseSummaryLine !== copyrightLine) {
    creditParts.push(licenseSummaryLine);
  }
  creditParts.push(`https://ebible.org/${row.translationId}/copr.htm`);

  return {
    licenseText,
    creditText: Array.from(new Set(creditParts)).join(" — ").slice(0, 4000),
    urls,
  };
}

export function triageCoprLicense(
  coprHtml: string | null,
  row: CsvRow
): LicenseTriage {
  const coprUrl = `https://ebible.org/${row.translationId}/copr.htm`;
  if (!coprHtml || coprHtml.trim().length < 20) {
    return {
      status: "needs_review",
      licenseName: "Missing License Page",
      licenseUrl: coprUrl,
      creditText: `${row.title || row.translationId} — ${row.Copyright}`,
      licenseText: row.Copyright || "copr.htm returned empty or 404",
      reason: "Missing or unreachable per-translation copr.htm license page",
    };
  }

  const { licenseText, creditText, urls } = extractCoprSections(coprHtml, row);
  const lower = licenseText.toLowerCase();
  const urlLower = urls.join(" ").toLowerCase();

  // 1. STRICT "No Derivatives" & Prohibitive Terms Gate (multilingual) -> ALWAYS needs_review (Rule #4)
  if (
    lower.includes("no derivatives") ||
    lower.includes("no-derivatives") ||
    lower.includes("no derivative") ||
    lower.includes("noderivs") ||
    lower.includes("noderivatives") ||
    lower.includes("pas de modification") ||
    lower.includes("sin obra derivada") ||
    lower.includes("sin obras derivadas") ||
    lower.includes("sem obra derivada") ||
    lower.includes("sem obras derivadas") ||
    lower.includes("geen afgeleide") ||
    lower.includes("keine bearbeitung") ||
    lower.includes("/licenses/by-nc-nd/") ||
    lower.includes("/licenses/by-nd/") ||
    urlLower.includes("/licenses/by-nc-nd/") ||
    urlLower.includes("/licenses/by-nd/") ||
    /\bcc\s*by-nc-nd\b/i.test(lower) ||
    /\bcc\s*by-nd\b/i.test(lower) ||
    lower.includes("you may not alter, transform") ||
    lower.includes("you may not modify") ||
    lower.includes("do not change any of the words")
  ) {
    const ndUrl =
      urls.find((u) => /creativecommons\.org\/licenses\/by-(?:nc-)?nd/i.test(u)) || coprUrl;
    const isNcNd =
      lower.includes("noncommercial") ||
      lower.includes("non-commercial") ||
      urlLower.includes("by-nc-nd");
    return {
      status: "needs_review",
      licenseName: isNcNd ? "CC BY-NC-ND (No Derivatives)" : "CC BY-ND (No Derivatives)",
      licenseUrl: ndUrl,
      creditText,
      licenseText,
      reason: 'Contains "No Derivatives" / no-modification restriction',
    };
  }

  // 2. Ambiguous / All Rights Reserved without overriding open CC/PD grant
  const hasExplicitCcOrPd =
    /creativecommons\.org\/(?:licenses|publicdomain)/i.test(urlLower) ||
    /\bcreative commons\b/i.test(lower) ||
    /\bpublic domain\b/i.test(lower) ||
    /\bcc0\b/i.test(lower);

  if (!hasExplicitCcOrPd && /all rights reserved/i.test(lower)) {
    return {
      status: "needs_review",
      licenseName: "All Rights Reserved / Unclear",
      licenseUrl: coprUrl,
      creditText,
      licenseText,
      reason: 'Contains "All Rights Reserved" without clear open license or CC grant',
    };
  }

  // 3. Identify Cleared Licenses cleanly
  // Priority order matters: check CC BY-NC-SA before CC BY-SA before CC BY!
  if (
    urlLower.includes("/publicdomain/zero/") ||
    /\bcc0\b|creative commons zero|cc zero/i.test(lower)
  ) {
    const lUrl =
      urls.find((u) => /creativecommons\.org\/publicdomain\/zero/i.test(u)) ||
      "https://creativecommons.org/publicdomain/zero/1.0/";
    return {
      status: "cleared",
      licenseName: "CC0 1.0 Public Domain Dedication",
      licenseUrl: lUrl,
      creditText,
      licenseText,
      reason: "CC0 dedication",
    };
  }

  if (
    urlLower.includes("/licenses/by-nc-sa/") ||
    /attribution[-\s]+non-?commercial[-\s]+share-?alike|\bcc\s*by-nc-sa\b/i.test(lower)
  ) {
    const lUrl =
      urls.find((u) => /creativecommons\.org\/licenses\/by-nc-sa/i.test(u)) ||
      "https://creativecommons.org/licenses/by-nc-sa/4.0/";
    return {
      status: "cleared",
      licenseName: "CC BY-NC-SA 4.0",
      licenseUrl: lUrl,
      creditText,
      licenseText,
      reason: "Non-commercial free redistribution explicitly permitted (CC BY-NC-SA)",
    };
  }

  if (
    urlLower.includes("/licenses/by-nc/") ||
    /attribution[-\s]+non-?commercial|\bcc\s*by-nc\b/i.test(lower)
  ) {
    const lUrl =
      urls.find((u) => /creativecommons\.org\/licenses\/by-nc\//i.test(u)) ||
      "https://creativecommons.org/licenses/by-nc/4.0/";
    return {
      status: "cleared",
      licenseName: "CC BY-NC 4.0",
      licenseUrl: lUrl,
      creditText,
      licenseText,
      reason: "Non-commercial free redistribution explicitly permitted (CC BY-NC)",
    };
  }

  if (
    urlLower.includes("/licenses/by-sa/") ||
    /attribution[-\s]+share-?alike|\bcc\s*by-sa\b/i.test(lower)
  ) {
    const lUrl =
      urls.find((u) => /creativecommons\.org\/licenses\/by-sa/i.test(u)) ||
      "https://creativecommons.org/licenses/by-sa/4.0/";
    return {
      status: "cleared",
      licenseName: "CC BY-SA 4.0",
      licenseUrl: lUrl,
      creditText,
      licenseText,
      reason: "CC BY-SA open redistribution license",
    };
  }

  if (
    urlLower.includes("/licenses/by/") ||
    /creative commons attribution(?:\s+\d+\.\d+)?(?:\s+international)?(?:\s+license)?/i.test(lower) ||
    /\bcc\s*by\s*\d\.\d\b/i.test(lower)
  ) {
    const lUrl =
      urls.find((u) => /creativecommons\.org\/licenses\/by\//i.test(u)) ||
      "https://creativecommons.org/licenses/by/4.0/";
    return {
      status: "cleared",
      licenseName: "CC BY 4.0",
      licenseUrl: lUrl,
      creditText,
      licenseText,
      reason: "CC BY open redistribution license",
    };
  }

  if (
    /\bpublic domain\b/i.test(lower) ||
    /\bpublic domain\b/i.test(row.Copyright) ||
    urlLower.includes("/publicdomain/mark/") ||
    lower.includes("not copyrighted") ||
    lower.includes("no copyright restriction")
  ) {
    const lUrl =
      urls.find((u) => /creativecommons\.org\/publicdomain/i.test(u)) || coprUrl;
    return {
      status: "cleared",
      licenseName: "Public Domain",
      licenseUrl: lUrl,
      creditText,
      licenseText,
      reason: "Public Domain",
    };
  }

  // Non-CC explicit free non-commercial redistribution clause
  if (
    (lower.includes("you have permission to share and redistribute") ||
      lower.includes("may be freely copied") ||
      lower.includes("freely redistributed") ||
      lower.includes("you may copy and redistribute") ||
      lower.includes("you are free to copy") ||
      lower.includes("free to download and share")) &&
    !lower.includes("written permission") &&
    !lower.includes("permission of the copyright owner") &&
    !lower.includes("not be redistributed")
  ) {
    return {
      status: "cleared",
      licenseName: lower.includes("noncommercial") || lower.includes("non-commercial")
        ? "Free Non-Commercial Redistribution License"
        : "Open Redistribution License",
      licenseUrl: coprUrl,
      creditText,
      licenseText,
      reason: "Explicit redistribution grant without ND restriction",
    };
  }

  return {
    status: "needs_review",
    licenseName: "Unclear Terms",
    licenseUrl: coprUrl,
    creditText,
    licenseText,
    reason: "License terms unclear or could not verify redistribution without ND",
  };
}

export function sanityCheckPack(packPath: string, expectedRtl: boolean): { ok: true } | { ok: false; reason: string } {
  const db = new Database(packPath, { readonly: true });
  try {
    const books = db.query("SELECT book_number, name, testament FROM books ORDER BY book_number ASC").all() as Array<{
      book_number: number;
      name: string;
      testament: string;
    }>;
    if (books.length === 0) {
      return { ok: false, reason: "Sanity check failed: 0 books in pack" };
    }
    const countRow = db
      .query("SELECT COUNT(*) as total FROM verses")
      .get() as { total: number } | null;
    const total = countRow?.total ?? 0;
    if (total < 15) {
      return { ok: false, reason: `Sanity check failed: too few verses (${total})` };
    }

    const emptyRow = db
      .query("SELECT COUNT(*) as cnt FROM verses WHERE length(trim(text)) = 0")
      .get() as { cnt: number } | null;
    if ((emptyRow?.cnt ?? 0) > 0) {
      return { ok: false, reason: `Sanity check failed: ${emptyRow?.cnt} empty verses` };
    }

    const garbledRow = db
      .query(
        "SELECT COUNT(*) as cnt FROM verses WHERE text LIKE '%' || char(65533) || '%' OR text LIKE '%\\v %' OR text LIKE '%\\f %'"
      )
      .get() as { cnt: number } | null;
    if ((garbledRow?.cnt ?? 0) > Math.max(5, Math.floor(total * 0.01))) {
      return {
        ok: false,
        reason: `Sanity check failed: garbled UTF-8 replacement chars or raw USFM markers in ${garbledRow?.cnt} verses`,
      };
    }

    if (expectedRtl) {
      const sample = db.query("SELECT text FROM verses LIMIT 25").all() as Array<{ text: string }>;
      const combined = sample.map((s) => s.text).join(" ");
      // Arabic, Hebrew, Syriac, Thaana, NKo, Adlam Unicode blocks
      const hasRtlChars =
        /[\u0590-\u07BF\u07C0-\u07FF\uFB1D-\uFDFF\uFE70-\uFEFF\u{1E900}-\u{1E95F}]/u.test(
          combined
        );
      if (!hasRtlChars) {
        return {
          ok: false,
          reason: "Sanity check failed: labeled RTL in index but verses contain no RTL script glyphs",
        };
      }
    }

    return { ok: true };
  } finally {
    db.close();
  }
}

function unzipArchive(zipPath: string, destDir: string): boolean {
  rmSync(destDir, { recursive: true, force: true });
  mkdirSync(destDir, { recursive: true });
  const res =
    process.platform === "win32"
      ? spawnSync("tar", ["-xf", zipPath, "-C", destDir], { stdio: "pipe" })
      : spawnSync("unzip", ["-qq", "-o", zipPath, "-d", destDir], { stdio: "pipe" });
  return res.status === 0;
}

export function deriveAbbr(row: CsvRow): string {
  const candidates = [row.translationId.toUpperCase()];
  if (row.FCBHID && /^[A-Za-z0-9-]{2,12}$/.test(row.FCBHID)) {
    candidates.unshift(row.FCBHID.slice(0, 8).toUpperCase());
  }
  const clean = row.translationId.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  return (clean.slice(0, 8) || candidates[0].slice(0, 8)).slice(0, 12);
}

export function normalizeIsoLang(code: string): string {
  // Keep 2 or 3 letter lowercase ISO-639 code cleanly
  return code.trim().toLowerCase().replace(/[^a-z0-9-]/g, "");
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

async function run() {
  const opts = parseArgs();
  mkdirSync(opts.cacheDir, { recursive: true });
  mkdirSync(opts.outDir, { recursive: true });
  if (opts.phase === "all") mkdirSync(opts.packsDir, { recursive: true });

  console.log(`[1/4] Fetching eBible.org machine-readable CSV & /find/ index (delay=${opts.delayMs}ms)...`);
  const csvRaw = await fetchCachedText(
    TRANSLATIONS_CSV_URL,
    join(opts.cacheDir, "translations.csv"),
    opts.delayMs
  );
  const findRaw = await fetchCachedText(
    FIND_INDEX_URL,
    join(opts.cacheDir, "find_index.html"),
    opts.delayMs
  );
  if (!csvRaw || !findRaw) {
    throw new Error("Could not load eBible translations.csv or /find/ index.");
  }

  const csvRows = parseCsv(csvRaw);
  const findMap = extractFindIndexRows(findRaw);

  const grayRows: CsvRow[] = [];
  const whiteCandidates: Array<{ row: CsvRow; findInfo: FindRow }> = [];

  for (const row of csvRows) {
    const f = findMap.get(row.translationId);
    // Strict white vs gray rule: MUST have BOTH Redistributable === "True" AND HTML class 'redist'
    const isWhite = row.Redistributable === "True" && Boolean(f?.isWhite);
    if (!isWhite || !f) {
      grayRows.push(row);
      continue;
    }
    if (opts.onlyIds && !opts.onlyIds.has(row.translationId)) continue;
    whiteCandidates.push({ row, findInfo: f });
  }

  const toProcess = opts.limit ? whiteCandidates.slice(0, opts.limit) : whiteCandidates;
  console.log(
    `Found ${csvRows.length} total rows: ${whiteCandidates.length} WHITE (processing ${toProcess.length}), ${grayRows.length} GRAY (ignored).`
  );

  console.log(`[2/4] Fetching & triaging copr.htm pages for ${toProcess.length} white rows...`);
  const clearedCandidates: Array<{
    row: CsvRow;
    findInfo: FindRow;
    triage: LicenseTriage;
  }> = [];
  const needsReview: ReviewItem[] = [];
  const licenseBreakdown: Record<string, number> = {};

  for (let i = 0; i < toProcess.length; i++) {
    const { row, findInfo } = toProcess[i];
    if ((i + 1) % 100 === 0 || i + 1 === toProcess.length) {
      console.log(`  Triaged ${i + 1}/${toProcess.length}...`);
    }

    const coprUrl = `https://ebible.org/${row.translationId}/copr.htm`;
    const coprCachePath = join(opts.cacheDir, "copr", `${row.translationId}.htm`);
    let coprHtml: string | null = null;
    try {
      coprHtml = await fetchCachedText(coprUrl, coprCachePath, opts.delayMs);
    } catch (err) {
      coprHtml = null;
      console.warn(`  Warn copr fetch ${row.translationId}: ${String(err)}`);
    }

    const triage = triageCoprLicense(coprHtml, row);
    licenseBreakdown[triage.licenseName] = (licenseBreakdown[triage.licenseName] ?? 0) + 1;

    if (triage.status === "cleared") {
      clearedCandidates.push({ row, findInfo, triage });
    } else {
      needsReview.push({
        id: row.translationId.toLowerCase(),
        language: normalizeIsoLang(row.languageCode),
        languageName: row.languageName || row.languageNameInEnglish,
        countries: findInfo.countries,
        title: row.title || row.shortTitle,
        licenseName: triage.licenseName,
        licenseUrl: triage.licenseUrl,
        reason: triage.reason,
        licenseText: triage.licenseText,
        sourceUrl: `https://ebible.org/find/details.php?id=${row.translationId}`,
      });
    }
  }

  console.log(
    `Triage complete: ${clearedCandidates.length} cleared=true, ${needsReview.length} needs_review, ${grayRows.length} gray ignored.`
  );
  console.log("License breakdown across white rows:", licenseBreakdown);

  const builtEntries: BuildPackResult[] = [];
  const skipped: SkippedItem[] = [];

  if (opts.phase === "all") {
    console.log(
      `[3/4] Downloading archives & building ${clearedCandidates.length} cleared packs (concurrency=${opts.concurrency}, delay=${opts.delayMs}ms)...`
    );
    const usedIds = new Set<string>();
    const jobs = clearedCandidates.map(({ row, findInfo, triage }) => {
      let packId = row.translationId.toLowerCase().replace(/[^a-z0-9_-]/g, "-");
      if (packId.length < 2) packId = `pack-${packId}`;
      packId = packId.slice(0, 64);
      if (usedIds.has(packId)) {
        let suffix = 2;
        while (usedIds.has(`${packId}-${suffix}`)) suffix++;
        packId = `${packId}-${suffix}`.slice(0, 64);
      }
      usedIds.add(packId);
      return { row, findInfo, triage, packId };
    });

    const tmpRoot = join(opts.cacheDir, "tmp_extract");
    const entriesCacheDir = join(opts.cacheDir, "entries");
    mkdirSync(entriesCacheDir, { recursive: true });

    let nextIdx = 0;
    let completedCount = 0;

    const worker = async () => {
      while (true) {
        const myIdx = nextIdx++;
        if (myIdx >= jobs.length) break;
        const { row, findInfo, triage, packId } = jobs[myIdx];

        const expectedRtl = row.textDirection.toLowerCase() === "rtl";
        const packOutPath = join(opts.packsDir, `${packId}.sqlite`);
        const cachedEntryPath = join(entriesCacheDir, `${packId}.json`);

        // Resume fast path: reuse verified pack & entry metadata if already built
        if (existsSync(cachedEntryPath) && existsSync(packOutPath)) {
          try {
            const cached = JSON.parse(readFileSync(cachedEntryPath, "utf8")) as BuildPackResult;
            if (statSync(packOutPath).size === cached.sizeBytes) {
              builtEntries.push(cached);
              completedCount++;
              if (completedCount % 25 === 0 || completedCount === jobs.length) {
                console.log(`  Progress: ${completedCount}/${jobs.length} (built=${builtEntries.length}, skipped=${skipped.length})`);
              }
              continue;
            }
          } catch {
            // Re-build cleanly if cached entry JSON was corrupt
          }
        }

        const usfmZipUrl = `https://ebible.org/Scriptures/${row.translationId}_usfm.zip`;
        const vplZipUrl = `https://ebible.org/Scriptures/${row.translationId}_vpl.zip`;
        const usfmZipCache = join(opts.cacheDir, "zips", `${row.translationId}_usfm.zip`);
        const vplZipCache = join(opts.cacheDir, "zips", `${row.translationId}_vpl.zip`);

        try {
          let format: "usfm" | "vpl" = "usfm";
          let zipToUse = usfmZipCache;
          const hasUsfm = await fetchCachedBinary(usfmZipUrl, usfmZipCache, opts.delayMs);
          if (!hasUsfm) {
            const hasVpl = await fetchCachedBinary(vplZipUrl, vplZipCache, opts.delayMs);
            if (!hasVpl) {
              skipped.push({
                id: row.translationId,
                language: row.languageCode,
                title: row.shortTitle || row.title,
                stage: "download",
                reason: "Neither _usfm.zip nor _vpl.zip available on eBible.org",
              });
              completedCount++;
              continue;
            }
            format = "vpl";
            zipToUse = vplZipCache;
          }

          const extractDir = join(tmpRoot, row.translationId);
          if (!unzipArchive(zipToUse, extractDir)) {
            skipped.push({
              id: row.translationId,
              language: row.languageCode,
              title: row.shortTitle || row.title,
              stage: "extract",
              reason: `Failed extracting archive ${zipToUse}`,
            });
            completedCount++;
            continue;
          }

          let inputTarget = extractDir;
          if (format === "vpl") {
            const vplFiles = readdirSync(extractDir).filter((f) => /\.(txt|vpl)$/i.test(f));
            if (vplFiles.length === 0) {
              rmSync(extractDir, { recursive: true, force: true });
              skipped.push({
                id: row.translationId,
                language: row.languageCode,
                title: row.shortTitle || row.title,
                stage: "extract",
                reason: "No VPL text file inside _vpl.zip",
              });
              completedCount++;
              continue;
            }
            inputTarget = join(extractDir, vplFiles[0]);
          }

          const countriesStr =
            findInfo.countries.length > 0 ? findInfo.countries.join(",") : "ZZ";

          const result = buildWorldPack({
            input: inputTarget,
            format,
            output: packOutPath,
            id: packId,
            abbr: deriveAbbr(row),
            name: (row.title || row.shortTitle || row.languageNameInEnglish).replace(/\s+/g, " ").trim(),
            language: normalizeIsoLang(row.languageCode),
            "language-name": (row.languageName || row.languageNameInEnglish || row.languageCode)
              .replace(/\s+/g, " ")
              .trim(),
            countries: countriesStr,
            "license-name": triage.licenseName,
            "license-url": triage.licenseUrl,
            "license-text": triage.licenseText,
            "credit-text": triage.creditText,
            "source-url": `https://ebible.org/find/details.php?id=${row.translationId}`,
            "release-date": row.UpdateDate || row.sourceDate || new Date().toISOString().slice(0, 10),
            "pack-version": (row.UpdateDate || "1.0.0").replace(/-/g, "."),
            "text-direction": expectedRtl ? "rtl" : "ltr",
            cleared: "true",
          });

          try { rmSync(extractDir, { recursive: true, force: true }); } catch {}

          const check = sanityCheckPack(packOutPath, expectedRtl);
          if (!check.ok) {
            try { rmSync(packOutPath, { force: true }); } catch {}
            skipped.push({
              id: row.translationId,
              language: row.languageCode,
              title: row.shortTitle || row.title,
              stage: "sanity-check",
              reason: check.reason,
            });
            completedCount++;
            continue;
          }

          writeFileSync(cachedEntryPath, JSON.stringify(result), "utf8");
          builtEntries.push(result);
          completedCount++;
          console.log(
            `  [${completedCount}/${jobs.length}] BUILT ${packId} (${row.languageCode}, ${result.coverage}, ${formatBytes(result.sizeBytes)})`
          );
        } catch (err) {
          try { rmSync(packOutPath, { force: true }); } catch {}
          skipped.push({
            id: row.translationId,
            language: row.languageCode,
            title: row.shortTitle || row.title,
            stage: "build",
            reason: err instanceof Error ? err.message : String(err),
          });
          completedCount++;
          console.warn(`  [${completedCount}/${jobs.length}] SKIP ${packId}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    };

    await Promise.all(Array.from({ length: opts.concurrency }, () => worker()));
    builtEntries.sort((a, b) => a.id.localeCompare(b.id));
    skipped.sort((a, b) => a.id.localeCompare(b.id));
  }

  // Assign GitHub release tag shards cleanly (max ~850 assets or ~1.6 GiB per release tag)
  const releaseBuckets: Array<{ tag: string; files: BuildPackResult[]; bytes: number }> = [];
  if (builtEntries.length > 0) {
    let part = 1;
    let current = {
      tag: PRIMARY_RELEASE_TAG,
      files: [] as BuildPackResult[],
      bytes: 0,
    };
    for (const entry of builtEntries) {
      if (
        current.files.length >= MAX_ASSETS_PER_RELEASE ||
        (current.files.length > 0 && current.bytes + entry.sizeBytes > MAX_BYTES_PER_RELEASE)
      ) {
        releaseBuckets.push(current);
        part++;
        current = {
          tag: `${PRIMARY_RELEASE_TAG}-p${part}`,
          files: [],
          bytes: 0,
        };
      }
      entry.downloadUrl = `https://github.com/${GITHUB_REPO}/releases/download/${current.tag}/${entry.id}.sqlite`;
      current.files.push(entry);
      current.bytes += entry.sizeBytes;
    }
    releaseBuckets.push(current);
  }

  console.log(`[4/4] Writing catalog.json, needs_review.json, and report.md...`);
  const catalogObj = {
    schemaVersion: 1,
    updatedAt: new Date().toISOString().slice(0, 10),
    packs: builtEntries.map(({ status: _s, output: _o, ...rest }) => rest),
  };

  if (opts.phase === "all") {
    writeFileSync(join(opts.outDir, "catalog.json"), JSON.stringify(catalogObj, null, 2) + "\n", "utf8");
  }
  writeFileSync(
    join(opts.outDir, "needs_review.json"),
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        totalNeedsReview: needsReview.length,
        entries: needsReview,
      },
      null,
      2
    ) + "\n",
    "utf8"
  );

  // Compute Nigeria check & totals for report.md
  const totalBytes = builtEntries.reduce((acc, e) => acc + e.sizeBytes, 0);
  const coverageCounts = {
    full: builtEntries.filter((e) => e.coverage === "full").length,
    nt: builtEntries.filter((e) => e.coverage === "nt").length,
    portions: builtEntries.filter((e) => e.coverage === "portions").length,
  };
  const rtlBuiltCount = builtEntries.filter((e) => e.textDirection === "rtl").length;

  const clearedIdSet = new Set(clearedCandidates.map((c) => c.row.translationId.toLowerCase()));
  const findChecklistRows = (langCodes: string[], nameFilter?: RegExp) =>
    csvRows
      .filter((r) => langCodes.includes(r.languageCode.toLowerCase()) || (nameFilter && nameFilter.test(r.languageNameInEnglish)))
      .map((r) => {
        const f = findMap.get(r.translationId);
        const built = builtEntries.find((b) => b.id === r.translationId.toLowerCase());
        const rev = needsReview.find((nr) => nr.id === r.translationId.toLowerCase());
        const skp = skipped.find((s) => s.id.toLowerCase() === r.translationId.toLowerCase());
        const isCleared = clearedIdSet.has(r.translationId.toLowerCase());
        return {
          id: r.translationId,
          lang: r.languageCode,
          langEn: r.languageNameInEnglish,
          title: r.shortTitle || r.title,
          whiteOrGray: f?.isWhite ? "WHITE (redist)" : "GRAY (restricted)",
          triage: built
            ? `BUILT (${built.coverage}, ${formatBytes(built.sizeBytes)}, ${built.licenseName})`
            : skp
            ? `skipped (${skp.stage}: ${skp.reason})`
            : rev
            ? `needs_review (${rev.licenseName})`
            : isCleared
            ? "triaged cleared=true (pending --phase all)"
            : "skipped (gray)",
        };
      });

  const nigeriaHighlights = [
    ...findChecklistRows(["hau", "ibo", "pcm"], /hausa|igbo|nigerian pidgin/i),
  ];

  const ghUploadChunks: string[] = [
    `# Always host catalog.json at ${PRIMARY_RELEASE_TAG} (matches WORLD_CATALOG_URL in src-tauri/src/commands/world.rs)`,
    `gh release create ${PRIMARY_RELEASE_TAG} world-catalog/catalog.json --repo ${GITHUB_REPO} --title "World Mode Catalog v1" --notes "Cleared regional Bible packs from eBible.org"`,
  ];
  for (let bIdx = 0; bIdx < releaseBuckets.length; bIdx++) {
    const b = releaseBuckets[bIdx];
    if (bIdx > 0) {
      ghUploadChunks.push(
        `gh release create ${b.tag} --repo ${GITHUB_REPO} --title "World Mode Packs Part ${bIdx + 1}" --notes "Split pack shard referenced transparently by world-catalog/catalog.json"`
      );
    }
    const batchSize = 50;
    for (let k = 0; k < b.files.length; k += batchSize) {
      const slice = b.files.slice(k, k + batchSize).map((f) => `world-catalog/packs/${f.id}.sqlite`);
      ghUploadChunks.push(
        `gh release upload ${b.tag} ${slice.join(" ")} --repo ${GITHUB_REPO} --clobber`
      );
    }
  }
  const ghCommands = ghUploadChunks.join("\n");

  const reportLines = [
    `# eBible.org World Mode Bulk Sync Report`,
    ``,
    `Generated: ${new Date().toISOString()}`,
    `Catalog URL Constant: \`https://github.com/${GITHUB_REPO}/releases/download/${PRIMARY_RELEASE_TAG}/catalog.json\``,
    ``,
    `## Summary Counts`,
    `- **Total rows in index (\`translations.csv\` / \`/find/\`)**: ${csvRows.length}`,
    `- **Gray rows ignored (\`class='restricted'\` / \`Redistributable=False\`)**: ${grayRows.length}`,
    `- **White rows processed (\`class='redist'\` / \`Redistributable=True\`)**: ${toProcess.length}`,
    `- **License triage — \`cleared=true\`**: ${clearedCandidates.length}`,
    `- **License triage — \`needs_review\` (ND or unclear, NOT in catalog)**: ${needsReview.length}`,
    `- **Built & sanity-checked packs**: ${builtEntries.length} (${coverageCounts.full} full, ${coverageCounts.nt} NT, ${coverageCounts.portions} portions, ${rtlBuiltCount} RTL)`,
    `- **Total pack size**: ${formatBytes(totalBytes)} (${totalBytes.toLocaleString()} bytes)`,
    `- **Skipped after triage (download / extract / build / sanity failure)**: ${skipped.length}`,
    ``,
    `## White-Row License Triage Breakdown`,
    ...Object.entries(licenseBreakdown)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `- **${k}**: ${v}`),
    ``,
    `## Hausa, Igbo & Nigerian Pidgin Status`,
    ...nigeriaHighlights.map(
      (h) => `- \`${h.id}\` (\`${h.lang}\` / ${h.langEn}): **${h.whiteOrGray}** — ${h.title} -> ${h.triage}`
    ),
    ``,
    `## GitHub Release Publishing Plan (${releaseBuckets.length} release tag${releaseBuckets.length === 1 ? "" : "s"})`,
    ...releaseBuckets.map(
      (b) => `- \`${b.tag}\`: ${b.files.length} packs (${formatBytes(b.bytes)})`
    ),
    ``,
    "```powershell",
    ghCommands,
    "```",
    ``,
    `## Skipped Translations (${skipped.length})`,
    ...(skipped.length === 0
      ? ["- None"]
      : skipped.map((s) => `- \`${s.id}\` (${s.language}) [${s.stage}]: ${s.reason}`)),
    ``,
  ];

  writeFileSync(join(opts.outDir, "report.md"), reportLines.join("\n"), "utf8");
  console.log(`Done! Report written to ${join(opts.outDir, "report.md")}`);
}

if (import.meta.main) {
  run().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
