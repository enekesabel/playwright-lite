import { Error } from "virtual:playwright-lite-globals";

/**
 * How many lines an error's name and message take at the top of its `stack`:
 * V8 starts the stack with them, Firefox and WebKit list only the frames.
 * Read from a real error, because a page can set `stack` to anything.
 */
export const STACK_HEADER_LINES = new Error("header").stack?.includes("header")
  ? 1
  : 0;

/** An error's name, message and stack, as V8's `stack` alone gives them. */
export function errorText(error: Error): string {
  if (!error.stack) return String(error);
  return STACK_HEADER_LINES ? error.stack : `${String(error)}\n${error.stack}`;
}
