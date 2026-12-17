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
 * before its first attempt, where a check in the document would finish
 * within the same millisecond. Pinned server/progress.ts arms Node's timer
 * with `deadline - monotonicTime()`, a hair under the timeout, and Node
 * raises a delay below 1 to 1 and truncates 1.x to 1: so up to a timeout of
 * 2, as for one outside [1, 2^31 - 1], the timer fires after Node's 1 ms
 * floor, before a browser round trip answers. A longer timer's race with
 * the round trip depends on the browser, so the cut sits at that floor.
 */
export function expiresAtOnce(timeout: number): boolean {
  return !!timeout && !(timeout > 2 && timeout <= TIMEOUT_MAX);
}

/**
 * When the progress timeout of a server call armed now expires: `Infinity`
 * for none, and now for one that `expiresAtOnce`.
 */
export function deadlineExpiry(timeout: number): number {
  if (!timeout) return Infinity;
  return expiresAtOnce(timeout) ? Date.now() : Date.now() + timeout;
}
