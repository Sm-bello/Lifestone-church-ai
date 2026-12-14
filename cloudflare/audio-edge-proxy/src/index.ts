export interface AudioProxyEnv {
  BIBLE_BRAIN_API_KEY?: string
  BIBLE_BRAIN_UPSTREAM?: string
}

export interface RouteClassification {
  allowed: boolean
  cacheMode: "metadata" | "stream-no-store" | "reject"
  cacheControl: string
  reason?: string
}

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept",
}

const METADATA_CACHE_HEADER = "public, max-age=1800, s-maxage=43200, stale-while-revalidate=86400"
const STREAM_NO_STORE_HEADER = "no-store, no-cache, must-revalidate"

/**
 * Enforce Faith Comes By Hearing / Bible Brain licensing rules & stall prevention:
 * - Metadata directory routes (languages, bible lists, copyrights, chapter timestamps) -> edge cached
 * - Chapter audio/text stream routes (`/api/bibles/filesets/:id/:book/:chapter`) -> strictly `no-store`
 * - Unscoped global `/api/timestamps` -> rejected (`400`) because it stalls upstream for 350s
 */
export function classifyAudioProxyRoute(pathname: string): RouteClassification {
  const clean = pathname.replace(/\/+$/, "") || "/"

  if (clean === "/api/timestamps") {
    return {
      allowed: false,
      cacheMode: "reject",
      cacheControl: STREAM_NO_STORE_HEADER,
      reason: "Global unscoped /api/timestamps is disabled; request /api/timestamps/:fileset/:book/:chapter instead.",
    }
  }

  // Per-chapter audio / text fileset stream -> strictly pass-through (no edge caching)
  if (/^\/api\/bibles\/filesets\/[^/]+\/[^/]+\/[^/]+$/.test(clean)) {
    return {
      allowed: true,
      cacheMode: "stream-no-store",
      cacheControl: STREAM_NO_STORE_HEADER,
    }
  }

  // Metadata-only directory routes -> safe to cache at Cloudflare Edge
  if (
    clean === "/api/languages" ||
    /^\/api\/languages\/search\/[^/]+$/.test(clean) ||
    clean === "/api/bibles" ||
    /^\/api\/bibles\/[^/]+$/.test(clean) ||
    /^\/api\/bibles\/filesets\/[^/]+\/copyright$/.test(clean) ||
    /^\/api\/timestamps\/[^/]+\/[^/]+\/[^/]+$/.test(clean) ||
    clean === "/api/download/list"
  ) {
    return {
      allowed: true,
      cacheMode: "metadata",
      cacheControl: METADATA_CACHE_HEADER,
    }
  }

  return {
    allowed: false,
    cacheMode: "reject",
    cacheControl: STREAM_NO_STORE_HEADER,
    reason: `Unsupported route: ${clean}`,
  }
}

export function buildUpstreamUrl(requestUrl: URL, env: AudioProxyEnv): URL {
  const upstreamOrigin = (env.BIBLE_BRAIN_UPSTREAM || "https://4.dbt.io").replace(/\/+$/, "")
  const target = new URL(`${upstreamOrigin}${requestUrl.pathname}`)
  requestUrl.searchParams.forEach((value, key) => {
    if (key.toLowerCase() !== "key") {
      target.searchParams.set(key, value)
    }
  })
  if (!target.searchParams.has("v")) {
    target.searchParams.set("v", "4")
  }
  if (env.BIBLE_BRAIN_API_KEY) {
    target.searchParams.set("key", env.BIBLE_BRAIN_API_KEY.trim())
  }
  return target
}

export async function handleAudioProxyRequest(
  request: Request,
  env: AudioProxyEnv,
  edgeCache?: Cache,
  fetchFn: typeof fetch = fetch
): Promise<Response> {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS })
  }

  if (request.method !== "GET") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { "Content-Type": "application/json", ...CORS_HEADERS },
    })
  }

  const reqUrl = new URL(request.url)
  const route = classifyAudioProxyRoute(reqUrl.pathname)

  if (!route.allowed) {
    return new Response(JSON.stringify({ error: route.reason ?? "Route not allowed" }), {
      status: 400,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": STREAM_NO_STORE_HEADER,
        ...CORS_HEADERS,
      },
    })
  }

  if (!env.BIBLE_BRAIN_API_KEY?.trim()) {
    return new Response(
      JSON.stringify({ error: "BIBLE_BRAIN_API_KEY secret is not configured on this worker." }),
      {
        status: 500,
        headers: { "Content-Type": "application/json", ...CORS_HEADERS },
      }
    )
  }

  // Normalize cache key WITHOUT the API key query param
  const cacheUrl = new URL(reqUrl.toString())
  cacheUrl.searchParams.delete("key")
  if (!cacheUrl.searchParams.has("v")) cacheUrl.searchParams.set("v", "4")
  const cacheKey = new Request(cacheUrl.toString(), { method: "GET" })

  if (route.cacheMode === "metadata" && edgeCache) {
    const hit = await edgeCache.match(cacheKey)
    if (hit) {
      const headers = new Headers(hit.headers)
      Object.entries(CORS_HEADERS).forEach(([k, v]) => headers.set(k, v))
      headers.set("X-Lifestone-Edge-Cache", "HIT")
      return new Response(hit.body, { status: hit.status, headers })
    }
  }

  const upstreamUrl = buildUpstreamUrl(reqUrl, env)
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null
  const timer = controller ? setTimeout(() => controller.abort(), 15_000) : null

  try {
    const upstreamRes = await fetchFn(upstreamUrl.toString(), {
      method: "GET",
      headers: { Accept: "application/json" },
      ...(controller ? { signal: controller.signal } : {}),
    })

    const bodyText = await upstreamRes.text()
    const outHeaders = new Headers({
      "Content-Type": upstreamRes.headers.get("Content-Type") || "application/json; charset=utf-8",
      "Cache-Control": upstreamRes.ok ? route.cacheControl : STREAM_NO_STORE_HEADER,
      "X-Lifestone-Edge-Cache": route.cacheMode === "metadata" ? "MISS" : "BYPASS-STREAM",
      ...CORS_HEADERS,
    })

    const clientResponse = new Response(bodyText, {
      status: upstreamRes.status,
      headers: outHeaders,
    })

    if (route.cacheMode === "metadata" && upstreamRes.ok && edgeCache) {
      await edgeCache.put(cacheKey, clientResponse.clone())
    }

    return clientResponse
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    return new Response(JSON.stringify({ error: `Upstream timeout or error: ${message}` }), {
      status: 504,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": STREAM_NO_STORE_HEADER,
        ...CORS_HEADERS,
      },
    })
  } finally {
    if (timer) clearTimeout(timer)
  }
}

export default {
  async fetch(request: Request, env: AudioProxyEnv): Promise<Response> {
    const edgeCache =
      typeof caches !== "undefined" && "default" in caches
        ? (caches as unknown as { default: Cache }).default
        : undefined
    return handleAudioProxyRequest(request, env, edgeCache)
  },
}
