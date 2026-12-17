import { Date } from "virtual:playwright-lite-globals";

/** Node's largest timer delay; see `nodeTimerDelay`. */
const TIMEOUT_MAX = 2 ** 31 - 1;

/**
 * The delay after which Node's `setTimeout` fires: 1 ms for any delay
 * outside [1, 2^31 - 1], NaN included. Pinned server/frames.ts
 * `waitForTimeout` hands its value to Node's timer as it is.
 */
export function nodeTimerDelay(delay: number): number {
  return delay >= 1 && delay <= TIMEOUT_MAX ? delay : 1;
}

/**
 * The delay after which a `timeout` expires, or 0 for no deadline. Pinned
 * server/progress.ts (`deadline = timeout ? now + timeout : 0`) and
 * client/waiter.ts (`if (timeout)`) arm Node's timer with it, so `0` and
 * `NaN` set no deadline. A non-number reaches Node only through a
 * client-side waiter, which coerces it as Node does.
 */
export function deadlineDelay(timeout: unknown): number {
  return timeout ? nodeTimerDelay(Number(timeout)) : 0;
}

/**
 * Whether a call the pinned server runs under its progress timeout expires
 * before its first attempt: Node fires the timer for a timeout outside
 * [1, 2^31 - 1] after 1 ms, before any browser round trip answers, where a
 * check in the document would finish within that millisecond.
 */
export function expiresAtOnce(timeout: number): boolean {
  return !!timeout && nodeTimerDelay(timeout) !== timeout;
}

/**
 * When the progress timeout of a server call armed now expires: `Infinity`
 * for none, and now for one that `expiresAtOnce`.
 */
export function deadlineExpiry(timeout: number): number {
  if (!timeout) return Infinity;
  return expiresAtOnce(timeout) ? Date.now() : Date.now() + timeout;
}
