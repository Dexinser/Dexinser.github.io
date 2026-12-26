/**
 * Cloudflare Worker: 30-second cached read-only relay for V2EX WORLD ore cooldowns.
 *
 * Setup:
 *   cd workers/state-relay
 *   npx wrangler secret put V2EX_WORLD_COOKIE   # paste "A2=...; A2O=...; PB3_SESSION=..."
 *   npx wrangler deploy
 *
 * Then paste the deployed Worker URL into the website's Settings -> 只读 JSON 接口 URL.
 */

const BATCHES = [
  ["aldanore-t1", "aldanore-t2", "aldanore-t3", "aldanore-t4", "anarnore-t1", "anarnore-t2"],
  ["narondo-t1", "narondo-t2", "narondo-t3", "narondo-t4", "helkanore-t1", "helkanore-t2", "helkanore-t3", "helkanore-t4"]
];
const COVERED_TUNNELS = BATCHES.flat();
const CACHE_TTL_SEC = 30;
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Safari/537.36";

function corsHeaders(extra = {}) {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Accept",
    "Content-Type": "application/json; charset=utf-8",
    ...extra
  };
}

export default {
  async fetch(request, env, ctx) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }
    if (request.method !== "GET") {
      return new Response(JSON.stringify({ error: "method-not-allowed" }), {
        status: 405,
        headers: corsHeaders()
      });
    }

    const cookie = (env.V2EX_WORLD_COOKIE || "").trim();
    if (!cookie) {
      return new Response(JSON.stringify({ error: "missing-secret" }), {
        status: 500,
        headers: corsHeaders({ "Cache-Control": "no-store" })
      });
    }

    const reqUrl = new URL(request.url);
    const force = reqUrl.searchParams.get("force") === "1";
    const cache = caches.default;
    const cacheKey = new Request(new URL("/state.json", request.url).toString(), { method: "GET" });
    const throttleKey = new Request(new URL("/state-force-lock", request.url).toString(), { method: "GET" });

    if (!force) {
      const cached = await cache.match(cacheKey);
      if (cached) return cached;
    } else {
      // Allow instant force refresh, throttled to once every 10s to protect upstream
      const locked = await cache.match(throttleKey);
      if (locked) {
        const cached = await cache.match(cacheKey);
        if (cached) return cached;
      }
    }

    try {
      const ore = {};
      const gold = {};
      let serverNow = Date.now() / 1000;

      const results = await Promise.all(
        BATCHES.map(async (list) => {
          const upstream = `https://edge.v2ex.com/world/state?tunnels=${encodeURIComponent(list.join(","))}`;
          const res = await fetch(upstream, {
            headers: {
              Accept: "application/json",
              Origin: "https://edge.v2ex.com",
              Referer: "https://edge.v2ex.com/world/",
              "User-Agent": UA,
              Cookie: cookie
            }
          });
          if (!res.ok) {
            throw new Error(`upstream ${res.status}`);
          }
          return res.json();
        })
      );

      for (const data of results) {
        if (data?.ore && typeof data.ore === "object") Object.assign(ore, data.ore);
        if (data?.gold && typeof data.gold === "object") Object.assign(gold, data.gold);
        if (typeof data?.now === "number" && Number.isFinite(data.now)) serverNow = data.now;
      }

      // Strict allowlist: ONLY public world ore/gold respawn timestamps
      const body = JSON.stringify({
        syncedAt: Math.round(serverNow * 1000),
        serverNow,
        coveredTunnels: COVERED_TUNNELS,
        ore,
        gold
      });

      const response = new Response(body, {
        status: 200,
        headers: corsHeaders({
          "Cache-Control": `public, max-age=${CACHE_TTL_SEC}, s-maxage=${CACHE_TTL_SEC}`
        })
      });
      ctx.waitUntil(cache.put(cacheKey, response.clone()));
      if (force) {
        ctx.waitUntil(
          cache.put(
            throttleKey,
            new Response("1", { headers: { "Cache-Control": "public, max-age=10" } })
          )
        );
      }
      return response;
    } catch (err) {
      return new Response(JSON.stringify({ error: "upstream-error", detail: String(err.message || err) }), {
        status: 502,
        headers: corsHeaders({ "Cache-Control": "no-store" })
      });
    }
  }
};
