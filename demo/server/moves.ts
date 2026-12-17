import type { ToolName } from "../shared/protocol.ts";
import type { PageState } from "./page.ts";

/** What a step did, as the runtime reads it from the tool's result. */
export type StepResult =
  | { ok: true; changed: boolean; page: PageState }
  | { ok: false; error: string };

/** One tool call the agent made since the visitor's message, and what it gave back. */
export type Step = {
  tool: ToolName;
  args: Record<string, unknown>;
  /** Undefined when the browser sent no result, which counts as a failure. */
  result: StepResult | undefined;
};

/** The visitor's latest message and the steps taken for it so far. */
export type Turn = { goal: string; steps: Step[] };

export type Move =
  | { kind: "call"; tool: ToolName; args: Record<string, unknown> }
  | { kind: "reply"; text: string };

export const replies = {
  unavailable:
    "The live agent isn't available right now, but the things to try still work.",
  limited:
    "That's this demo's limit for now, but the things to try still work.",
  needText: 'I need the words to type in quotes, like: Add "Buy milk" to Home.',
  textUsed: "I've already typed everything you put in quotes.",
  tooLong: "Please keep the request under 300 characters.",
  empty: "Ask me to show you something on the page, or to do something there.",
  done: "Done.",
  unverified:
    "I did what I could, but the page doesn't show whether it worked.",
  noWay: "I couldn't find a way to do that on this page.",
  stuck: "I got stuck, so I stopped here.",
  noChange: "That step changed nothing, so I stopped.",
  maxSteps: "That's taking too many steps, so I stopped.",
  jevFailed:
    "The agent couldn't decide, so I stopped. Try again, or pick one of the things to try.",
} as const;

export function shown(element: unknown) {
  return typeof element === "string"
    ? `Here it is: ${element}.`
    : "Here it is.";
}

export function stopped(error: string) {
  return `That step didn't work, so I stopped. ${error.split("\n")[0]}`;
}

/** Where Jev's 0-to-1 scores count: a goal met at 0.7 or more is done, under 0.3 it is not. */
export const DONE_BAR = 0.7;
export const LOWER_BAR = 0.3;

export function call(tool: ToolName, args: Record<string, unknown>): Move {
  return { kind: "call", tool, args };
}

export function reply(text: string): Move {
  return { kind: "reply", text };
}

/** The page as the latest step that read it left it. */
export function latestPage(steps: readonly Step[]): PageState | undefined {
  for (let index = steps.length - 1; index >= 0; index -= 1) {
    const result = steps[index].result;
    if (result?.ok) return result.page;
  }
  return undefined;
}

/** A link's same-document target, such as `#/projects`. */
export function routeOf(url: string | undefined) {
  const hash = url?.slice(url.indexOf("#")) ?? "";
  return url?.includes("#") && /^#\/[\w-]*$/.test(hash) ? hash : undefined;
}
