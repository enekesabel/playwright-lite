import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
import { jevStepsPerHour, memoryLimiter, type RateLimiter } from "./limiter.ts";

/** What the limiter uses of Upstash's `Ratelimit`. */
export type Counter = {
  limit(key: string): Promise<{ success: boolean; reason?: string }>;
};

type Environment = Record<string, string | undefined>;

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
 * Counts each step in Upstash. Upstash lets a step through when the store
 * times out; this refuses it, as `allow` refuses when the store throws.
 */
export function upstashLimiter(counter: Counter): RateLimiter {
  return {
    async take(key) {
      const { success, reason } = await counter.limit(key);
      return success && reason !== "timeout";
    },
  };
}

/**
 * The deployed runtime's limiter: Upstash, through the variables the Vercel
 * Marketplace store sets. Without a store it refuses every step, except under
 * `vercel dev`, where it counts in memory.
 */
export function deployedLimiter(
  env: Environment,
  counter = upstashCounter
): RateLimiter {
  const url = env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL;
  const token = env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN;
  if (url && token) return upstashLimiter(counter(url, token));
  if (env.VERCEL_ENV === "development")
    return memoryLimiter({ limit: jevStepsPerHour, windowMs: 60 * 60 * 1000 });
  return {
    async take() {
      throw new Error("No rate-limit store is connected.");
    },
  };
}
