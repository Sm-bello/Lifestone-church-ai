import { describe, expect, it, vi } from "vitest"
import {
  buildUpstreamUrl,
  classifyAudioProxyRoute,
  handleAudioProxyRequest,
} from "../../cloudflare/audio-edge-proxy/src/index"

describe("Cloudflare Audio Edge Proxy Worker (Phase 2)", () => {
  it("classifies metadata directory routes as edge-cacheable and chapter streams as strict no-store", () => {
    expect(classifyAudioProxyRoute("/api/languages").cacheMode).toBe("metadata")
    expect(classifyAudioProxyRoute("/api/languages/search/hausa").cacheMode).toBe("metadata")
    expect(classifyAudioProxyRoute("/api/bibles").cacheMode).toBe("metadata")
    expect(classifyAudioProxyRoute("/api/bibles/ENGESV").cacheMode).toBe("metadata")
    expect(classifyAudioProxyRoute("/api/bibles/filesets/ENGESVN_ET/copyright").cacheMode).toBe(
      "metadata"
    )
    expect(classifyAudioProxyRoute("/api/timestamps/ENGESVN2DA/JHN/3").cacheMode).toBe("metadata")

    const streamRoute = classifyAudioProxyRoute("/api/bibles/filesets/ENGESVN2DA/JHN/3")
    expect(streamRoute.allowed).toBe(true)
    expect(streamRoute.cacheMode).toBe("stream-no-store")
    expect(streamRoute.cacheControl).toContain("no-store")

    // Global unscoped /api/timestamps is rejected so clients never trigger the 350s stall
    const globalTs = classifyAudioProxyRoute("/api/timestamps")
    expect(globalTs.allowed).toBe(false)
    expect(globalTs.cacheMode).toBe("reject")
  })

  it("injects server-side BIBLE_BRAIN_API_KEY and strips any client key", () => {
    const reqUrl = new URL("https://audio-edge.example.workers.dev/api/bibles?language_code=hau&key=evil")
    const upstream = buildUpstreamUrl(reqUrl, {
      BIBLE_BRAIN_API_KEY: "server-secret-key",
      BIBLE_BRAIN_UPSTREAM: "https://4.dbt.io",
    })
    expect(upstream.origin).toBe("https://4.dbt.io")
    expect(upstream.searchParams.get("language_code")).toBe("hau")
    expect(upstream.searchParams.get("v")).toBe("4")
    expect(upstream.searchParams.get("key")).toBe("server-secret-key")
  })

  it("caches metadata responses at the edge while bypassing edge cache for streaming chapters", async () => {
    const store = new Map<string, Response>()
    const mockCache = {
      match: vi.fn(async (req: RequestInfo | URL) => {
        const key = typeof req === "string" ? req : req instanceof URL ? req.toString() : req.url
        const hit = store.get(key)
        return hit ? hit.clone() : undefined
      }),
      put: vi.fn(async (req: RequestInfo | URL, res: Response) => {
        const key = typeof req === "string" ? req : req instanceof URL ? req.toString() : req.url
        store.set(key, res.clone())
      }),
    } as unknown as Cache

    const fetchMock = vi.fn(async () => {
      return new Response(JSON.stringify({ data: [{ iso: "hau", name: "Hausa" }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    })

    const env = { BIBLE_BRAIN_API_KEY: "edge-key" }

    // 1. Metadata first request -> MISS + stored in cache
    const meta1 = await handleAudioProxyRequest(
      new Request("https://edge.test/api/languages?limit=500"),
      env,
      mockCache,
      fetchMock as unknown as typeof fetch
    )
    expect(meta1.status).toBe(200)
    expect(meta1.headers.get("X-Lifestone-Edge-Cache")).toBe("MISS")
    expect(meta1.headers.get("Cache-Control")).toContain("s-maxage=")

    // 2. Metadata second request -> cache HIT (0 upstream fetches)
    const meta2 = await handleAudioProxyRequest(
      new Request("https://edge.test/api/languages?limit=500"),
      env,
      mockCache,
      fetchMock as unknown as typeof fetch
    )
    expect(meta2.status).toBe(200)
    expect(meta2.headers.get("X-Lifestone-Edge-Cache")).toBe("HIT")
    expect(fetchMock).toHaveBeenCalledTimes(1)

    // 3. Streaming chapter request -> strictly BYPASS-STREAM + no-store
    const streamRes = await handleAudioProxyRequest(
      new Request("https://edge.test/api/bibles/filesets/HAU_DA/JHN/3"),
      env,
      mockCache,
      fetchMock as unknown as typeof fetch
    )
    expect(streamRes.status).toBe(200)
    expect(streamRes.headers.get("X-Lifestone-Edge-Cache")).toBe("BYPASS-STREAM")
    expect(streamRes.headers.get("Cache-Control")).toContain("no-store")
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})
