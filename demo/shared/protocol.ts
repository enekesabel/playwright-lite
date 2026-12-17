/**
 * What the browser and the runtime exchange through CopilotKit: the tools the
 * page runs on Playwright Lite, and what each sends back.
 */

export const tools = {
  readPage: "read_page",
  goTo: "go_to",
  pointAt: "point_at",
  click: "click",
  fill: "fill",
  check: "check",
  uncheck: "uncheck",
  selectOption: "select_option",
} as const;

export type ToolName = (typeof tools)[keyof typeof tools];

export function isToolName(name: string): name is ToolName {
  return (Object.values(tools) as string[]).includes(name);
}

/** Whether the visitor asked to be shown something or to have it done. */
export type Intent = "show" | "do";

/**
 * What a page tool sends back. On success: the route and the app's AI
 * snapshot after the step, which the runtime reads the page from
 * (`server/page.ts`), and the Playwright Lite calls the step made, which its
 * card in the chat shows. A failure comes back as a result too, so the agent
 * learns why.
 */
export type ToolResult =
  | { ok: true; route: string; snapshot: unknown; calls: string[] }
  | { ok: false; error: string };
