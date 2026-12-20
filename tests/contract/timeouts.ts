// The Playwright provider adds `context` to the command context.
/// <reference types="@vitest/browser-playwright" />
import type { Page } from "@playwright/test";
import type { BrowserCommandContext } from "vitest/node";

/**
 * The `timeouts` rule's naming cases: every Page and Locator call that takes
 * a `timeout`, set up never to finish. `rules/timeouts.test.ts` runs them on
 * this package's page, and `nativeTimeoutNames` runs the same cases on a page
 * of the pinned Playwright, in Node, so each name Lite reports is read from
 * Playwright at test time. Neither may import Vitest here: the Node side loads
 * this module from the Vitest configuration, outside the test runner.
 */
export type TimeoutCase = readonly [
  apiName: string,
  run: (page: Page, options: { timeout: number }) => Promise<unknown>,
  /** What the test document needs before this call waits. */
  setup?: "loading" | "back" | "forward" | "font" | "touch",
];

export const timeoutCases: TimeoutCase[] = [
  ["page.ariaSnapshot", (page, o) => page.ariaSnapshot(o), "loading"],
  ["page.ariaSnapshotJSON", (page, o) => page.ariaSnapshotJSON(o), "loading"],
  ["page.check", (page, o) => page.check("#never", o)],
  ["page.click", (page, o) => page.click("#never", o)],
  ["page.dblclick", (page, o) => page.dblclick("#never", o)],
  ["page.dispatchEvent", (page, o) => page.dispatchEvent("#never", "x", {}, o)],
  ["page.dragAndDrop", (page, o) => page.dragAndDrop("#never", "#never", o)],
  ["page.fill", (page, o) => page.fill("#never", "x", o)],
  ["page.focus", (page, o) => page.focus("#never", o)],
  ["page.getAttribute", (page, o) => page.getAttribute("#never", "name", o)],
  ["page.goBack", (page, o) => page.goBack(o), "back"],
  ["page.goForward", (page, o) => page.goForward(o), "forward"],
  [
    "page.goto",
    (page, o) => page.goto("#goto", { ...o, waitUntil: "networkidle" }),
  ],
  ["page.hover", (page, o) => page.hover("#never", o)],
  ["page.innerHTML", (page, o) => page.innerHTML("#never", o)],
  ["page.innerText", (page, o) => page.innerText("#never", o)],
  ["page.inputValue", (page, o) => page.inputValue("#never", o)],
  ["page.isChecked", (page, o) => page.isChecked("#never", o)],
  ["page.isDisabled", (page, o) => page.isDisabled("#never", o)],
  ["page.isEditable", (page, o) => page.isEditable("#never", o)],
  ["page.isEnabled", (page, o) => page.isEnabled("#never", o)],
  ["page.press", (page, o) => page.press("#never", "a", o)],
  // A capture waits for fonts first, so a pending one holds it.
  ["page.screenshot", (page, o) => page.screenshot(o), "font"],
  ["page.selectOption", (page, o) => page.selectOption("#never", "x", o)],
  ["page.setChecked", (page, o) => page.setChecked("#never", true, o)],
  ["page.setInputFiles", (page, o) => page.setInputFiles("#never", [], o)],
  ["page.tap", (page, o) => page.tap("#never", o), "touch"],
  ["page.textContent", (page, o) => page.textContent("#never", o)],
  ["page.type", (page, o) => page.type("#never", "x", o)],
  ["page.uncheck", (page, o) => page.uncheck("#never", o)],
  ["page.waitForEvent", (page, o) => page.waitForEvent("load", o)],
  [
    "page.waitForFunction",
    (page, o) => page.waitForFunction("false", undefined, o),
  ],
  [
    "page.waitForLoadState",
    (page, o) => page.waitForLoadState(undefined, o),
    "loading",
  ],
  [
    "page.waitForLoadState",
    (page, o) => page.waitForLoadState("networkidle", o),
  ],
  ["page.waitForNavigation", (page, o) => page.waitForNavigation(o)],
  ["page.waitForRequest", (page, o) => page.waitForRequest("**/never", o)],
  ["page.waitForResponse", (page, o) => page.waitForResponse("**/never", o)],
  ["page.waitForSelector", (page, o) => page.waitForSelector("#never", o)],
  ["page.waitForURL", (page, o) => page.waitForURL("**/*#never", o)],
  ["locator.ariaSnapshot", (page, o) => page.locator("#never").ariaSnapshot(o)],
  [
    "locator.ariaSnapshotJSON",
    (page, o) => page.locator("#never").ariaSnapshotJSON(o),
  ],
  ["locator.blur", (page, o) => page.locator("#never").blur(o)],
  ["locator.boundingBox", (page, o) => page.locator("#never").boundingBox(o)],
  ["locator.check", (page, o) => page.locator("#never").check(o)],
  ["locator.clear", (page, o) => page.locator("#never").clear(o)],
  ["locator.click", (page, o) => page.locator("#never").click(o)],
  ["locator.dblclick", (page, o) => page.locator("#never").dblclick(o)],
  [
    "locator.dispatchEvent",
    (page, o) => page.locator("#never").dispatchEvent("x", {}, o),
  ],
  [
    "locator.dragTo",
    (page, o) => page.locator("#never").dragTo(page.locator("#never"), o),
  ],
  [
    "locator.elementHandle",
    (page, o) => page.locator("#never").elementHandle(o),
  ],
  [
    "locator.evaluate",
    (page, o) =>
      page.locator("#never").evaluate((element) => element.id, undefined, o),
  ],
  [
    "locator.evaluateHandle",
    (page, o) =>
      page.locator("#never").evaluateHandle((element) => element, undefined, o),
  ],
  ["locator.fill", (page, o) => page.locator("#never").fill("x", o)],
  ["locator.focus", (page, o) => page.locator("#never").focus(o)],
  [
    "locator.getAttribute",
    (page, o) => page.locator("#never").getAttribute("name", o),
  ],
  ["locator.hover", (page, o) => page.locator("#never").hover(o)],
  ["locator.innerHTML", (page, o) => page.locator("#never").innerHTML(o)],
  ["locator.innerText", (page, o) => page.locator("#never").innerText(o)],
  ["locator.inputValue", (page, o) => page.locator("#never").inputValue(o)],
  ["locator.isChecked", (page, o) => page.locator("#never").isChecked(o)],
  ["locator.isDisabled", (page, o) => page.locator("#never").isDisabled(o)],
  ["locator.isEditable", (page, o) => page.locator("#never").isEditable(o)],
  ["locator.isEnabled", (page, o) => page.locator("#never").isEnabled(o)],
  ["locator.press", (page, o) => page.locator("#never").press("a", o)],
  [
    "locator.pressSequentially",
    (page, o) => page.locator("#never").pressSequentially("x", o),
  ],
  ["locator.screenshot", (page, o) => page.locator("#never").screenshot(o)],
  [
    "locator.scrollIntoViewIfNeeded",
    (page, o) => page.locator("#never").scrollIntoViewIfNeeded(o),
  ],
  [
    "locator.selectOption",
    (page, o) => page.locator("#never").selectOption("x", o),
  ],
  ["locator.selectText", (page, o) => page.locator("#never").selectText(o)],
  [
    "locator.setChecked",
    (page, o) => page.locator("#never").setChecked(true, o),
  ],
  [
    "locator.setInputFiles",
    (page, o) => page.locator("#never").setInputFiles([], o),
  ],
  ["locator.tap", (page, o) => page.locator("#never").tap(o), "touch"],
  ["locator.textContent", (page, o) => page.locator("#never").textContent(o)],
  ["locator.type", (page, o) => page.locator("#never").type("x", o)],
  ["locator.uncheck", (page, o) => page.locator("#never").uncheck(o)],
  ["locator.waitFor", (page, o) => page.locator("#never").waitFor(o)],
];

/**
 * Cases a blank page of the pinned Playwright cannot hold until a 20 ms
 * timeout, so their names stay written out: the snapshots and the capture
 * race the timer with nothing to wait for, `goBack` and `goForward` find no
 * history entry, the relative `goto` URL is invalid without a document, and
 * the page has already loaded and gone idle.
 */
export const withoutNativeTimeout = new Set([
  "page.ariaSnapshot",
  "page.ariaSnapshotJSON",
  "page.goBack",
  "page.goForward",
  "page.goto",
  "page.screenshot",
  "page.waitForLoadState",
]);

/**
 * Runs every other case with a 20 ms timeout on a blank page of the pinned
 * Playwright and returns the API name its timeout error starts with, `null`
 * where it did not time out, and `undefined` for a case it skipped.
 */
export async function nativeTimeoutNames({
  context,
}: BrowserCommandContext): Promise<(string | null | undefined)[]> {
  // A context of its own, so the cases never touch the tester's page; touch
  // lets the taps wait for their element.
  const native = await context.browser()!.newContext({ hasTouch: true });
  try {
    const page = await native.newPage();
    const names: (string | null | undefined)[] = [];
    for (const [apiName, run] of timeoutCases) {
      if (withoutNativeTimeout.has(apiName)) {
        names.push(undefined);
        continue;
      }
      const error = await run(page, { timeout: 20 }).then(
        () => undefined,
        (error: Error) => error
      );
      names.push(error?.message.match(/^(\S+): Timeout /)?.[1] ?? null);
    }
    return names;
  } finally {
    await native.close();
  }
}

declare module "vitest/browser" {
  interface BrowserCommands {
    nativeTimeoutNames: () => Promise<(string | null | undefined)[]>;
  }
}
