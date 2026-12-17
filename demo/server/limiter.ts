import { createHash } from "node:crypto";
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";

/** The Jev-backed steps a visitor may take in an hour. */
export const jevStepsPerHour = 120;

/** A per-visitor budget of agent steps. */
export interface RateLimiter {
  /** Spends one unit of `key`'s budget; false when none is left. */
  take(key: string): Promise<boolean>;
}

/** What the limiter uses of Upstash's `Ratelimit`. */
export type Counter = {
  limit(key: string): Promise<{ success: boolean; reason?: string }>;
};

/** A sliding window of `jevStepsPerHour` per key, counted in the Upstash store at `url`. */
export function upstashCounter(url: string, token: string): Counter {
  return new Ratelimit({
    redis: new Redis({ url, token, enableTelemetry: false }),
    limiter: Ratelimit.slidingWindow(jevStepsPerHour, "1 h"),
    prefix: "playwright-lite-demo:jev",
    analytics: false,
  });
}

/**
 * The deployed runtime's limiter: it counts each step in the Upstash store
 * the Vercel Marketplace connects (`KV_REST_API_URL`, `KV_REST_API_TOKEN`),
 * since a deployment runs many short-lived processes. Upstash lets a step
 * through when the store times out; this refuses it. Without a store it
 * refuses every step.
 */
export function deployedLimiter(
  env: Record<string, string | undefined>,
  counter = upstashCounter
): RateLimiter {
  const { KV_REST_API_URL: url, KV_REST_API_TOKEN: token } = env;
  if (!url || !token)
    return {
      async take() {
        throw new Error("No rate-limit store is connected.");
      },
    };
  const store = counter(url, token);
  return {
    async take(key) {
      const { success, reason } = await store.limit(key);
      return success && reason !== "timeout";
    },
  };
}

/** A limiter that fails, such as an unreachable store, refuses the step. */
export async function allow(limiter: RateLimiter, key: string) {
  try {
    return await limiter.take(key);
  } catch {
    return false;
  }
}

/**
 * The visitor a request comes from: its client IP, hashed so no store keeps
 * it. Vercel sets `x-forwarded-for` itself, so a client cannot choose its own key.
 */
export function clientKey(request: Request) {
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  return createHash("sha256").update(ip).digest("hex");
}
