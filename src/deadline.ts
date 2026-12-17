import { Date } from "virtual:playwright-lite-globals";

/** Node's largest timer delay; see `deadlineDelay`. */
const TIMEOUT_MAX = 2 ** 31 - 1;

/**
 * The delay after which a `timeout` expires, or 0 for no deadline. Pinned
 * server/progress.ts (`deadline = timeout ? now + timeout : 0`) and
 * client/waiter.ts (`if (timeout)`) arm Node's `setTimeout` with it, which
 * fires after 1 ms for any delay outside [1, 2^31 - 1]. So `0` and `NaN` set
 * no deadline, and a negative, infinite or over-long timeout expires at once.
 * A non-number reaches Node only through a client-side waiter, which coerces
 * it as Node does.
 */
export function deadlineDelay(timeout: unknown): number {
  if (!timeout) return 0;
  const delay = Number(timeout);
  return delay >= 1 && delay <= TIMEOUT_MAX ? delay : 1;
}

/** When a deadline armed now with `timeout` expires; `Infinity` for none. */
export function deadlineExpiry(timeout: unknown): number {
  const delay = deadlineDelay(timeout);
  return delay ? Date.now() + delay : Infinity;
}
