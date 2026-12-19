import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Page } from "@playwright/test";

import { ADAPTER_TIMEOUT_ERROR } from "../../../src/errors";
import { createPage, expect as browserExpect } from "../../../src/index";
import { pendingFont } from "../fonts";
import { prepareTraversal, stubLoading } from "../history";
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

  // Pinned server/progress.ts arms Node's timer a hair under the timeout,
  // and Node runs any delay below 2 after its 1 ms floor.
  it("expires a server call at once up to a timeout of 2", async () => {
    document.body.innerHTML = "<p>Ready</p>";
    const text = createPage().locator("p");
    for (const timeout of [0.5, 1, 2])
      await expect(text.innerText({ timeout }), `${timeout}`).rejects.toThrow(
        `Timeout ${timeout}ms exceeded.`
      );
    await expect(text.innerText({ timeout: 3 })).resolves.toBe("Ready");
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

describe("timeout messages", () => {
  type Options = { timeout: number };
  type Prepare = () => (() => void) | Promise<() => void> | void;

  /** Every Page and Locator call that takes a `timeout`, set up never to finish. */
  function members(
    page: Page
  ): [string, (options: Options) => Promise<unknown>, Prepare?][] {
    const locator = () => page.locator("#never");
    return [
      ["page.ariaSnapshot", (o) => page.ariaSnapshot(o), stubLoading],
      ["page.ariaSnapshotJSON", (o) => page.ariaSnapshotJSON(o), stubLoading],
      ["page.check", (o) => page.check("#never", o)],
      ["page.click", (o) => page.click("#never", o)],
      ["page.dblclick", (o) => page.dblclick("#never", o)],
      ["page.dispatchEvent", (o) => page.dispatchEvent("#never", "x", {}, o)],
      ["page.dragAndDrop", (o) => page.dragAndDrop("#never", "#never", o)],
      ["page.fill", (o) => page.fill("#never", "x", o)],
      ["page.focus", (o) => page.focus("#never", o)],
      ["page.getAttribute", (o) => page.getAttribute("#never", "name", o)],
      ["page.goBack", (o) => page.goBack(o), () => prepareTraversal("back")],
      [
        "page.goForward",
        (o) => page.goForward(o),
        () => prepareTraversal("forward"),
      ],
      [
        "page.goto",
        (o) => page.goto("#goto", { ...o, waitUntil: "networkidle" }),
      ],
      ["page.hover", (o) => page.hover("#never", o)],
      ["page.innerHTML", (o) => page.innerHTML("#never", o)],
      ["page.innerText", (o) => page.innerText("#never", o)],
      ["page.inputValue", (o) => page.inputValue("#never", o)],
      ["page.isChecked", (o) => page.isChecked("#never", o)],
      ["page.isDisabled", (o) => page.isDisabled("#never", o)],
      ["page.isEditable", (o) => page.isEditable("#never", o)],
      ["page.isEnabled", (o) => page.isEnabled("#never", o)],
      ["page.press", (o) => page.press("#never", "a", o)],
      // A capture waits for fonts first, so a pending one holds it.
      ["page.screenshot", (o) => page.screenshot(o), () => pendingFont(1_000)],
      ["page.selectOption", (o) => page.selectOption("#never", "x", o)],
      ["page.setChecked", (o) => page.setChecked("#never", true, o)],
      ["page.setInputFiles", (o) => page.setInputFiles("#never", [], o)],
      ["page.tap", (o) => page.tap("#never", o), emulateTouch],
      ["page.textContent", (o) => page.textContent("#never", o)],
      ["page.type", (o) => page.type("#never", "x", o)],
      ["page.uncheck", (o) => page.uncheck("#never", o)],
      ["page.waitForEvent", (o) => page.waitForEvent("load", o)],
      [
        "page.waitForFunction",
        (o) => page.waitForFunction("false", undefined, o),
      ],
      [
        "page.waitForLoadState",
        (o) => page.waitForLoadState(undefined, o),
        stubLoading,
      ],
      ["page.waitForLoadState", (o) => page.waitForLoadState("networkidle", o)],
      ["page.waitForNavigation", (o) => page.waitForNavigation(o)],
      ["page.waitForRequest", (o) => page.waitForRequest("**/never", o)],
      ["page.waitForResponse", (o) => page.waitForResponse("**/never", o)],
      ["page.waitForSelector", (o) => page.waitForSelector("#never", o)],
      ["page.waitForURL", (o) => page.waitForURL("**/*#never", o)],
      ["locator.ariaSnapshot", (o) => locator().ariaSnapshot(o)],
      ["locator.ariaSnapshotJSON", (o) => locator().ariaSnapshotJSON(o)],
      ["locator.blur", (o) => locator().blur(o)],
      ["locator.boundingBox", (o) => locator().boundingBox(o)],
      ["locator.check", (o) => locator().check(o)],
      ["locator.clear", (o) => locator().clear(o)],
      ["locator.click", (o) => locator().click(o)],
      ["locator.dblclick", (o) => locator().dblclick(o)],
      ["locator.dispatchEvent", (o) => locator().dispatchEvent("x", {}, o)],
      ["locator.dragTo", (o) => locator().dragTo(locator(), o)],
      ["locator.elementHandle", (o) => locator().elementHandle(o)],
      [
        "locator.evaluate",
        (o) => locator().evaluate((element) => element.id, undefined, o),
      ],
      [
        "locator.evaluateHandle",
        (o) => locator().evaluateHandle((element) => element, undefined, o),
      ],
      ["locator.fill", (o) => locator().fill("x", o)],
      ["locator.focus", (o) => locator().focus(o)],
      ["locator.getAttribute", (o) => locator().getAttribute("name", o)],
      ["locator.hover", (o) => locator().hover(o)],
      ["locator.innerHTML", (o) => locator().innerHTML(o)],
      ["locator.innerText", (o) => locator().innerText(o)],
      ["locator.inputValue", (o) => locator().inputValue(o)],
      ["locator.isChecked", (o) => locator().isChecked(o)],
      ["locator.isDisabled", (o) => locator().isDisabled(o)],
      ["locator.isEditable", (o) => locator().isEditable(o)],
      ["locator.isEnabled", (o) => locator().isEnabled(o)],
      ["locator.press", (o) => locator().press("a", o)],
      ["locator.pressSequentially", (o) => locator().pressSequentially("x", o)],
      ["locator.screenshot", (o) => locator().screenshot(o)],
      [
        "locator.scrollIntoViewIfNeeded",
        (o) => locator().scrollIntoViewIfNeeded(o),
      ],
      ["locator.selectOption", (o) => locator().selectOption("x", o)],
      ["locator.selectText", (o) => locator().selectText(o)],
      ["locator.setChecked", (o) => locator().setChecked(true, o)],
      ["locator.setInputFiles", (o) => locator().setInputFiles([], o)],
      ["locator.tap", (o) => locator().tap(o), emulateTouch],
      ["locator.textContent", (o) => locator().textContent(o)],
      ["locator.type", (o) => locator().type("x", o)],
      ["locator.uncheck", (o) => locator().uncheck(o)],
      ["locator.waitFor", (o) => locator().waitFor(o)],
    ];
  }

  // Pinned `_wrapApiCall` prefixes every error with the API name of the
  // outermost call. -1 expires at once, as any out-of-range timeout does.
  it("starts every timeout with the API name of the call, once", async () => {
    const page = createPage();
    for (const [apiName, run, prepare] of members(page)) {
      for (const timeout of [20, -1]) {
        const restore = await prepare?.();
        try {
          const error = (await run({ timeout }).catch((error) => error)) as
            Error | undefined;
          const context = `${apiName} ${timeout}`;
          expect(error?.name, context).toBe("TimeoutError");
          expect(error?.message, context).toMatch(
            new RegExp(`^${apiName}: Timeout ${timeout}ms exceeded`)
          );
          expect(
            error?.message.match(/\b(page|locator|elementHandle)\.\w+: /g),
            context
          ).toHaveLength(1);
        } finally {
          restore?.();
        }
      }
    }
  });

  // An AI-mode snapshot does not wait, so only a timeout that expires at
  // once reaches it.
  it("names an AI-mode snapshot's timeout", async () => {
    await expect(
      createPage().locator("#never").ariaSnapshot({ mode: "ai", timeout: -1 })
    ).rejects.toThrow(/^locator\.ariaSnapshot: Timeout -1ms exceeded\.$/);
  });
});

describe("default timeout values", () => {
  type Run = (page: Page) => Promise<unknown>;

  // Each call would succeed at once on this document without its timeout.
  const READY = '<button id="target">Ready</button>';

  /**
   * Members whose pinned client sends the timeout to the server, which checks
   * it as the call metadata's `timeout: tFloat` and runs the call under it.
   */
  const serverChecked: [string, Run][] = [
    ["page.innerText", (page) => page.innerText("#target")],
    ["locator.click", (page) => page.locator("#target").click()],
    ["page.waitForSelector", (page) => page.waitForSelector("#target")],
    ["page.waitForFunction", (page) => page.waitForFunction(() => true)],
    ["page.ariaSnapshot", (page) => page.ariaSnapshot()],
    ["locator.ariaSnapshot", (page) => page.locator("#target").ariaSnapshot()],
    [
      "locator.ariaSnapshotJSON",
      (page) => page.locator("#target").ariaSnapshotJSON({ mode: "ai" }),
    ],
    ["page.screenshot", (page) => page.screenshot()],
    ["page.goBack", (page) => page.goBack()],
    [
      "webMCP.tools",
      (page) => {
        (document as { modelContext?: unknown }).modelContext = {
          getTools: async () => [],
        };
        return page.webmcp.tools();
      },
    ],
  ];

  /**
   * Members whose pinned client waits itself: its `Waiter` hands the
   * timeout to Node's timer, which coerces it, and never sends it.
   */
  const clientWaiters: [string, Run, string][] = [
    [
      "page.waitForEvent",
      (page) => page.waitForEvent("load"),
      'page.waitForEvent: Timeout 20ms exceeded while waiting for event "load"',
    ],
    [
      "page.waitForLoadState",
      // Network idle takes at least 500 ms.
      (page) => page.waitForLoadState("networkidle"),
      "page.waitForLoadState: Timeout 20ms exceeded.",
    ],
    [
      "page.waitForURL",
      (page) => page.waitForURL(/#never$/),
      "page.waitForURL: Timeout 20ms exceeded.",
    ],
  ];

  /** A page whose default and navigation default are both `timeout`. */
  const pageWithDefault = (timeout: unknown) => {
    const page = createPage();
    page.setDefaultTimeout(timeout as number);
    page.setDefaultNavigationTimeout(timeout as number);
    return page;
  };

  const rejection = (promise: Promise<unknown>) =>
    promise.then(
      () => undefined,
      (error: Error) => error
    );

  beforeEach(() => {
    document.body.innerHTML = READY;
  });

  afterEach(() => {
    delete (document as { modelContext?: unknown }).modelContext;
  });

  // Pinned client/timeoutSettings.ts stores a default unchecked, and pinned
  // `_wrapApiCall` names the member whose call the server refused.
  it.each(serverChecked)(
    "%s rejects a default that is not a number",
    async (apiName, run) => {
      for (const [timeout, type] of [
        ["20", "string"],
        [null, "object"],
      ]) {
        const error = await rejection(run(pageWithDefault(timeout)));
        expect(error?.message, `${apiName} ${type}`).toBe(
          `${apiName}: timeout: expected float, got ${type}`
        );
      }
    }
  );

  it.each(clientWaiters)(
    "%s waits for a default that is not a number as Node's timer reads it",
    async (_apiName, run, message) => {
      const error = await rejection(run(pageWithDefault("20")));
      expect(error?.message).toBe(message);
    }
  );

  // Node fires the pinned server's timer after 1 ms for a timeout outside
  // [1, 2^31 - 1], before the browser answers the call's first attempt.
  it.each(serverChecked)(
    "%s expires before its first attempt with an out-of-range default",
    async (apiName, run) => {
      for (const timeout of [-1, Infinity, 2 ** 31]) {
        const error = await rejection(run(pageWithDefault(timeout)));
        expect(error?.message, `${apiName} ${timeout}`).toContain(
          `Timeout ${timeout}ms exceeded.`
        );
      }
    }
  );

  // The pinned client resolves these before it arms its 1 ms timer.
  it.each([
    ["page.waitForLoadState", (page: Page) => page.waitForLoadState()],
    ["page.waitForURL", (page: Page) => page.waitForURL(location.href)],
  ])(
    "%s still settles a condition that holds with an out-of-range default",
    async (_apiName, run) => {
      for (const timeout of [-1, Infinity])
        await expect(run(pageWithDefault(timeout))).resolves.toBeUndefined();
    }
  );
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
      [
        "expect(page).toHaveURL(predicate)",
        (o) => assert(page).toHaveURL((url) => url.hash === "#timeout-zero", o),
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

  /**
   * Checks a call ended by its expired timeout. An assertion reports it in
   * its own message format, after its first check.
   */
  const expectExpired = (
    apiName: string,
    error: Error | undefined,
    timeout: number
  ) => expect(error?.message, apiName).toContain(`${timeout}ms`);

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
        expectExpired(apiName, error, timeout);
      } finally {
        window.clearTimeout(timer);
      }
    }
  );

  /**
   * The members that check before their timer can fire: an assertion,
   * whose pinned first check always finishes (server/frames.ts `expect`),
   * and a member whose pinned client waits itself, checking first.
   */
  const checksFirst = names.filter(
    (name) => name.startsWith("expect(") || name === "page.waitForURL"
  );

  // The pinned server's 1 ms timer fires before the browser answers even a
  // check whose condition already holds, unless that check comes first.
  it.each(withTimeouts([-1, Infinity]))(
    "%s settles before any check whose condition holds with timeout %s",
    async (apiName, timeout) => {
      const [, run, settle] = member(apiName);
      settle();
      const error = await run({ timeout }).then(
        () => undefined,
        (error: Error) => error
      );
      if (checksFirst.includes(apiName)) expect(error, apiName).toBeUndefined();
      else expectExpired(apiName, error, timeout);
    }
  );

  // Pinned `Frame.expect` reports the value its one-shot check received.
  it.each([
    [
      "expect(locator).toHaveText",
      (page: Page, o: Options) =>
        browserExpect(page.locator("#target")).toHaveText("Ready", o),
    ],
    [
      "expect(page).toHaveTitle",
      (page: Page, o: Options) => browserExpect(page).toHaveTitle("Ready", o),
    ],
  ] as const)(
    "%s reports its first check's received value with an expired timeout",
    async (apiName, run) => {
      document.body.innerHTML = '<button id="target">Waiting</button>';
      document.title = "Waiting";
      const error = await run(createPage(), { timeout: Infinity }).then(
        () => undefined,
        (error: Error & { matcherResult?: Record<string, unknown> }) => error
      );
      expect(error?.matcherResult, apiName).toMatchObject({
        pass: false,
        actual: "Waiting",
        timeout: Infinity,
      });
    }
  );

  /**
   * The assertions the pinned server checks, whose matcher sends a timeout
   * other than `null` or `undefined` as it is. A URL predicate waits
   * through the client's `waitForURL` instead.
   */
  const serverAssertions = names.filter(
    (name) =>
      name.startsWith("expect(") && name !== "expect(page).toHaveURL(predicate)"
  );

  // Pinned client/timeoutSettings.ts uses only a number option, and a
  // matcher replaces `null` with the configured timeout. A URL predicate's
  // message reports a non-number as given, so expect.test.ts covers it.
  it.each(names)(
    "%s falls back to the default for a non-number timeout",
    async (apiName) => {
      const [, run] = member(apiName);
      const timeouts = apiName.startsWith("expect(") ? [null] : ["5", null];
      for (const timeout of timeouts as unknown as number[]) {
        const error = await run({ timeout }).then(
          () => undefined,
          (error: Error) => error
        );
        // An assertion reports its timeout in its own message format.
        expect(error?.message, `${apiName} ${timeout}`).toContain(
          apiName.startsWith("expect(")
            ? `${DEFAULT_TIMEOUT}ms`
            : `Timeout ${DEFAULT_TIMEOUT}ms exceeded`
        );
      }
    }
  );

  // The pinned server rejects the call before any check, and pinned
  // `Frame._expect` reports that as a mismatch with no received value and
  // no call log, which pinned `toMatchAriaSnapshot` then reads `.raw` from.
  it.each(serverAssertions)(
    "%s fails without a check for a non-number timeout",
    async (apiName) => {
      const [, run] = member(apiName);
      const error = await run({ timeout: "5" as unknown as number }).then(
        () => undefined,
        (error: Error & { matcherResult?: unknown }) => error
      );
      if (apiName === "expect(locator).toMatchAriaSnapshot")
        expect(error, apiName).toBeInstanceOf(TypeError);
      else
        expect(error?.matcherResult, apiName).toMatchObject({
          pass: false,
          log: [],
          timeout: undefined,
        });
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
