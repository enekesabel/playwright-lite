import { pageGlobalNames } from "virtual:playwright-lite-globals";
import { afterEach, describe, expect, it } from "vitest";

import type { createPage, expect as liteExpect } from "../../../src/index";
import { signature } from "../image";

type Page = ReturnType<typeof createPage>;
type FrameWindow = Window &
  typeof globalThis & {
    createPage?: typeof createPage;
    liteExpect?: typeof liteExpect;
  };

let frame: HTMLIFrameElement | undefined;

afterEach(() => {
  frame?.remove();
  frame = undefined;
});

/**
 * The adapter, loaded as a module of its own in a same-origin frame showing
 * `body`. The test runner shares the test's realm and needs these globals
 * itself, so the page changing them is the frame's. Vitest rewrites the
 * adapter's dynamic imports to go through its runner, which the frame lacks,
 * so the frame gets the pass-through runner Vitest gives its workers.
 */
async function adapterFrame(body: string): Promise<FrameWindow> {
  frame = document.createElement("iframe");
  frame.srcdoc = `${body}<script>
    window.__vitest_browser_runner__ = { wrapDynamicImport: (f) => f() };
  </script><script type="module">
    import { createPage, expect } from "/src/index.ts";
    Object.assign(window, { createPage, liteExpect: expect });
  </script>`;
  document.body.appendChild(frame);
  const frameWindow = frame.contentWindow as FrameWindow;
  await expect
    .poll(() => frameWindow.createPage, { timeout: 10_000 })
    .toBeTruthy();
  return frameWindow;
}

/** Deletes or replaces every kept global of `frameWindow`, as a page script can. */
function changeGlobals(
  frameWindow: FrameWindow,
  change: "deleted" | "replaced"
) {
  const host = frameWindow as unknown as Record<string, unknown>;
  for (const name of pageGlobalNames) {
    if (change === "deleted") delete host[name];
    else host[name] = "foo";
  }
}

/**
 * What a fake clock, such as Sinon's or Vitest's, does to `frameWindow` until
 * the test moves it on: the time stands still and nothing scheduled runs.
 */
function stopClock(frameWindow: FrameWindow) {
  const PageDate = frameWindow.Date;
  const date = PageDate.now();
  const time = frameWindow.performance.now();
  frameWindow.Date = class extends PageDate {
    static now = () => date;
  } as DateConstructor;
  frameWindow.performance.now = () => time;
  for (const name of ["setTimeout", "setInterval", "requestAnimationFrame"])
    Object.assign(frameWindow, { [name]: () => 1 });
  for (const name of ["clearTimeout", "clearInterval", "cancelAnimationFrame"])
    Object.assign(frameWindow, { [name]: () => {} });
}

const markup = `
  <button onclick="document.body.dataset.clicked = 'yes'">Go</button>
  <input>
  <select><option>first</option><option>second</option></select>
  <ul><li>one</li><li>two</li></ul>
  <canvas></canvas>`;

/** Settled into this realm: the frame's values have the frame's prototypes. */
function settle(result: Promise<unknown>) {
  return result.then(
    (value) => ({ value: structuredClone(value) }),
    (error: unknown) => ({ error: String(error) })
  );
}

// Contract coverage: the corpus deletes one global per test (`Node` for click
// and fill, `Event` for selectOption, `MutationObserver` for waitForSelector),
// its deleted-`Map` count and overridden-`URL`/`Date`/`RegExp` evaluate tests
// stop at the harness transport and at a mid-test navigation, its
// deleted-`Array` screenshot test compares against a snapshot image, and no
// spec replaces a global with a working one.
describe("page globals", () => {
  const cases: [
    string,
    (page: Page, frameWindow: FrameWindow) => Promise<unknown>,
    unknown,
  ][] = [
    [
      "locator.click",
      async (page, frameWindow) => {
        await page.locator("button").click();
        return frameWindow.document.body.dataset.clicked;
      },
      "yes",
    ],
    [
      "locator.fill",
      async (page, frameWindow) => {
        await page.locator("input").fill("typed");
        return frameWindow.document.querySelector("input")!.value;
      },
      "typed",
    ],
    [
      "locator.selectOption",
      (page) => page.locator("select").selectOption("second"),
      ["second"],
    ],
    [
      "page.waitForSelector",
      async (page, frameWindow) => {
        setTimeout(() => {
          frameWindow.document.body.insertAdjacentHTML(
            "beforeend",
            "<p class=late>late</p>"
          );
        }, 50);
        const handle = await page.waitForSelector(".late");
        return handle && (await handle.textContent());
      },
      "late",
    ],
    ["locator.count", (page) => page.locator("li").count(), 2],
    [
      "page.screenshot",
      async (page) => signature(await page.screenshot({ fullPage: true })),
      "png",
    ],
    [
      "page.evaluate",
      (page) => page.evaluate((year) => ({ year, list: ["a", 1] }), 2023),
      { year: 2023, list: ["a", 1] },
    ],
  ];

  for (const change of ["deleted", "replaced"] as const) {
    for (const [apiName, run, expected] of cases) {
      it(`${apiName} after the page ${change} every kept global`, async () => {
        const frameWindow = await adapterFrame(markup);
        const page = frameWindow.createPage!();
        changeGlobals(frameWindow, change);
        expect(await settle(run(page, frameWindow))).toEqual({
          value: expected,
        });
      });
    }
  }

  it("uses a working replacement the page made before createPage()", async () => {
    const frameWindow = await adapterFrame(markup);
    const constructed: string[] = [];
    const PageEvent = frameWindow.Event;
    frameWindow.Event = class extends PageEvent {
      constructor(type: string, init?: EventInit) {
        super(type, init);
        constructed.push(type);
      }
    };
    const page = frameWindow.createPage!();
    expect(await settle(page.locator("select").selectOption("second"))).toEqual(
      { value: ["second"] }
    );
    expect(constructed).toEqual(["input", "change"]);
  });

  it("uses the global as it was when the adapter loaded once the page's is no longer valid", async () => {
    const frameWindow = await adapterFrame(markup);
    changeGlobals(frameWindow, "replaced");
    const page = frameWindow.createPage!();
    expect(await settle(page.locator("li").count())).toEqual({ value: 2 });
  });

  // Playwright keeps its timeouts in Node and its injected script's timers in
  // `UtilityScript.builtins`, out of a fake clock's reach.
  const expiring: [
    string,
    (page: Page, frameWindow: FrameWindow) => Promise<unknown>,
  ][] = [
    ["locator.click", (page) => page.locator("#none").click({ timeout: 50 })],
    [
      "locator.waitFor",
      (page) => page.locator("#none").waitFor({ timeout: 50 }),
    ],
    [
      "page.waitForFunction",
      (page) => page.waitForFunction(() => false, undefined, { timeout: 50 }),
    ],
    [
      "page.waitForEvent",
      (page) => page.waitForEvent("dialog", { timeout: 50 }),
    ],
    ["page.waitForURL", (page) => page.waitForURL("**/none", { timeout: 50 })],
    [
      "expect(locator).toBeVisible",
      (page, { liteExpect }) =>
        liteExpect!(page.locator("#none")).toBeVisible({ timeout: 50 }),
    ],
    [
      "expect.poll",
      (_, { liteExpect }) =>
        liteExpect!.poll(() => 1, { timeout: 50, intervals: [5] }).toBe(2),
    ],
    [
      "expect(callback).toPass",
      (_, { liteExpect }) =>
        liteExpect!(() => Promise.reject(new Error("no"))).toPass({
          timeout: 50,
          intervals: [5],
        }),
    ],
  ];

  for (const when of ["before", "after"] as const) {
    const stoppedPage = async () => {
      const frameWindow = await adapterFrame(markup);
      if (when === "before") stopClock(frameWindow);
      const page = frameWindow.createPage!();
      if (when === "after") stopClock(frameWindow);
      return { page, frameWindow };
    };

    for (const [apiName, run, expected] of [
      // The other two wait for nothing.
      ...cases.filter(
        ([apiName]) => !["locator.count", "page.evaluate"].includes(apiName)
      ),
      [
        "page.waitForTimeout",
        (page) => page.waitForTimeout(20),
        undefined,
      ] satisfies (typeof cases)[number],
    ]) {
      it(`${apiName} after the page stopped its clock ${when} createPage()`, async () => {
        const { page, frameWindow } = await stoppedPage();
        expect(await settle(run(page, frameWindow))).toEqual({
          value: expected,
        });
      });
    }

    for (const [apiName, run] of expiring) {
      it(`${apiName} times out after the page stopped its clock ${when} createPage()`, async () => {
        const { page, frameWindow } = await stoppedPage();
        expect(await settle(run(page, frameWindow))).toEqual({
          error: expect.stringMatching(/timeout:? 50ms/i),
        });
      });
    }
  }
});
