import type { ReactFrontendTool } from "@copilotkit/react-core/v2";
import { createPage } from "@enekesabel/playwright-lite";
import type { Locator } from "@playwright/test";
import { z } from "zod";
import { tools, type ToolResult } from "../../shared/protocol.ts";
import { clearPointer, movePointer, showClickCue, sleep } from "./cues.ts";
import { choosePacing, typingTimeout, type Pacing } from "./pacing.ts";
import { readableLocator } from "./readable-locator.ts";

/**
 * The agent's hands: CopilotKit frontend tools that run in this page, each on
 * Playwright Lite. The runtime decides which to call and on which element;
 * the browser does the rest, here.
 */

/** Each Playwright Lite call's own limit. The pauses between calls are outside it. */
const actionTimeout = 5_000;

/** Playwright Lite's page for this document: one call, no browser to launch. */
const page = createPage({ actionTimeout, navigationTimeout: 5_000 });

/** The app the agent works on. The chat sits outside it, so the agent never reads or acts on the chat. */
const app = page.locator("#app");

/** The Playwright Lite calls a step made, which its card in the chat shows. */
type Calls = string[];

/**
 * Runs a step and reads the app after it: its route and Playwright Lite's AI
 * snapshot, whose refs `getByRef` takes. A failure comes back as a result,
 * not a throw: CopilotKit ends the run when a tool throws, and the agent
 * would never learn why.
 */
async function step(
  action: (pacing: Pacing, calls: Calls) => Promise<void>,
  { pause = true } = {}
): Promise<ToolResult> {
  try {
    await page.hideHighlight();
    const pacing = currentPacing();
    const calls: Calls = [];
    await action(pacing, calls);
    await settle();
    // A change registers with the visitor before the next step.
    if (pause) await sleep(pacing.betweenSteps);
    const snapshot = await app.ariaSnapshotJSON({ mode: "ai" });
    return { ok: true, route: location.hash || "#/", snapshot, calls };
  } catch (error) {
    return { ok: false, error: firstLine(error) };
  }
}

const ref = z.string().describe("The element's ref in the page snapshot.");
const element = z.string().describe("How the element reads, for the visitor.");

/** The page operations, as CopilotKit frontend tools. */
export const pageTools: ReactFrontendTool<any>[] = [
  {
    name: tools.readPage,
    description: "Read the app's elements from its AI snapshot.",
    parameters: z.object({ intent: z.enum(["show", "do"]).optional() }),
    handler: () =>
      step(
        async (_, calls) => {
          calls.push(`page.locator('#app').ariaSnapshotJSON({ mode: 'ai' })`);
        },
        { pause: false }
      ),
  },
  {
    name: tools.goTo,
    description:
      "Go to another page of the app, pointing at the link it follows.",
    parameters: z.object({ url: z.string(), element, ref: ref.optional() }),
    handler: ({ url, ref }: { url: string; ref?: string }) =>
      step(async (pacing, calls) => {
        // Same-document only: a page load would end every script on the page, this one included.
        if (!/^#\/[\w-]*$/.test(url))
          throw new Error(`${url} is not a page of this app.`);
        // The pointer follows the link; the step itself goes to its URL.
        if (ref) await approachAndCue(page.getByRef(ref), pacing);
        await page.goto(url);
        calls.push(`page.goto(${quote(url)})`);
      }),
  },
  {
    name: tools.pointAt,
    description: "Highlight an element and point at it.",
    parameters: z.object({ ref, element, role: z.string(), name: z.string() }),
    handler: (args: { ref: string; role: string; name: string }) =>
      step(
        async (pacing, calls) => {
          // The highlight's label shows the locator, so it reads like Playwright code where it can.
          const target = await readableLocator(page, args);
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
          calls.push(`${code(target)}.highlight()`);
        },
        { pause: false }
      ),
  },
  {
    name: tools.click,
    description: "Click an element.",
    parameters: z.object({ ref, element }),
    handler: ({ ref }: { ref: string }) =>
      step(async (pacing, calls) => {
        const target = page.getByRef(ref);
        await approachAndCue(target, pacing);
        await target.click();
        calls.push(`${code(target)}.click()`);
      }),
  },
  {
    name: tools.fill,
    description: "Type text into a field, a character at a time.",
    parameters: z.object({ ref, element, text: z.string() }),
    handler: ({ ref, text }: { ref: string; text: string }) =>
      step(async (pacing, calls) => {
        const target = page.getByRef(ref);
        await approach(target, pacing);
        if (await target.inputValue()) {
          await target.clear();
          calls.push(`${code(target)}.clear()`);
        }
        // Types as a person would, so the visitor can follow it.
        await target.pressSequentially(text, {
          delay: pacing.typeDelay,
          timeout: typingTimeout(text, pacing, actionTimeout),
        });
        calls.push(
          `${code(target)}.pressSequentially(${quote(text)}, { delay: ${pacing.typeDelay} })`
        );
      }),
  },
  {
    name: tools.check,
    description: "Tick a checkbox.",
    parameters: z.object({ ref, element }),
    handler: ({ ref }: { ref: string }) =>
      step(async (pacing, calls) => {
        const target = page.getByRef(ref);
        await approachAndCue(target, pacing);
        await target.check();
        calls.push(`${code(target)}.check()`);
      }),
  },
  {
    name: tools.uncheck,
    description: "Untick a checkbox.",
    parameters: z.object({ ref, element }),
    handler: ({ ref }: { ref: string }) =>
      step(async (pacing, calls) => {
        const target = page.getByRef(ref);
        await approachAndCue(target, pacing);
        await target.uncheck();
        calls.push(`${code(target)}.uncheck()`);
      }),
  },
  {
    name: tools.selectOption,
    description:
      "Choose an option in a dropdown: click it open, then click the option. Without an option, only open it.",
    parameters: z.object({ ref, element, option: z.string().optional() }),
    // shadcn's Select is a button that opens a listbox, so choosing is two clicks.
    handler: ({ ref, option }: { ref: string; option?: string }) =>
      step(async (pacing, calls) => {
        const trigger = page.getByRef(ref);
        const list = app.getByRole("listbox");
        // An open dropdown hides its trigger from the snapshot, so its ref is out of reach until it closes.
        if (!(await list.isVisible())) {
          await approachAndCue(trigger, pacing);
          await trigger.click();
          calls.push(`${code(trigger)}.click()`);
          await list.waitFor();
        }
        if (option === undefined) return;
        const choice = list.getByRole("option", { name: option, exact: true });
        try {
          await approachAndCue(choice, pacing);
          await choice.click();
        } catch (error) {
          // An open dropdown blocks the rest of the page, so a failed choice closes it.
          await page.keyboard.press("Escape");
          throw error;
        }
        calls.push(`${code(choice)}.click()`);
        // Until its closing animation ends, the dropdown still hides the rest of the page.
        await list.waitFor({ state: "hidden" });
      }),
  },
];

/**
 * Brings `target` into view and glides the agent's pointer onto it, then
 * rests there, as a person's hand would before acting. Hovering it moves
 * Playwright Lite's own pointer there too, which highlights a dropdown
 * option. Resolves to where the pointer rests.
 */
async function approach(target: Locator, pacing: Pacing) {
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  if (!box) throw new Error("The element has no box to point at.");
  const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await movePointer(centre, pacing.pointerMove);
  await target.hover();
  await sleep(pacing.pointerRest);
  return centre;
}

/** `approach`, then the click cue and a short pause, before the step clicks. */
async function approachAndCue(target: Locator, pacing: Pacing) {
  await showClickCue(await approach(target, pacing), pacing.clickCue);
  await sleep(pacing.afterCue);
}

function currentPacing() {
  return choosePacing({
    reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
    dev: import.meta.env.DEV,
    search: location.search,
  });
}

/** Lets the app render what the last action changed. */
function settle() {
  return new Promise((resolve) =>
    requestAnimationFrame(() => setTimeout(resolve, 50))
  );
}

/** How a locator reads in a step's card: Playwright's own `toString()`, with a ref as the `getByRef` call that made it. */
const code = (target: Locator) =>
  `page.${target}`.replace(/locator\('aria-ref=(\w+)'\)/, "getByRef('$1')");

/** A string as Playwright's `toString()` quotes it. */
const quote = (text: string) => `'${text.replace(/[\\']/g, "\\$&")}'`;

function firstLine(error: unknown) {
  return (error instanceof Error ? error.message : String(error)).split(
    "\n"
  )[0];
}

/** What a visitor does when they act on the page themselves. */
const visitorActions = ["pointerdown", "keydown", "wheel", "touchmove"];

/** A highlight stays until the visitor acts on the app: Playwright Lite's own input is untrusted, theirs is not. */
export function clearHighlightOnVisitorAction() {
  const onAction = (event: Event) => {
    if (
      event.isTrusted &&
      event.target instanceof Node &&
      document.getElementById("app")?.contains(event.target)
    ) {
      clearPointer();
      void page.hideHighlight();
    }
  };
  for (const type of visitorActions)
    window.addEventListener(type, onAction, { capture: true, passive: true });
  return () => {
    for (const type of visitorActions)
      window.removeEventListener(type, onAction, { capture: true });
  };
}
