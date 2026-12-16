/**
 * What the browser and the runtime exchange through CopilotKit: the tools the
 * page runs on Playwright Lite, and the page state their results carry. The
 * runtime reads every result back from the conversation the browser sends, so
 * it parses them with `parseToolResult` and never trusts their shape.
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

const toolNames: readonly string[] = Object.values(tools);

export function isToolName(name: string): name is ToolName {
  return toolNames.includes(name);
}

/** Whether the visitor asked to be shown something or to have it done. */
export type Intent = "show" | "do";

/** One element of the page, as the aria snapshot describes it. */
export type PageElement = {
  ref: string;
  role: string;
  name: string;
  /** The nearest heading before it. */
  heading?: string;
  /** The nearest text before it, when that is not the heading. */
  near?: string;
  /** A link's target. */
  url?: string;
  checked?: boolean;
  /** A text field's current value. */
  value?: string;
  /** A dropdown's options, and the selected one. */
  options?: string[];
  selected?: string;
};

export type PageState = { route: string; elements: PageElement[] };

export type ToolResult =
  | { ok: true; changed: boolean; page: PageState }
  | { ok: false; error: string };

/** Caps that keep a page state, and the decision request built from it, small. */
export const pageLimits = {
  elements: 120,
  text: 200,
  options: 30,
} as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.length <= pageLimits.text
    ? value
    : undefined;
}

function parseElement(value: unknown): PageElement | undefined {
  if (!isRecord(value)) return undefined;
  const ref = text(value.ref);
  const role = text(value.role);
  const name = text(value.name);
  if (!ref || !/^[a-z0-9]{1,16}$/i.test(ref) || !role || name === undefined)
    return undefined;
  const element: PageElement = { ref, role, name };
  for (const key of ["heading", "near", "url", "value", "selected"] as const) {
    if (value[key] === undefined) continue;
    const field = text(value[key]);
    if (field === undefined) return undefined;
    element[key] = field;
  }
  if (value.checked !== undefined) {
    if (typeof value.checked !== "boolean") return undefined;
    element.checked = value.checked;
  }
  if (value.options !== undefined) {
    if (
      !Array.isArray(value.options) ||
      value.options.length > pageLimits.options
    )
      return undefined;
    const options = value.options.map(text);
    if (options.some((option) => option === undefined)) return undefined;
    element.options = options as string[];
  }
  return element;
}

export function parsePageState(value: unknown): PageState | undefined {
  if (!isRecord(value) || !Array.isArray(value.elements)) return undefined;
  const route = text(value.route);
  if (route === undefined || value.elements.length > pageLimits.elements)
    return undefined;
  const elements = value.elements.map(parseElement);
  if (elements.some((element) => element === undefined)) return undefined;
  return { route, elements: elements as PageElement[] };
}

/** A tool result as the conversation carries it: an object or its JSON text. */
export function parseToolResult(value: unknown): ToolResult | undefined {
  let result = value;
  if (typeof value === "string") {
    try {
      result = JSON.parse(value);
    } catch {
      return undefined;
    }
  }
  if (!isRecord(result)) return undefined;
  if (result.ok === false)
    return {
      ok: false,
      error: String(result.error ?? "The step failed.").slice(
        0,
        pageLimits.text
      ),
    };
  if (result.ok !== true || typeof result.changed !== "boolean")
    return undefined;
  const page = parsePageState(result.page);
  return page && { ok: true, changed: result.changed, page };
}

/** How an element reads in a step and in a decision: `button "Add task"`. */
export function describeElement(element: Pick<PageElement, "role" | "name">) {
  return element.name ? `${element.role} "${element.name}"` : element.role;
}
