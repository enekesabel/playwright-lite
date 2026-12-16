import { createHash } from "node:crypto";

/** The Jev-backed steps a visitor may take in an hour. */
export const jevStepsPerHour = 120;

/**
 * A per-visitor budget of agent steps. The in-memory one below counts per
 * process; a deployed runtime runs many short-lived processes, so it counts
 * in Upstash instead (`upstash-limiter.ts`).
 */
export interface RateLimiter {
  /** Spends one unit of `key`'s budget; false when none is left. */
  take(key: string): Promise<boolean>;
}

/** At most `limit` units per key in each fixed window of `windowMs`. */
export function memoryLimiter({
  limit,
  windowMs,
  now = Date.now,
}: {
  limit: number;
  windowMs: number;
  now?: () => number;
}): RateLimiter {
  const windows = new Map<string, { start: number; used: number }>();
  return {
    async take(key) {
      const time = now();
      let window = windows.get(key);
      if (!window || time - window.start >= windowMs) {
        window = { start: time, used: 0 };
        windows.set(key, window);
      }
      if (window.used >= limit) return false;
      window.used += 1;
      return true;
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
 * it. Vercel sets `x-forwarded-for` itself, and the local server overwrites
 * it with the socket's address, so a client cannot choose its own key.
 */
export function clientKey(request: Request) {
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  return createHash("sha256").update(ip).digest("hex");
}
