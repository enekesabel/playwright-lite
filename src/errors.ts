import { Symbol, Error } from "virtual:playwright-lite-globals";

/**
 * A browser-runtime timeout that remains recognizable without importing
 * Playwright's Node-side error classes. The global symbol is deliberately
 * stable across independently compiled copies of this package.
 */
export const ADAPTER_TIMEOUT_ERROR = Symbol.for("playwright-lite:TimeoutError");

export class AdapterTimeoutError extends Error {
  readonly [ADAPTER_TIMEOUT_ERROR] = true;
  /** The message before `prefixApiError` first named the call, as `TargetClosedError.reason`. */
  reason?: string;

  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "TimeoutError";
  }
}

export function isAdapterTimeoutError(value: unknown): boolean {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as Record<symbol, unknown>)[ADAPTER_TIMEOUT_ERROR] === true
  );
}
