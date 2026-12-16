import type { WorldCatalog, WorldCatalogEntry, WorldPackManifest } from "@/types/world"

/**
 * Polite weekly cadence for automatic World Mode catalog freshness checks.
 * Uses HTTP ETag / If-None-Match so unchanged checks transfer < 1 KB.
 */
export const WORLD_CATALOG_AUTO_CHECK_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000

export interface AvailableWorldPackUpdate {
  installed: WorldPackManifest
  latest: WorldCatalogEntry
}

/**
 * Compare dot-separated pack version strings such as `2026.12.15` vs `2026.10.30`
 * (also tolerates an optional leading `v`).
 */
export function comparePackVersion(a: string, b: string): number {
  const pa = a
    .trim()
    .replace(/^v/i, "")
    .split(".")
    .map((n) => parseInt(n, 10) || 0)
  const pb = b
    .trim()
    .replace(/^v/i, "")
    .split(".")
    .map((n) => parseInt(n, 10) || 0)
  const len = Math.max(pa.length, pb.length)
  for (let i = 0; i < len; i++) {
    const va = pa[i] ?? 0
    const vb = pb[i] ?? 0
    if (va !== vb) return va - vb
  }
  return 0
}

export function isPackUpdateAvailable(
  installed: Pick<WorldPackManifest, "packVersion">,
  catalogEntry: Pick<WorldCatalogEntry, "packVersion" | "cleared"> | undefined
): boolean {
  if (!catalogEntry || !catalogEntry.cleared) return false
  return comparePackVersion(catalogEntry.packVersion, installed.packVersion) > 0
}

export function getAvailablePackUpdates(
  installedPacks: WorldPackManifest[],
  catalog: WorldCatalog | null
): AvailableWorldPackUpdate[] {
  if (!catalog || installedPacks.length === 0) return []
  const byId = new Map<string, WorldCatalogEntry>()
  for (const entry of catalog.packs) {
    if (entry.cleared) byId.set(entry.id, entry)
  }
  const updates: AvailableWorldPackUpdate[] = []
  for (const installed of installedPacks) {
    const latest = byId.get(installed.id)
    if (latest && isPackUpdateAvailable(installed, latest)) {
      updates.push({ installed, latest })
    }
  }
  return updates
}

interface NavigatorConnectionLike {
  saveData?: boolean
  type?: string
  effectiveType?: string
}

/**
 * Best-effort check for metered / mobile-data connections using the browser
 * Network Information API. Returns `false` when unavailable.
 */
export function isConnectionLikelyMetered(nav?: { connection?: NavigatorConnectionLike }): boolean {
  const target =
    nav ??
    (typeof navigator !== "undefined"
      ? (navigator as unknown as { connection?: NavigatorConnectionLike })
      : undefined)
  const conn = target?.connection
  if (!conn) return false
  if (conn.saveData === true) return true
  if (conn.type === "cellular") return true
  if (conn.effectiveType === "slow-2g" || conn.effectiveType === "2g") return true
  return false
}
