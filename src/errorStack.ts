import { Error } from "virtual:playwright-lite-globals";

/**
 * How many lines an error's name and message take at the top of its `stack`:
 * V8 starts the stack with them, Firefox and WebKit list only the frames.
 * Read from a real error, because a page can set `stack` to anything.
 */
export const STACK_HEADER_LINES = new Error().stack?.startsWith("Error")
  ? 1
  : 0;

/** An error's name, message and stack, as V8's `stack` alone gives them. */
export function errorText(error: Error): string {
  if (error.stack && STACK_HEADER_LINES) return error.stack;
  // Not the error's own `toString()`, which a page can override with one that throws.
  const message = Error.prototype.toString.call(error);
  return error.stack ? `${message}\n${error.stack}` : message;
}
