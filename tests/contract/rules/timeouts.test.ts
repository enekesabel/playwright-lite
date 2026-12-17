import { afterEach, describe, expect, it } from "vitest";
import type { Page } from "@playwright/test";

import { ADAPTER_TIMEOUT_ERROR } from "../../../src/errors";
import { createPage, expect as browserExpect } from "../../../src/index";
import { pendingFont } from "../fonts";
import { prepareTraversal } from "../history";
import { emulateTouch } from "../touch";

afterEach(() => {
  document.body.innerHTML = "";
});

describe("timeouts", () => {
  it("forwards explicit timeout through locator terminal actions", async () => {
    document.body.innerHTML = "";
    emulateTouch();
    const page = createPage();
    const locator = page.locator("#missing");
    const actions: [string, () => Promise<unknown>][] = [
      ["locator.click", () => locator.click({ timeout: 1 })],
      ["locator.fill", () => locator.fill("value", { timeout: 1 })],
      ["locator.press", () => locator.press("x", { timeout: 1 })],
      ["locator.clear", () => locator.clear({ timeout: 1 })],
      ["locator.hover", () => locator.hover({ timeout: 1 })],
      ["locator.tap", () => locator.tap({ timeout: 1 })],
      ["locator.dragTo", () => locator.dragTo(locator, { timeout: 1 })],
      ["locator.check", () => locator.check({ timeout: 1 })],
      ["locator.uncheck", () => locator.uncheck({ timeout: 1 })],
      ["locator.setChecked", () => locator.setChecked(true, { timeout: 1 })],
      [
        "locator.selectOption",
        () => locator.selectOption("value", { timeout: 1 }),
      ],
      ["locator.selectText", () => locator.selectText({ timeout: 1 })],
      [
        "locator.scrollIntoViewIfNeeded",
        () => locator.scrollIntoViewIfNeeded({ timeout: 1 }),
      ],
    ];

    for (const [apiName, action] of actions)
      await expect(action(), apiName).rejects.toThrow("Timeout 1ms exceeded");
  });

  // Pinned crInput.ts hands each raw input, and a click without a delay, to
  // the browser at once, so the deadline cannot split it; the action times
  // out once the input has landed. The slow listener outlasts the deadline.
  it("delivers pointer input under way whole before timing out", async () => {
    emulateTouch();
    const actions: [
      string,
      (page: Page) => Promise<unknown>,
      string,
      string,
    ][] = [
      [
        "locator.click",
        (page) => page.locator("button").click({ timeout: 500 }),
        "pointerdown",
        "click",
      ],
      [
        "locator.hover",
        (page) => page.locator("button").hover({ timeout: 500 }),
        "pointerover",
        "mousemove",
      ],
      [
        "locator.tap",
        (page) => page.locator("button").tap({ timeout: 500 }),
        "pointerdown",
        "click",
      ],
    ];

    for (const [apiName, action, slowEvent, lastEvent] of actions) {
      document.body.innerHTML = "<button>Go</button>";
      const target = document.querySelector("button")!;
      const events: string[] = [];
      // The browser's own boundary events for its real cursor are trusted;
      // only the action's input counts.
      for (const type of [slowEvent, lastEvent])
        target.addEventListener(type, (event) => {
          if (!event.isTrusted) events.push(type);
        });
      target.addEventListener(slowEvent, (event) => {
        const end = performance.now() + 700;
        while (!event.isTrusted && performance.now() < end);
      });
      const error = (await action(createPage()).catch(
        (error) => error
      )) as Error;

      expect(events, apiName).toContain(lastEvent);
      expect(error.message, apiName).toMatch(
        new RegExp(`^${apiName}: Timeout 500ms exceeded\\.\\nCall log:\\n`)
      );
      expect(error.message, apiName).toMatch(/\n {4}- performing \w+ action$/);
    }
  });

  it("preserves zero as an unbounded explicit locator action timeout", async () => {
    document.body.innerHTML = "";
    const page = createPage();
    page.setDefaultTimeout(1);
    let clicks = 0;
    window.setTimeout(() => {
      document.body.innerHTML = '<button id="late">Late</button>';
      document
        .querySelector("#late")
        ?.addEventListener("click", () => clicks++);
    }, 25);

    await page.locator("#late").click({ timeout: 0 });
    expect(clicks).toBe(1);
  });

  it("applies stored default timeouts to queries, waitForFunction and waitForEvent", async () => {
    const page = createPage();
    page.setDefaultTimeout(20);

    await expect(page.innerText("#missing")).rejects.toThrow(
      "Timeout 20ms exceeded"
    );
    const waitForStateError = await page
      .locator("#missing")
      .waitFor()
      .catch((error) => error);
    expect(waitForStateError.name).toBe("TimeoutError");
    expect(waitForStateError[ADAPTER_TIMEOUT_ERROR]).toBe(true);
    expect(waitForStateError.message).toContain("Timed out waiting");

    const actionError = await page.check("#missing").catch((error) => error);
    expect(actionError.name).toBe("TimeoutError");
    expect(actionError[ADAPTER_TIMEOUT_ERROR]).toBe(true);
    expect(actionError.message).toContain("Timeout 20ms exceeded");

    const locatorActionError = await page
      .locator("#missing-locator-action")
      .click()
      .catch((error) => error);
    expect(locatorActionError.name).toBe("TimeoutError");
    expect(locatorActionError[ADAPTER_TIMEOUT_ERROR]).toBe(true);
    expect(locatorActionError.message).toContain("Timeout 20ms exceeded");

    pendingFont(1_000);
    const screenshotError = await page.screenshot().catch((error) => error);
    expect(screenshotError.name).toBe("TimeoutError");
    expect(screenshotError[ADAPTER_TIMEOUT_ERROR]).toBe(true);
    expect(screenshotError.message).toBe(
      "page.screenshot: Timeout 20ms exceeded.\nCall log:\n  - taking page screenshot\n  - waiting for fonts to load..."
    );

    const waitForFunctionError = await page
      .waitForFunction(() => false)
      .catch((error) => error);
    expect(waitForFunctionError.name).toBe("TimeoutError");
    expect(waitForFunctionError[ADAPTER_TIMEOUT_ERROR]).toBe(true);
    expect(waitForFunctionError.message).toBe(
      "page.waitForFunction: Timeout 20ms exceeded."
    );

    const waitForEventError = await page
      .waitForEvent("load")
      .catch((error) => error);
    expect(waitForEventError.name).toBe("TimeoutError");
    expect(waitForEventError[ADAPTER_TIMEOUT_ERROR]).toBe(true);
    expect(waitForEventError.message).toBe(
      'page.waitForEvent: Timeout 20ms exceeded while waiting for event "load"'
    );

    const waitForRequestError = await page
      .waitForRequest("**/never")
      .catch((error) => error);
    expect(waitForRequestError.name).toBe("TimeoutError");
    expect(waitForRequestError[ADAPTER_TIMEOUT_ERROR]).toBe(true);
    expect(waitForRequestError.message).toBe(
      'page.waitForRequest: Timeout 20ms exceeded while waiting for request "**/never"'
    );

    const waitForResponseError = await page
      .waitForResponse("**/never")
      .catch((error) => error);
    expect(waitForResponseError.name).toBe("TimeoutError");
    expect(waitForResponseError[ADAPTER_TIMEOUT_ERROR]).toBe(true);
    expect(waitForResponseError.message).toBe(
      'page.waitForResponse: Timeout 20ms exceeded while waiting for response "**/never"'
    );
  });

  it("applies the navigation timeout to networkidle waits", async () => {
    // Network idle takes at least 500 ms, so 20 ms always runs out first.
    const page = createPage({ navigationTimeout: 20 });
    const waits: [string, () => Promise<unknown>][] = [
      ["page.waitForLoadState", () => page.waitForLoadState("networkidle")],
      [
        "page.waitForURL",
        () => page.waitForURL(location.href, { waitUntil: "networkidle" }),
      ],
      [
        "page.goto",
        () => page.goto("#networkidle-timeout", { waitUntil: "networkidle" }),
      ],
    ];

    for (const [apiName, wait] of waits)
      await expect(wait(), apiName).rejects.toThrow(
        `${apiName}: Timeout 20ms exceeded.`
      );
  });

  // Pinned client/timeoutSettings.ts stores a default unchecked; the server
  // validates the call metadata's `timeout: tFloat`, while a client-side
  // `Waiter` hands the value to Node's timer, which coerces it.
  it("fails each checked call while a default is not a number", async () => {
    const page = createPage();
    page.setDefaultTimeout("20" as unknown as number);
    await expect(page.innerText("#missing")).rejects.toThrow(
      "timeout: expected float, got string"
    );
    await expect(page.locator("#missing").click()).rejects.toThrow(
      "timeout: expected float, got string"
    );
    await expect(page.waitForEvent("load")).rejects.toThrow(
      'page.waitForEvent: Timeout 20ms exceeded while waiting for event "load"'
    );

    page.setDefaultTimeout(null as unknown as number);
    await expect(page.innerText("#missing")).rejects.toThrow(
      "timeout: expected float, got object"
    );

    page.setDefaultNavigationTimeout("20" as unknown as number);
    await expect(page.goBack()).rejects.toThrow(
      "timeout: expected float, got string"
    );
  });

  it("expires at once for a negative or infinite default", async () => {
    const page = createPage();
    for (const timeout of [-1, Infinity]) {
      page.setDefaultTimeout(timeout);
      await expect(page.innerText("#missing")).rejects.toThrow(
        `Timeout ${timeout}ms exceeded`
      );
    }
  });

  it("applies the navigation timeout to history traversal", async () => {
    // The traversal commits, then waits for a `load` that never comes.
    const page = createPage({ navigationTimeout: 20 });
    const traversals: [
      string,
      "back" | "forward",
      () => ReturnType<typeof page.goBack>,
    ][] = [
      ["page.goBack", "back", () => page.goBack()],
      ["page.goForward", "forward", () => page.goForward()],
    ];

    for (const [apiName, side, traverse] of traversals) {
      const restore = await prepareTraversal(side);
      try {
        const error = await traverse().catch((error) => error);
        expect(error.name, apiName).toBe("TimeoutError");
        expect(error[ADAPTER_TIMEOUT_ERROR], apiName).toBe(true);
        expect(error.message, apiName).toBe(
          `${apiName}: Timeout 20ms exceeded.`
        );
      } finally {
        restore();
      }
    }
  });
});

describe("timeout option values", () => {
  // Every configured default is shorter than the delay, so only a wait
  // without a deadline sees its condition become true.
  const DEFAULT_TIMEOUT = 20;
  const DELAY = 100;
  type Options = { timeout: number; signal?: AbortSignal };
  type Member = [string, (options: Options) => Promise<unknown>, () => void];

  /** Each member with the change that ends its wait. */
  function members(): Member[] {
    const page = createPage({
      actionTimeout: DEFAULT_TIMEOUT,
      navigationTimeout: DEFAULT_TIMEOUT,
    });
    const assert = browserExpect.configure({ timeout: DEFAULT_TIMEOUT });
    const target = page.locator("#target");
    const showTarget = () => {
      document.body.innerHTML = '<button id="target">Ready</button>';
    };
    const setTitle = () => {
      document.title = "Timeout zero";
    };
    const setHash = () => {
      location.hash = "timeout-zero";
    };
    return [
      [
        "expect(locator).toBeVisible",
        (o) => assert(target).toBeVisible(o),
        showTarget,
      ],
      [
        "expect(locator).toHaveText",
        (o) => assert(target).toHaveText("Ready", o),
        showTarget,
      ],
      [
        "expect(locator).toHaveCount",
        (o) => assert(target).toHaveCount(1, o),
        showTarget,
      ],
      [
        "expect(locator).toMatchAriaSnapshot",
        (o) => assert(target).toMatchAriaSnapshot('- button "Ready"', o),
        showTarget,
      ],
      [
        "expect(page).toHaveTitle",
        (o) => assert(page).toHaveTitle("Timeout zero", o),
        setTitle,
      ],
      [
        "expect(page).toHaveURL",
        (o) => assert(page).toHaveURL(/#timeout-zero$/, o),
        setHash,
      ],
      ["locator.waitFor", (o) => target.waitFor(o), showTarget],
      [
        "page.waitForSelector",
        (o) => page.waitForSelector("#target", o),
        showTarget,
      ],
      [
        "page.waitForFunction",
        (o) =>
          page.waitForFunction(
            () => document.querySelector("#target"),
            undefined,
            o
          ),
        showTarget,
      ],
      ["page.waitForURL", (o) => page.waitForURL(/#timeout-zero$/, o), setHash],
      ["locator.click", (o) => target.click(o), showTarget],
      // A capture waits for its pending font, which loads after the delay.
      [
        "page.screenshot",
        (o) => {
          pendingFont(DELAY * 2);
          return page.screenshot(o);
        },
        () => {},
      ],
    ];
  }
  const names = members().map(([apiName]) => apiName);
  const member = (apiName: string) =>
    members().find(([name]) => name === apiName)!;

  afterEach(() => {
    document.title = "";
    history.replaceState(null, "", location.pathname + location.search);
  });

  const withTimeouts = (timeouts: number[]) =>
    names.flatMap((name) =>
      timeouts.map((timeout) => [name, timeout] as const)
    );

  // Pinned server/progress.ts arms no deadline for a falsy timeout.
  it.each(withTimeouts([0, NaN]))(
    "%s waits past the default with timeout %s",
    async (apiName, timeout) => {
      const [, run, settle] = member(apiName);
      const timer = window.setTimeout(settle, DELAY);
      try {
        await run({ timeout });
      } finally {
        window.clearTimeout(timer);
      }
    }
  );

  // Node's timer fires after 1 ms for a delay below 1 or above 2^31 - 1.
  it.each(withTimeouts([-1, Infinity]))(
    "%s expires at once with timeout %s",
    async (apiName, timeout) => {
      const [, run, settle] = member(apiName);
      const timer = window.setTimeout(settle, DELAY);
      try {
        const error = await run({ timeout }).then(
          () => undefined,
          (error: Error) => error
        );
        // An assertion reports its timeout in its own message format.
        expect(error?.message, apiName).toContain(`${timeout}ms`);
      } finally {
        window.clearTimeout(timer);
      }
    }
  );

  // Pinned client/timeoutSettings.ts uses only a number option; a matcher
  // replaces only `null` and `undefined` with the configured timeout.
  it.each(names)(
    "%s falls back to the default for a non-number timeout",
    async (apiName) => {
      const [, run] = member(apiName);
      for (const timeout of ["5", null] as unknown as number[]) {
        const error = await run({ timeout }).then(
          () => undefined,
          (error: Error & { matcherResult?: { timeout?: number } }) => error
        );
        if (!apiName.startsWith("expect("))
          expect(error?.message, apiName).toContain(
            `Timeout ${DEFAULT_TIMEOUT}ms exceeded`
          );
        else if (timeout === null)
          expect(error?.message, apiName).toContain(`${DEFAULT_TIMEOUT}ms`);
        // The pinned server rejects the call before any check, and pinned
        // `Frame._expect` reports that as a mismatch with no received value
        // and no call log, which pinned `toMatchAriaSnapshot` then reads
        // `.raw` from.
        else if (apiName === "expect(locator).toMatchAriaSnapshot")
          expect(error, apiName).toBeInstanceOf(TypeError);
        else
          expect(error?.matcherResult, apiName).toMatchObject({
            pass: false,
            log: [],
            timeout: undefined,
          });
      }
    }
  );

  it.each(names)("%s still ends on abort", async (apiName) => {
    const [, run] = member(apiName);
    const controller = new AbortController();
    window.setTimeout(() => controller.abort(new Error("stop waiting")), DELAY);
    await expect(
      run({ timeout: 0, signal: controller.signal })
    ).rejects.toThrow("stop waiting");
  });
});
