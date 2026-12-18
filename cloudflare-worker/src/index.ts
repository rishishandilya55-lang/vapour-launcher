import {
  discoverVersionsFromR2,
  MemoryRateLimiter,
  type R2BucketLike,
} from "./versions";

export interface Env {
  VAPOUR_R2: R2Bucket;
  CDN_BASE_URL?: string;
  R2_PREFIX?: string;
  CACHE_TTL_SECONDS?: string;
  RATE_LIMIT_MAX_REQUESTS?: string;
  RATE_LIMIT_WINDOW_MS?: string;
}

const limiter = new MemoryRateLimiter();

function corsHeaders(cacheTtlSeconds: number): Record<string, string> {
  return {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": `public, max-age=${cacheTtlSeconds}, s-maxage=${cacheTtlSeconds}, stale-while-revalidate=${cacheTtlSeconds * 2}`,
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "X-Content-Type-Options": "nosniff",
  };
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(raw ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export default {
  async fetch(
    request: Request,
    env: Env,
    ctx: ExecutionContext,
  ): Promise<Response> {
    const url = new URL(request.url);
    const cacheTtl = parsePositiveInt(env.CACHE_TTL_SECONDS, 30);

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: corsHeaders(cacheTtl),
      });
    }

    if (url.pathname !== "/api/versions") {
      return new Response(JSON.stringify({ error: "Not found" }), {
        status: 404,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }

    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response(JSON.stringify({ error: "Method not allowed" }), {
        status: 405,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          Allow: "GET, HEAD, OPTIONS",
        },
      });
    }

    const clientIp =
      request.headers.get("CF-Connecting-IP") ??
      request.headers.get("X-Forwarded-For")?.split(",")[0]?.trim() ??
      "anonymous";
    const maxRequests = parsePositiveInt(env.RATE_LIMIT_MAX_REQUESTS, 60);
    const windowMs = parsePositiveInt(env.RATE_LIMIT_WINDOW_MS, 60_000);
    const rate = limiter.check(clientIp, maxRequests, windowMs);
    if (!rate.allowed) {
      const retryAfterSecs = Math.max(
        1,
        Math.ceil((rate.resetAt - Date.now()) / 1000),
      );
      return new Response(
        JSON.stringify({ error: "Rate limit exceeded" }),
        {
          status: 429,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Retry-After": String(retryAfterSecs),
            "X-RateLimit-Remaining": "0",
          },
        },
      );
    }

    if (!env.VAPOUR_R2) {
      return new Response(
        JSON.stringify({ error: "R2 bucket binding VAPOUR_R2 is not configured" }),
        { status: 500, headers: { "Content-Type": "application/json; charset=utf-8" } },
      );
    }

    const cache = (caches as unknown as { default?: Cache }).default;
    const cacheKey = new Request(url.toString(), { method: "GET" });
    if (cache && request.method === "GET") {
      const cached = await cache.match(cacheKey);
      if (cached) {
        return cached;
      }
    }

    try {
      const payload = await discoverVersionsFromR2(
        env.VAPOUR_R2 as unknown as R2BucketLike,
        {
          prefix: env.R2_PREFIX,
          cdnBaseUrl: env.CDN_BASE_URL,
        },
      );

      const body = request.method === "HEAD" ? null : JSON.stringify(payload);
      const response = new Response(body, {
        status: 200,
        headers: {
          ...corsHeaders(cacheTtl),
          "X-RateLimit-Remaining": String(rate.remaining),
        },
      });

      if (cache && request.method === "GET") {
        ctx.waitUntil(cache.put(cacheKey, response.clone()));
      }

      return response;
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to list R2 versions";
      return new Response(JSON.stringify({ error: message }), {
        status: 500,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }
  },
};
