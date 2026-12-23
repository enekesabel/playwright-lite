/* eslint-disable @typescript-eslint/no-explicit-any -- the ledger walk calls members by name, and `window` properties the type does not know about */
import { describe, expect, it, vi } from "vitest";

import { locatorLedger, pageLedger } from "../../compatibility/api";
import { createPage } from "../../src/index";
import { framePage } from "./history";
import { assetUrl } from "./network";

const closedMessage = "Target page, context or browser has been closed";

async function rejection(promise: Promise<unknown>) {
  return (await promise.then(
    () => undefined,
    (error) => error
  )) as Error | undefined;
}

/**
 * Calls every implemented member of `ledger` on `target` without arguments
 * and returns the async ones by the rejection each settled with. `close`
 * itself is skipped: closing again resolves.
 */
async function callEvery(
  target: object,
  ledger: Record<string, { status: string }>
): Promise<[string, Error | undefined][]> {
  const settled: [string, Error | undefined][] = [];
  for (const [name, entry] of Object.entries(ledger)) {
    const member = (target as any)[name];
    if (
      name === "close" ||
      entry.status !== "implemented" ||
      typeof member !== "function"
    )
      continue;
    let result: unknown;
    try {
      result = member.call(target);
    } catch {
      // A sync member rejecting its missing arguments is still available.
      continue;
    }
    if (typeof (result as { then?: unknown })?.then === "function")
      settled.push([name, await rejection(result as Promise<unknown>)]);
  }
  return settled;
}

describe("Page.close", () => {
  it("resolves after firing close with the page, and resolves again when called twice", async () => {
    const page = createPage();
    const closed: unknown[] = [];
    page.on("close", (closedPage) => closed.push(closedPage));
    const waited = page.waitForEvent("close");

    await Promise.all([page.close(), page.close()]);
    await page.close();

    expect(closed).toEqual([page]);
    await expect(waited).resolves.toBe(page);
  });

  it("rejects every later async call with the closed error, while sync members keep answering", async () => {
    document.body.innerHTML = "<input id=input>";
    const page = createPage();
    const locator = page.locator("#input");
    const handle = (await page.$("#input"))!;
    const jsHandle = await page.evaluateHandle(() => ({ a: 1 }));
    await page.close();

    const pageCalls = await callEvery(
      page,
      pageLedger as Record<string, { status: string }>
    );
    const locatorCalls = await callEvery(
      locator,
      locatorLedger as Record<string, { status: string }>
    );
    expect(pageCalls.length).toBeGreaterThan(50);
    expect(locatorCalls.length).toBeGreaterThan(40);
    for (const [name, error] of pageCalls)
      expect(error?.message, name).toBe(`page.${name}: ${closedMessage}`);
    for (const [name, error] of locatorCalls)
      expect(error?.message, name).toBe(`locator.${name}: ${closedMessage}`);

    const owned: [string, () => Promise<unknown>][] = [
      ["keyboard.press", () => page.keyboard.press("a")],
      ["mouse.click", () => page.mouse.click(1, 1)],
      ["mouse.wheel", () => page.mouse.wheel(0, 10)],
      ["touchscreen.tap", () => page.touchscreen.tap(1, 1)],
      ["webStorage.getItem", () => page.localStorage.getItem("a")],
      ["webStorage.setItem", () => page.sessionStorage.setItem("a", "b")],
      ["webMCP.tools", () => page.webmcp.tools()],
      ["webMCP.callTool", () => page.webmcp.callTool("a")],
      ["elementHandle.click", () => handle.click()],
      ["elementHandle.evaluate", () => handle.evaluate((e) => e.id)],
      ["jsHandle.jsonValue", () => jsHandle.jsonValue()],
    ];
    for (const [apiName, run] of owned) {
      const error = await rejection(run());
      expect(error?.name, apiName).toBe("Error");
      expect(error?.message, apiName).toBe(`${apiName}: ${closedMessage}`);
    }
    await expect(handle.dispose()).resolves.toBeUndefined();

    expect(page.url()).toBe(location.href);
    expect(page.locator("#input").toString()).toBe("locator('#input')");
  });

  it("rejects pending calls no signal can stop", async () => {
    document.body.innerHTML = "<input id=input>";
    // A WebMCP tool whose execution never settles, in the shape the pinned
    // WebMCPScript reads from Chromium's `document.modelContext`.
    let toolRunning = false;
    (document as any).modelContext = {
      getTools: async () => [
        { name: "wait", description: "", inputSchema: "{}", source: window },
      ],
      executeTool: () => {
        toolRunning = true;
        return new Promise(() => {});
      },
    };
    try {
      const page = createPage();
      const pending: [string, Promise<unknown>][] = [
        ["page.evaluate", page.evaluate(() => new Promise(() => {}))],
        [
          "locator.evaluate",
          page.locator("#input").evaluate(() => new Promise(() => {})),
        ],
        ["page.waitForTimeout", page.waitForTimeout(60_000)],
        ["keyboard.type", page.keyboard.type("abc", { delay: 60_000 })],
        ["mouse.click", page.mouse.click(1, 1, { delay: 60_000 })],
        ["webMCP.callTool", page.webmcp.callTool("wait", {}, { timeout: 0 })],
      ];
      await vi.waitFor(() => expect(toolRunning).toBe(true));
      await page.close();

      for (const [apiName, promise] of pending)
        expect((await rejection(promise))?.message, apiName).toBe(
          `${apiName}: ${closedMessage}`
        );
    } finally {
      delete (document as any).modelContext;
    }
  });

  // The page cancels the navigation, so the document outlives the page.
  it.each(["load", "networkidle"] as const)(
    "rejects a pending goto() that waits for %s and puts fetch back",
    async (waitUntil) => {
      const { page, frameWindow } = await framePage(assetUrl());
      const { fetch } = frameWindow();
      frameWindow().navigation.addEventListener("navigate", (event) =>
        event.preventDefault()
      );
      const pending = page.goto("/app/route2", { waitUntil, timeout: 1_000 });

      await page.close({ reason: "Test is done" });

      expect((await rejection(pending))?.message).toBe(
        "page.goto: Test is done"
      );
      expect(frameWindow().fetch).toBe(fetch);
    }
  );

  it("rejects a goto() that navigated and still waits for network idle", async () => {
    const { page, frameWindow } = await framePage(assetUrl());
    const pending = page.goto("#idle", { waitUntil: "networkidle" });
    await vi.waitFor(() => expect(frameWindow().location.hash).toBe("#idle"));

    await page.close();

    expect((await rejection(pending))?.message).toBe(
      `page.goto: ${closedMessage}`
    );
  });

  it("stops a pending mouse call at its next raw input", async () => {
    const page = createPage();
    let afterClose = 0;
    let closed = false;
    const count = () => {
      if (closed) afterClose++;
    };
    // Each move step's raw input starts with its pointermove.
    for (const type of ["pointermove", "mousedown", "click"])
      document.addEventListener(type, count);
    let moves = 0;
    let closing: Promise<void> | undefined;
    const closeMidway = () => {
      if (++moves !== 10) return;
      closing = page.close();
      closed = true;
    };
    document.addEventListener("pointermove", closeMidway);
    try {
      const clicking = page.mouse.dblclick(20, 20, { delay: 100 });
      const moving = page.mouse.move(200, 200, { steps: 200 });
      await rejection(moving);
      await closing;

      expect((await rejection(moving))?.message).toBe(
        `mouse.move: ${closedMessage}`
      );
      expect((await rejection(clicking))?.message).toBe(
        `mouse.dblclick: ${closedMessage}`
      );
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(afterClose).toBe(0);
    } finally {
      document.removeEventListener("pointermove", closeMidway);
      for (const type of ["pointermove", "mousedown", "click"])
        document.removeEventListener(type, count);
    }
  });

  it("stops a stepped click without a delay before its press once the page closes", async () => {
    document.body.innerHTML = "<button>go</button>";
    const page = createPage();
    let presses = 0;
    const press = () => presses++;
    const close = () => void page.close();
    document.addEventListener("mousedown", press);
    document.addEventListener("pointermove", close, { once: true });
    try {
      expect(
        (await rejection(page.click("button", { steps: 3 } as never)))?.message
      ).toContain(closedMessage);
      expect(presses).toBe(0);
    } finally {
      document.removeEventListener("mousedown", press);
      document.removeEventListener("pointermove", close);
    }
  });

  it("reports the reason to interrupted calls and the default message to later calls", async () => {
    const page = createPage();
    const interrupted = page.waitForFunction(() => false);
    const waited = page.waitForEvent("load");

    await page.close({ reason: "Test is done" });

    expect((await rejection(interrupted))?.message).toBe(
      "page.waitForFunction: Test is done"
    );
    expect((await rejection(waited))?.message).toBe(
      "page.waitForEvent: Test is done"
    );
    expect((await rejection(page.title()))?.message).toBe(
      `page.title: ${closedMessage}`
    );
  });

  it("releases the host wrappers it installed, keeping those another open page still uses", async () => {
    const wrapped = () => ({
      fetch: window.fetch,
      send: XMLHttpRequest.prototype.send,
      alert: window.alert,
      log: console.log,
      click: HTMLElement.prototype.click,
      showPicker: HTMLInputElement.prototype.showPicker,
    });
    const original = wrapped();
    const first = createPage();
    const second = createPage();
    for (const page of [first, second]) {
      page.on("request", () => {});
      page.on("dialog", () => {});
      page.on("filechooser", () => {});
      page.on("console", () => {});
    }
    const installed = wrapped();

    await first.close();

    expect(wrapped()).toEqual(installed);
    const message = second.waitForEvent("console");
    console.log("still observed");
    expect((await message).text()).toBe("still observed");

    await second.close();

    expect(wrapped()).toEqual(original);
  });

  it("removes the functions and bindings it exposed", async () => {
    const other = createPage();
    const page = createPage();
    await other.exposeFunction("otherFunction", () => 1);
    await page.exposeFunction("closedFunction", () => 2);
    await page.exposeBinding("closedBinding", () => 3);

    await page.close();

    expect("closedFunction" in window).toBe(false);
    expect("closedBinding" in window).toBe(false);
    await expect(
      other.evaluate(() => (window as any).otherFunction())
    ).resolves.toBe(1);

    await other.close();

    expect("otherFunction" in window).toBe(false);
    expect(Symbol.for("playwright-lite:bindingsController") in window).toBe(
      false
    );
  });

  it("leaves the document open for another page", async () => {
    document.body.innerHTML = "<p>kept</p>";
    const page = createPage();

    await page.close();

    expect(document.body.innerHTML).toBe("<p>kept</p>");
    await expect(createPage().locator("p").textContent()).resolves.toBe("kept");
  });

  it("removes its highlights and keeps another page's", async () => {
    // Read the boxes through the overlay's closed shadow root without
    // changing its mode.
    const roots: ShadowRoot[] = [];
    const attachShadow = Element.prototype.attachShadow;
    const spy = vi
      .spyOn(Element.prototype, "attachShadow")
      .mockImplementation(function (this: Element, options: ShadowRootInit) {
        const root = attachShadow.call(this, options);
        if (this.localName === "x-pw-glass") roots.push(root);
        return root;
      });
    const colors = () =>
      roots.flatMap((root) =>
        Array.from(root.querySelectorAll<HTMLElement>("x-pw-highlight"))
          .filter((element) => element.isConnected)
          .map((element) => getComputedStyle(element).backgroundColor)
      );
    document.body.innerHTML =
      '<button id="a">A</button><button id="b">B</button>';
    const closing = createPage();
    const other = createPage();
    try {
      await closing.locator("#a").highlight({ style: "background-color: red" });
      await closing.locator("#b").highlight({ style: "background-color: red" });
      await other.locator("#b").highlight({ style: "background-color: lime" });
      await expect.poll(() => colors().length).toBe(3);

      await closing.close();

      await expect.poll(colors).toEqual(["rgb(0, 255, 0)"]);
      expect(document.querySelector("x-pw-glass")).not.toBeNull();
      await other.close();
      await expect.poll(colors).toEqual([]);
      // The last page's close takes the overlay down, not just its boxes.
      expect(document.querySelector("x-pw-glass")).toBeNull();
    } finally {
      spy.mockRestore();
      await closing.close();
      await other.close();
      document.body.innerHTML = "";
    }
  });

  it("stays open when runBeforeUnload is requested, and closes with it false", async () => {
    const page = createPage();

    await expect(page.close({ runBeforeUnload: true })).rejects.toThrow(
      "close(): unsupported Playwright option(s): runBeforeUnload."
    );

    expect(page.isClosed()).toBe(false);
    await expect(page.title()).resolves.toBe(document.title);

    await page.close({ runBeforeUnload: false });

    expect(page.isClosed()).toBe(true);
  });

  it("leaves no unhandled rejection when a page function closes its page and then rejects", async () => {
    const page = createPage();
    const unhandled: unknown[] = [];
    const record = (event: PromiseRejectionEvent) => {
      unhandled.push(event.reason);
      event.preventDefault();
    };
    window.addEventListener("unhandledrejection", record);
    (window as any).closingPage = page;
    try {
      const error = await rejection(
        page.evaluate(() => {
          void (window as any).closingPage.close();
          return Promise.reject(new Error("after close"));
        })
      );
      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(error?.message).toBe(`page.evaluate: ${closedMessage}`);
      expect(unhandled).toEqual([]);
    } finally {
      window.removeEventListener("unhandledrejection", record);
      delete (window as any).closingPage;
    }
  });

  it("closes through Symbol.asyncDispose", async () => {
    let disposed: ReturnType<typeof createPage>;
    {
      await using page = createPage();
      disposed = page;
      expect(page.isClosed()).toBe(false);
    }

    expect(disposed.isClosed()).toBe(true);
  });
});
