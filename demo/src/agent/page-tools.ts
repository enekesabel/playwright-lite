import { createPage } from "@enekesabel/playwright-lite";
import type { Locator } from "@playwright/test";
import {
  pageLimits,
  type PageElement,
  type PageState,
  type ToolResult,
} from "../../shared/protocol.ts";
import { clearPointer, movePointer, showClickCue, sleep } from "./cues.ts";
import { choosePacing, typingTimeout, type Pacing } from "./pacing.ts";
import { readableLocator, type SnapshotEntry } from "./readable-locator.ts";

/** Each Playwright Lite call's own limit. The pauses between calls are outside it. */
const actionTimeout = 5_000;

/** Playwright Lite's page for this document: every tool runs through it. */
const page = createPage({ actionTimeout, navigationTimeout: 5_000 });

function currentPacing() {
  return choosePacing({
    reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
    dev: import.meta.env.DEV,
    search: location.search,
  });
}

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
  /** Hidden from assistive technology, as everything but an open dropdown is. */
  ariaHidden?: boolean;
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

const checkable = new Set(["checkbox", "switch", "radio"]);

/** The text a node shows, such as a closed dropdown's value. */
function textOf(node: SnapshotNode | string): string {
  if (typeof node === "string") return node.trim();
  if (node.text) return node.text.trim();
  return (node.children ?? []).map(textOf).filter(Boolean).join(" ");
}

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
  // An unticked ARIA checkbox, such as shadcn's, has no `checked` in the snapshot.
  if (checkable.has(node.role)) element.checked = node.checked === true;
  if (node.role === "textbox" && node.text) element.value = clip(node.text);
  if (node.role === "combobox" || node.role === "listbox") {
    const options = (node.children ?? []).filter(
      (child): child is SnapshotNode =>
        typeof child === "object" && child.role === "option"
    );
    // A closed shadcn Select lists no options, only the value it shows.
    if (options.length > 0)
      element.options = options
        .slice(0, pageLimits.options)
        .map((option) => clip(option.name ?? ""));
    const selected = options.find((option) => option.selected);
    const shown = textOf(node);
    if (selected?.name) element.selected = clip(selected.name);
    else if (options.length === 0 && shown) element.selected = clip(shown);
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
    // What an open dropdown hides is out of reach until it closes.
    if (node.ariaHidden) return;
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

type Box = { x: number; y: number; width: number; height: number };

const centre = (box: Box) => ({
  x: box.x + box.width / 2,
  y: box.y + box.height / 2,
});

/**
 * Brings `target` into view and glides the pointer onto it, then rests there,
 * as a person's hand would before acting. Hovering it moves Playwright Lite's
 * own pointer there too, which highlights a dropdown option. Resolves to
 * where the pointer rests.
 */
async function approach(target: Locator, pacing: Pacing) {
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  if (!box) throw new Error("The element has no box to point at.");
  await movePointer(centre(box), pacing.pointerMove);
  await target.hover();
  await sleep(pacing.pointerRest);
  return centre(box);
}

/** The pointer goes to `target`, the click cue plays, and after a short pause `act` clicks. */
async function clickPaced(
  target: Locator,
  pacing: Pacing,
  act: () => Promise<void> = () => target.click()
) {
  const point = await approach(target, pacing);
  await showClickCue(point, pacing.clickCue);
  await sleep(pacing.afterCue);
  await act();
}

/**
 * What a step did: the Playwright Lite calls the visitor sees in its card,
 * such as `page.getByRef("e40").pressSequentially("Buy milk", { delay: 70 })`.
 */
type Calls = string[];

const quote = (text: string) => JSON.stringify(text);

/**
 * Runs `action` and reads the page after it. A failure comes back as a result,
 * not a throw: CopilotKit ends the run when a tool throws, and the agent
 * would never learn why. An action that changes the page ends with a pause,
 * so the change registers before the next step.
 */
async function act(
  action: (pacing: Pacing) => Promise<Calls | void>,
  { pause = true } = {}
): Promise<ToolResult & { calls?: Calls }> {
  try {
    await page.hideHighlight();
    const pacing = currentPacing();
    const before = JSON.stringify(await readPage());
    const calls = await action(pacing);
    await settle();
    if (pause) await sleep(pacing.betweenSteps);
    const after = await readPage();
    const changed = JSON.stringify(after) !== before;
    return calls
      ? { ok: true, changed, page: after, calls }
      : { ok: true, changed, page: after };
  } catch (error) {
    return { ok: false, error: message(error) };
  }
}

/** How a Playwright Lite call on `ref` reads in the step's card. */
const onRef = (ref: string) => `page.getByRef(${quote(ref)})`;

/**
 * Chooses `option` in the dropdown `ref` names: shadcn's Select, which opens
 * on a click on its trigger and lists its options in a listbox. Without an
 * `option`, it only opens the dropdown, so the agent can read its options.
 * `ref` may also name the listbox of a dropdown already open.
 */
async function choose(ref: string, option: string | undefined, pacing: Pacing) {
  const calls: Calls = [];
  const { role } = await snapshotEntry(ref);
  const list =
    role === "listbox" ? page.getByRef(ref) : app.getByRole("listbox");
  if (role !== "listbox") {
    const trigger = page.getByRef(ref);
    if ((await trigger.getAttribute("aria-expanded")) !== "true") {
      await clickPaced(trigger, pacing);
      calls.push(`${onRef(ref)}.click()`);
    }
    await list.waitFor();
  }
  if (option === undefined) return calls;
  const choice = list.getByRole("option", { name: option, exact: true });
  try {
    await clickPaced(choice, pacing);
  } catch (error) {
    // An open dropdown blocks the rest of the page, so a failed choice closes it.
    await page.keyboard.press("Escape");
    throw error;
  }
  // Until its closing animation ends, the dropdown still hides the rest of the page.
  await list.waitFor({ state: "hidden" });
  calls.push(`page.getByRole("option", { name: ${quote(option)} }).click()`);
  return calls;
}

/** The page operations the agent calls, by tool name. Each runs on Playwright Lite. */
export const pageTools = {
  read_page: () => act(async () => {}, { pause: false }),

  go_to: ({ url, ref }: { url: string; ref?: string }) =>
    act(async (pacing) => {
      // Same-document only: a page load would end every script on the page, this one included.
      if (!/^#\/[\w-]*$/.test(url))
        throw new Error(`${url} is not a page of this app.`);
      // The pointer follows the link the step names; the step itself goes to its URL.
      const go = () => page.goto(url).then(() => {});
      if (ref) await clickPaced(page.getByRef(ref), pacing, go);
      else await go();
    }),

  /** Highlights with a role locator where one fits, since the highlight's label shows the locator. */
  point_at: async ({ ref }: { ref: string }) => {
    let target = page.getByRef(ref);
    const result = await act(
      async (pacing) => {
        target = await readableLocator(page, await snapshotEntry(ref));
        await target.scrollIntoViewIfNeeded();
        const box = await target.boundingBox();
        // Near the start of a wide element, such as a heading, rather than its middle.
        if (box)
          await movePointer(
            {
              x: box.x + Math.min(box.width * 0.75, 140),
              y: box.y + box.height * 0.6,
            },
            pacing.pointerMove,
            true
          );
        await target.highlight();
      },
      { pause: false }
    );
    // The step's card shows the locator that ran.
    return result.ok ? { ...result, locator: `page.${target}` } : result;
  },

  click: ({ ref }: { ref: string }) =>
    act((pacing) => clickPaced(page.getByRef(ref), pacing)),

  /** Types as a person would, a character at a time, into a field it empties first. */
  fill: ({ ref, text }: { ref: string; text: string }) =>
    act(async (pacing) => {
      const target = page.getByRef(ref);
      const calls: Calls = [];
      await approach(target, pacing);
      if (await target.inputValue()) {
        await target.clear();
        calls.push(`${onRef(ref)}.clear()`);
      }
      await target.pressSequentially(text, {
        delay: pacing.typeDelay,
        timeout: typingTimeout(text, pacing, actionTimeout),
      });
      calls.push(
        `${onRef(ref)}.pressSequentially(${quote(text)}, { delay: ${pacing.typeDelay} })`
      );
      return calls;
    }),

  check: ({ ref }: { ref: string }) =>
    act((pacing) => {
      const target = page.getByRef(ref);
      return clickPaced(target, pacing, () => target.check());
    }),

  uncheck: ({ ref }: { ref: string }) =>
    act((pacing) => {
      const target = page.getByRef(ref);
      return clickPaced(target, pacing, () => target.uncheck());
    }),

  select_option: ({ ref, option }: { ref: string; option?: string }) =>
    act((pacing) => choose(ref, option, pacing)),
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
