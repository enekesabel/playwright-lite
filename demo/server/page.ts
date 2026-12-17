/**
 * The page as the agent reasons about it: the app's elements in document
 * order, read from the AI snapshot the browser sends after each step
 * (Playwright Lite's `ariaSnapshotJSON({ mode: "ai" })`). The snapshot comes
 * from the visitor's browser, so every field is checked here.
 */

/** One element of the page. */
export type PageElement = {
  /** The snapshot's ref, which Playwright Lite's `getByRef` takes. */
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

/** Caps that keep a page state, and the decision requests built from it, small. */
export const pageLimits = {
  elements: 120,
  options: 30,
  text: 120,
  depth: 60,
} as const;

/** The roles the agent can point at or act on. */
const keptRoles = new Set([
  "heading",
  "link",
  "button",
  "textbox",
  "searchbox",
  "spinbutton",
  "checkbox",
  "switch",
  "radio",
  "combobox",
  "listbox",
  "tab",
  "menuitem",
  "img",
]);

const checkable = new Set(["checkbox", "switch", "radio"]);

/** A snapshot node, with only the fields the agent reads, each checked. */
type SnapshotNode = {
  role?: string;
  name?: string;
  ref?: string;
  text?: string;
  url?: string;
  checked: boolean;
  selected: boolean;
  /** Hidden from assistive technology, as everything but an open dropdown is. */
  ariaHidden: boolean;
  children: unknown[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function clip(text: string) {
  const trimmed = text.trim();
  return trimmed.length > pageLimits.text
    ? `${trimmed.slice(0, pageLimits.text - 1)}…`
    : trimmed;
}

const optionalText = (value: unknown) =>
  typeof value === "string" ? clip(value) : undefined;

function node(value: unknown): SnapshotNode | undefined {
  if (!isRecord(value)) return undefined;
  return {
    role: optionalText(value.role),
    name: optionalText(value.name),
    ref:
      typeof value.ref === "string" && /^[a-z0-9]{1,16}$/i.test(value.ref)
        ? value.ref
        : undefined,
    text: optionalText(value.text),
    url: optionalText(value.url),
    checked: value.checked === true,
    selected: value.selected === true,
    ariaHidden: value.ariaHidden === true,
    children: Array.isArray(value.children) ? value.children : [],
  };
}

/** The text a node shows, such as a closed dropdown's value. */
function textOf(value: unknown, depth = 0): string {
  if (typeof value === "string") return clip(value);
  const entry = node(value);
  if (!entry || depth > pageLimits.depth) return "";
  if (entry.text) return entry.text;
  return clip(
    entry.children
      .map((child) => textOf(child, depth + 1))
      .filter(Boolean)
      .join(" ")
  );
}

function toElement(
  entry: SnapshotNode & { ref: string; role: string },
  heading: string,
  near: string
): PageElement {
  const element: PageElement = {
    ref: entry.ref,
    role: entry.role,
    name: entry.name ?? "",
  };
  if (heading && heading !== element.name) element.heading = heading;
  if (near && near !== heading && near !== element.name) element.near = near;
  if (entry.url) element.url = entry.url;
  // An unticked ARIA checkbox, such as shadcn's, has no `checked` in the snapshot.
  if (checkable.has(entry.role)) element.checked = entry.checked;
  if (entry.role === "textbox" && entry.text) element.value = entry.text;
  if (entry.role === "combobox" || entry.role === "listbox") {
    const options = entry.children
      .map(node)
      .filter((child) => child?.role === "option");
    // A closed shadcn Select lists no options, only the value it shows.
    if (options.length > 0)
      element.options = options
        .slice(0, pageLimits.options)
        .map((option) => option!.name ?? "");
    const selected = options.find((option) => option!.selected);
    const shown = textOf(entry);
    if (selected?.name) element.selected = selected.name;
    else if (options.length === 0 && shown) element.selected = shown;
  }
  return element;
}

/**
 * The elements of `snapshot` the agent can act on, in document order, each
 * with the heading and the text before it.
 */
export function readPage(route: string, snapshot: unknown): PageState {
  const elements: PageElement[] = [];
  let heading = "";
  let near = "";
  const visit = (value: unknown, depth: number) => {
    if (depth > pageLimits.depth) return;
    if (typeof value === "string") {
      if (value.trim()) near = clip(value);
      return;
    }
    const entry = node(value);
    // What an open dropdown hides is out of reach until it closes.
    if (!entry || entry.ariaHidden) return;
    const { ref, role } = entry;
    if (
      ref &&
      role &&
      keptRoles.has(role) &&
      elements.length < pageLimits.elements
    )
      elements.push(toElement({ ...entry, ref, role }, heading, near));
    if (role === "heading" && entry.name) heading = near = entry.name;
    else if (entry.text && role !== "textbox") near = entry.text;
    // A dropdown's options are part of its element.
    if (role === "combobox" || role === "listbox") return;
    for (const child of entry.children) visit(child, depth + 1);
  };
  for (const value of Array.isArray(snapshot) ? snapshot : [snapshot])
    visit(value, 0);
  return { route: clip(route), elements };
}

/** How an element reads in a step and in a decision: `button "Add task"`. */
export function describeElement(element: Pick<PageElement, "role" | "name">) {
  return element.name ? `${element.role} "${element.name}"` : element.role;
}
