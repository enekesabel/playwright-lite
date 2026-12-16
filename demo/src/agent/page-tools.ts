import { createPage } from "@enekesabel/playwright-lite";
import {
  pageLimits,
  type PageElement,
  type PageState,
  type ToolResult,
} from "../../shared/protocol.ts";
import { clearPointer, drawPointer, showClickCue } from "./cues.ts";
import { readableLocator, type SnapshotEntry } from "./readable-locator.ts";

/** Playwright Lite's page for this document: every tool runs through it. */
const page = createPage({ actionTimeout: 5_000, navigationTimeout: 5_000 });

/** The app the agent works on. The chat sits outside it, so the agent never reads or acts on the chat. */
const app = page.locator("#app");

type SnapshotNode = {
  role?: string;
  name?: string;
  ref?: string;
  text?: string;
  url?: string;
  checked?: boolean | "mixed";
  selected?: boolean;
  children?: (SnapshotNode | string)[];
};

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

function clip(text: string) {
  return text.length > 120 ? `${text.slice(0, 119)}…` : text;
}

function toElement(
  node: SnapshotNode & { ref: string; role: string },
  heading: string,
  near: string
): PageElement {
  const element: PageElement = {
    ref: node.ref,
    role: node.role,
    name: clip(node.name ?? ""),
  };
  if (heading && heading !== element.name) element.heading = heading;
  if (near && near !== heading && near !== element.name) element.near = near;
  if (node.url) element.url = node.url;
  if (node.checked !== undefined) element.checked = node.checked === true;
  if (node.role === "textbox" && node.text) element.value = clip(node.text);
  if (node.role === "combobox" || node.role === "listbox") {
    const options = (node.children ?? []).filter(
      (child): child is SnapshotNode =>
        typeof child === "object" && child.role === "option"
    );
    element.options = options
      .slice(0, pageLimits.options)
      .map((option) => clip(option.name ?? ""));
    const selected = options.find((option) => option.selected);
    if (selected?.name) element.selected = clip(selected.name);
  }
  return element;
}

/**
 * The app's elements in document order, each with the heading and the text
 * before it, from Playwright Lite's AI snapshot, whose refs `getByRef` takes.
 */
export async function readPage(): Promise<PageState> {
  const tree = (await app.ariaSnapshotJSON({ mode: "ai" })) as SnapshotNode[];
  const elements: PageElement[] = [];
  let heading = "";
  let near = "";
  const visit = (node: SnapshotNode | string) => {
    if (typeof node === "string") {
      if (node.trim()) near = clip(node.trim());
      return;
    }
    if (
      node.ref &&
      node.role &&
      keptRoles.has(node.role) &&
      elements.length < pageLimits.elements
    )
      elements.push(
        toElement(
          node as SnapshotNode & { ref: string; role: string },
          heading,
          near
        )
      );
    if (node.role === "heading" && node.name) heading = near = clip(node.name);
    else if (node.text && node.role !== "textbox") near = clip(node.text);
    // A dropdown's options are part of its element.
    if (node.role === "combobox" || node.role === "listbox") return;
    for (const child of node.children ?? []) visit(child);
  };
  for (const node of tree) visit(node);
  return { route: location.hash || "#/", elements };
}

/** The snapshot's entry for `ref`, or the ref alone when the app no longer shows it. */
async function snapshotEntry(ref: string): Promise<SnapshotEntry> {
  const find = (nodes: (SnapshotNode | string)[]): SnapshotNode | undefined => {
    for (const node of nodes) {
      if (typeof node === "string") continue;
      if (node.ref === ref) return node;
      const found = find(node.children ?? []);
      if (found) return found;
    }
    return undefined;
  };
  const tree = (await app.ariaSnapshotJSON({ mode: "ai" })) as SnapshotNode[];
  const node = find(tree);
  return { ref, role: node?.role, name: node?.name };
}

/** Removes what `point_at` drew. */
async function clearHighlight() {
  clearPointer();
  await page.hideHighlight();
}

/** Lets the app render what the last action changed. */
function settle() {
  return new Promise((resolve) =>
    requestAnimationFrame(() => setTimeout(resolve, 50))
  );
}

function message(error: unknown) {
  return (error instanceof Error ? error.message : String(error)).split(
    "\n"
  )[0];
}

/**
 * Runs `action` and reads the page after it. A failure comes back as a result,
 * not a throw: CopilotKit ends the run when a tool throws, and the agent
 * would never learn why.
 */
async function act(action: () => Promise<void>): Promise<ToolResult> {
  try {
    await clearHighlight();
    const before = JSON.stringify(await readPage());
    await action();
    await settle();
    const after = await readPage();
    return { ok: true, changed: JSON.stringify(after) !== before, page: after };
  } catch (error) {
    return { ok: false, error: message(error) };
  }
}

/** The page operations the agent calls, by tool name. Each runs on Playwright Lite. */
export const pageTools = {
  read_page: () => act(async () => {}),

  go_to: ({ url }: { url: string }) =>
    act(async () => {
      // Same-document only: a page load would end every script on the page, this one included.
      if (!/^#\/[\w-]*$/.test(url))
        throw new Error(`${url} is not a page of this app.`);
      await page.goto(url);
    }),

  /** Highlights with a role locator where one fits, since the highlight's label shows the locator. */
  point_at: async ({ ref }: { ref: string }) => {
    let target = page.getByRef(ref);
    const result = await act(async () => {
      target = await readableLocator(page, await snapshotEntry(ref));
      await target.scrollIntoViewIfNeeded();
      await target.highlight();
      const box = await target.boundingBox();
      if (box) drawPointer(box);
    });
    // The step's card shows the locator that ran.
    return result.ok ? { ...result, locator: `page.${target}` } : result;
  },

  click: ({ ref }: { ref: string }) =>
    act(async () => {
      const target = page.getByRef(ref);
      await target.scrollIntoViewIfNeeded();
      const box = await target.boundingBox();
      if (box) await showClickCue(box);
      await target.click();
    }),

  fill: ({ ref, text }: { ref: string; text: string }) =>
    act(() => page.getByRef(ref).fill(text)),

  check: ({ ref }: { ref: string }) => act(() => page.getByRef(ref).check()),

  uncheck: ({ ref }: { ref: string }) =>
    act(() => page.getByRef(ref).uncheck()),

  select_option: ({ ref, option }: { ref: string; option: string }) =>
    act(async () => {
      await page.getByRef(ref).selectOption({ label: option });
    }),
};

/** What a visitor does when they act on the page themselves. */
const visitorActions = ["pointerdown", "keydown", "wheel", "touchmove"];

/** A highlight stays until the visitor acts on the app: Playwright Lite's own input is untrusted, theirs is not. */
export function clearHighlightOnVisitorAction() {
  const onAction = (event: Event) => {
    if (
      event.isTrusted &&
      event.target instanceof Node &&
      document.getElementById("app")?.contains(event.target)
    )
      void clearHighlight();
  };
  for (const type of visitorActions)
    window.addEventListener(type, onAction, { capture: true, passive: true });
  return () => {
    for (const type of visitorActions)
      window.removeEventListener(type, onAction, { capture: true });
  };
}
