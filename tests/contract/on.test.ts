import { describe, expect, it, vi } from "vitest";

import { createPage, type ConsoleMessage } from "../../src/index";
import {
  listenedPages,
  listenerFailures,
  report,
  restoreURL,
  swallowWindowErrors,
} from "./pageEvents";
import { assetUrl, contractUrl, restoreFetch, sendXhr } from "./network";
import { restoreConsole } from "./console";
import { restoreDialogs } from "./dialog";
import { withLocked, withRefusingSetter } from "./lockedProperty";

swallowWindowErrors();
restoreURL();

const reject = (reason: unknown) =>
  window.dispatchEvent(
    new PromiseRejectionEvent("unhandledrejection", {
      promise: Promise.resolve(),
      reason,
    })
  );

describe("Page.on", () => {
  it("accepts an unknown event name silently", () => {
    const page = createPage();
    expect(page.on("unknown" as "load", () => {})).toBe(page);
  });

  it("delivers a thrown Error as the pageerror payload", () => {
    const page = createPage();
    const errors: Error[] = [];
    page.on("pageerror", (error) => errors.push(error));
    const thrown = new Error("boom");
    report(thrown);
    expect(errors).toEqual([thrown]);
  });

  it("wraps a non-Error rejection reason like the pinned protocol mapping", () => {
    const page = createPage();
    const errors: Error[] = [];
    page.on("pageerror", (error) => errors.push(error));
    reject({});
    reject("Custom: detail");
    report({ name: "Named", message: "ignored" });
    expect(errors.map((e) => [e.name, e.message, e.stack])).toEqual([
      ["", "Object", ""],
      ["Custom", "detail", ""],
      ["Named", "Object", ""],
    ]);
  });

  it("logs a throwing or rejecting listener and keeps delivering to the others", async () => {
    const logged = vi
      .spyOn(window.console, "error")
      .mockImplementation(() => {});
    const page = createPage();
    const payloads: Error[] = [];
    page.on("pageerror", () => {
      throw new Error("listener failed");
    });
    page.on("pageerror", () => {
      throw undefined;
    });
    page.on("pageerror", () => Promise.reject(new Error("listener rejected")));
    page.on("pageerror", (error) => payloads.push(error));

    report(new Error("first"));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(payloads.map((e) => e.message)).toEqual(["first"]);
    const prefix = 'page.on("pageerror"): listener failed';
    expect(listenerFailures(logged)).toEqual([
      [prefix, expect.objectContaining({ message: "listener failed" })],
      [prefix, undefined],
      [prefix, expect.objectContaining({ message: "listener rejected" })],
    ]);
  });

  const nextNavigation = (page: ReturnType<typeof createPage>) =>
    page.waitForEvent("framenavigated", { timeout: 500 });

  it("fires framenavigated with the main frame on pushState, replaceState, hash change and back", async () => {
    const start = location.href;
    const page = createPage();
    const frames: unknown[] = [];
    page.on("framenavigated", (frame) => frames.push(frame));

    let navigated = nextNavigation(page);
    history.pushState({}, "", "#pushed");
    await navigated;
    expect(page.url()).toBe(`${start}#pushed`);

    navigated = nextNavigation(page);
    history.replaceState({}, "", "#replaced");
    await navigated;
    expect(page.url()).toBe(`${start}#replaced`);

    navigated = nextNavigation(page);
    location.hash = "#hash";
    await navigated;
    expect(page.url()).toBe(`${start}#hash`);

    navigated = nextNavigation(page);
    history.back();
    await navigated;
    expect(page.url()).toBe(`${start}#replaced`);

    expect(frames).toHaveLength(4);
    for (const frame of frames) expect(frame).toBe(page.mainFrame());
  });

  it("does not fire framenavigated while the URL stays the same", async () => {
    const page = createPage();
    const listener = vi.fn();
    page.on("framenavigated", listener);

    history.replaceState({ changed: true }, "", location.href);
    await expect(nextNavigation(page)).rejects.toThrow(
      'Timeout 500ms exceeded while waiting for event "framenavigated"'
    );
    expect(listener).not.toHaveBeenCalled();
  });

  it("delivers framenavigated to a listener and a concurrent waitForURL alike", async () => {
    const page = createPage();
    const frames: unknown[] = [];
    page.on("framenavigated", (frame) => frames.push(frame));
    const navigated = nextNavigation(page);
    const reached = page.waitForURL((url) => url.hash === "#shared", {
      waitUntil: "commit",
      timeout: 500,
    });

    history.pushState({}, "", "#shared");
    await navigated;
    await expect(reached).resolves.toBeUndefined();
    expect(frames).toEqual([page.mainFrame()]);
  });

  // ── Network events ──────────────────────────────────────────────

  restoreFetch();
  const networkPage = listenedPages();

  it("leaves window.fetch alone until the first network listener", () => {
    const before = window.fetch;
    const page = networkPage();
    page.on("pageerror", () => {});
    expect(window.fetch).toBe(before);
    page.on("request", () => {});
    expect(window.fetch).not.toBe(before);
  });

  it("keeps the wrapped fetch indistinguishable from the original", () => {
    const before = window.fetch;
    networkPage().on("request", () => {});
    const wrapped = window.fetch;
    expect(wrapped).not.toBe(before);
    expect(wrapped.name).toBe(before.name);
    expect(wrapped.length).toBe(before.length);
    const source = Function.prototype.toString.call(wrapped);
    expect(source).toContain("[native code]");
    expect(source).not.toContain("=>");
  });

  it("forwards the receiver to the function it wrapped", async () => {
    const receivers: unknown[] = [];
    window.fetch = function (this: unknown) {
      receivers.push(this);
      return Promise.resolve(new Response("ok"));
    } as typeof fetch;
    networkPage().on("request", () => {});

    const host = { fetch: window.fetch };
    await host.fetch(contractUrl("."));
    await window.fetch.call(undefined, contractUrl("."));

    expect(receivers).toEqual([host, undefined]);
  });

  // Playwright watches from outside the page, so a stub or wrapper the page
  // put over `fetch` gets each call as the page made it.
  it.each([
    [
      "a URL and its options",
      () => [contractUrl("./a"), { method: "POST", body: "sent" }],
    ],
    [
      "a Request with a body",
      () => [new Request(contractUrl("./a"), { method: "POST", body: "sent" })],
    ],
    [
      "a Request and options with another body",
      () => [
        new Request(contractUrl("./a"), { method: "PUT", body: "unsent" }),
        { method: "POST", body: "sent" },
      ],
    ],
    [
      "a stream as the body",
      () => [
        contractUrl("./a"),
        { method: "POST", body: new Response("sent").body, duplex: "half" },
      ],
    ],
  ])("hands %s to the function it wrapped, unread", async (_, call) => {
    const calls: unknown[][] = [];
    window.fetch = ((...args: unknown[]) => {
      calls.push(args);
      return Promise.resolve(new Response("ok"));
    }) as typeof fetch;
    const page = networkPage();
    const reported: string[] = [];
    page.on("request", (request) =>
      reported.push(`${request.method()} ${request.url()}`)
    );

    const args = call() as [Request | string, RequestInit?];
    await window.fetch(...args);

    expect(calls).toHaveLength(1);
    expect(calls[0]).toHaveLength(args.length);
    args.forEach((arg, index) => expect(calls[0][index]).toBe(arg));
    const sent = args[1] ? new Response(args[1].body) : (args[0] as Request);
    await expect(sent.text()).resolves.toBe("sent");
    expect(reported).toEqual([`POST ${contractUrl("./a")}`]);
  });

  it("reports the method and headers of a Request given as the options", async () => {
    const page = networkPage();
    const waiting = page.waitForEvent("request", { timeout: 5_000 });
    const options = new Request(contractUrl("./b"), {
      method: "POST",
      headers: { "x-contract": "yes" },
      body: "sent",
    });

    void window.fetch(contractUrl("./a"), options).catch(() => {});
    const request = await waiting;

    expect(request.method()).toBe("POST");
    expect(request.headers()["x-contract"]).toBe("yes");
  });

  it("reports nothing for a stream the browser refuses to send", async () => {
    const page = networkPage();
    const reported: unknown[] = [];
    page.on("request", (request) => reported.push(request));

    await expect(
      window.fetch(contractUrl("./a"), { body: new Response("sent").body })
    ).rejects.toThrow(TypeError);
    // The other browsers do not send a stream at all.
    if ("duplex" in Request.prototype) {
      const body = new Response("sent").body!;
      body.getReader();
      const options = { method: "POST", body, duplex: "half" } as RequestInit;
      await expect(window.fetch(contractUrl("./a"), options)).rejects.toThrow(
        TypeError
      );
    }

    expect(reported).toEqual([]);
  });

  // Only Chromium lets a Request carry a stream.
  it.runIf("duplex" in Request.prototype)(
    "leaves a stream in a Request to the function it wrapped",
    async () => {
      window.fetch = (async (request: Request) => {
        await request.body!.cancel("unwanted");
        return new Response("ok");
      }) as typeof fetch;
      networkPage().on("request", () => {});
      let canceled: unknown;
      const body = new ReadableStream({
        cancel: (reason) => void (canceled = reason),
      });

      await window.fetch(
        new Request(contractUrl("./a"), {
          method: "POST",
          body,
          duplex: "half",
        } as RequestInit)
      );

      expect(canceled).toBeDefined();
    }
  );

  it("leaves headers that can be read only once to the call", async () => {
    let sent: Headers | undefined;
    window.fetch = ((_: string, init: RequestInit) => {
      sent = new Headers(init.headers);
      return Promise.resolve(new Response("ok"));
    }) as typeof fetch;
    const waiting = networkPage().waitForEvent("request", { timeout: 5_000 });

    await window.fetch(contractUrl("./a"), {
      headers: new Headers({ "x-contract": "yes" }).entries() as never,
    });

    expect((await waiting).headers()["x-contract"]).toBe("yes");
    expect(sent!.get("x-contract")).toBe("yes");
  });

  it("lets a rejected receiver throw before anything is reported", () => {
    // Chromium's own `fetch` ignores its receiver, so the stand-in supplies
    // the Web IDL check whose TypeError must still reach the caller.
    window.fetch = function (this: unknown) {
      if (this !== window) throw new TypeError("Illegal invocation");
      return Promise.resolve(new Response("ok"));
    } as typeof fetch;
    const page = networkPage();
    const seen: unknown[] = [];
    page.on("request", (request) => seen.push(request));

    expect(() => window.fetch.call({}, contractUrl("."))).toThrow(TypeError);
    expect(seen).toEqual([]);
  });

  it("reports request, response and requestfinished in the pinned order", async () => {
    const page = networkPage();
    const url = contractUrl("./ordered");
    // A request another test started can still answer during this one, so
    // only the events of this request are recorded.
    const events: string[] = [];
    const record = (name: string) => (target: { url(): string }) => {
      if (target.url() === url) events.push(name);
    };
    page.on("request", record("request"));
    page.on("response", record("response"));
    page.on("requestfinished", record("requestfinished"));
    const finished = page.waitForEvent("requestfinished", {
      predicate: (request) => request.url() === url,
      timeout: 5_000,
    });

    await window.fetch(url);
    await finished;

    expect(events).toEqual(["request", "response", "requestfinished"]);
  });

  it("reports a request a listener makes after the one it answers, on every page", () => {
    const first = networkPage();
    const second = networkPage();
    const a = contractUrl("./answered-a");
    const b = contractUrl("./answered-b");
    const seen: string[] = [];
    const record = (name: string) => (request: { url(): string }) => {
      if ([a, b].includes(request.url()))
        seen.push(`${name} ${request.url().slice(-1)}`);
    };
    first.on("request", (request) => {
      if (request.url() === a) void window.fetch(b);
    });
    first.on("request", record("first"));
    first.once("request", record("once"));
    second.on("request", record("second"));

    void window.fetch(a);

    expect(seen).toEqual([
      "first a",
      "once a",
      "second a",
      "first b",
      "second b",
    ]);
  });

  it("reports a fetch with the fields the document can fill", async () => {
    const page = networkPage();
    const waiting = page.waitForEvent("request", { timeout: 5_000 });
    void window.fetch(contractUrl("./contract-fetch#fragment"), {
      headers: { "x-contract": "yes" },
    });
    const request = await waiting;

    expect(request.url()).toBe(contractUrl("./contract-fetch"));
    expect(request.resourceType()).toBe("fetch");
    expect(request.method()).toBe("GET");
    expect(request.isNavigationRequest()).toBe(false);
    expect(request.headers()["x-contract"]).toBe("yes");
    expect(await request.headerValue("X-Contract")).toBe("yes");
    expect(request.failure()).toBe(null);
    expect(request.postData()).toBe(null);
  });

  it("reports a failed fetch as requestfailed with Playwright's failure shape", async () => {
    const page = networkPage();
    const failed = page.waitForEvent("requestfailed", { timeout: 5_000 });
    await expect(
      window.fetch("http://localhost:1/unreachable")
    ).rejects.toThrow();
    const request = await failed;

    expect(request.failure()).toEqual({
      errorText: expect.stringContaining("TypeError"),
    });
    expect(await request.response()).toBe(null);
  });

  // ── Console events ──────────────────────────────────────────────

  restoreConsole();
  const consolePage = listenedPages();

  it("leaves console.log alone until the first console listener", () => {
    const before = console.log;
    const page = consolePage();
    page.on("pageerror", () => {});
    expect(console.log).toBe(before);
    page.on("console", () => {});
    expect(console.log).not.toBe(before);
  });

  it("reports type, text and args for a console.log call", async () => {
    const page = consolePage();
    const messages: ConsoleMessage[] = [];
    page.on("console", (message) => messages.push(message));

    console.log("hello", 5, { foo: "bar" });

    expect(messages.map((m) => [m.type(), m.text()])).toEqual([
      ["log", "hello 5 {foo: bar}"],
    ]);
    expect(
      await Promise.all(messages[0].args().map((arg) => arg.jsonValue()))
    ).toEqual(["hello", 5, { foo: "bar" }]);
  });

  it("previews an accessor without calling it, and leaves the call's result alone", () => {
    // Stands in for the native method, whose own result must come back
    // unchanged; the test runner's console would itself read the getter.
    vi.spyOn(console, "log").mockImplementation(
      () => "native result" as unknown as void
    );
    const page = consolePage();
    const texts: string[] = [];
    page.on("console", (m) => texts.push(m.text()));
    const getter = vi.fn(() => {
      throw new Error("boom");
    });
    class Tagged {
      get [Symbol.toStringTag]() {
        return getter();
      }
    }
    const value = { y: 1, tagged: new Tagged() };
    Object.defineProperty(value, "x", { get: getter, enumerable: true });
    Object.defineProperty(value, "w", { set: () => {}, enumerable: true });

    const result = console.log(value);

    expect(result).toBe("native result");
    expect(getter).not.toHaveBeenCalled();
    // Verified against real Chromium: an accessor previews as `undefined`, a
    // setter-only property is left out, and an object whose
    // `Symbol.toStringTag` is an accessor is named by its constructor.
    expect(texts).toEqual(["{y: 1, tagged: Tagged, x: undefined}"]);
  });

  // Verified against real Chromium: `group`/`groupCollapsed`/`groupEnd`/
  // `clear`/`trace`/`assert` always report, falling back to `console.<name>`
  // as both the text and the one argument when called with no message.
  const fallbackTextCalls: [string, () => void, string, string][] = [
    ["group", () => console.group(), "startGroup", "console.group"],
    [
      "groupCollapsed",
      () => console.groupCollapsed(),
      "startGroupCollapsed",
      "console.groupCollapsed",
    ],
    ["groupEnd", () => console.groupEnd(), "endGroup", "console.groupEnd"],
    ["clear", () => console.clear(), "clear", "console.clear"],
    ["trace", () => console.trace(), "trace", "console.trace"],
    ["assert", () => console.assert(false), "assert", "console.assert"],
  ];

  it.each(fallbackTextCalls)(
    "reports a bare console.%s call as its own name",
    async (_method, call, type, text) => {
      const page = consolePage();
      const messages: ConsoleMessage[] = [];
      page.on("console", (m) => messages.push(m));

      call();

      expect(messages.map((m) => [m.type(), m.text()])).toEqual([[type, text]]);
      expect(
        await Promise.all(messages[0].args().map((arg) => arg.jsonValue()))
      ).toEqual([text]);
    }
  );

  // Verified against real Chromium: a bare call to any of these is never
  // reported at all, unlike the methods above.
  const suppressedCalls = [
    "log",
    "debug",
    "info",
    "error",
    "warn",
    "dir",
    "dirxml",
    "table",
  ] as const;

  it.each(suppressedCalls)("never reports a bare console.%s call", (method) => {
    const page = consolePage();
    const messages: unknown[] = [];
    page.on("console", (m) => messages.push(m));

    console[method]();

    expect(messages).toEqual([]);
  });

  it("drops the condition from a falsy console.assert's reported arguments", () => {
    const page = consolePage();
    const messages: string[] = [];
    page.on("console", (m) => messages.push(m.text()));

    console.assert(false, "yes");
    console.assert(0, "zero is falsy");
    console.assert(true, "never reported");

    expect(messages).toEqual(["yes", "zero is falsy"]);
  });

  it("reports console.timeLog as type log", () => {
    const page = consolePage();
    const messages: { type: string; text: string }[] = [];
    page.on("console", (m) =>
      messages.push({ type: m.type(), text: m.text() })
    );

    console.timeLog("label-only");

    expect(messages).toEqual([{ type: "log", text: "label-only" }]);
  });

  it.each([
    ["at the top level", "\n\nconsole.log('from the site');\n", 2],
    [
      "in a function",
      "function inner() {\n  console.log('from the site');\n}\nfunction outer() {\n  inner();\n}\nouter();\n",
      1,
    ],
    [
      "in a method whose name holds an @",
      "const site = {\n  'a@b'() {\n    console.log('from the site');\n  },\n};\nsite['a@b']();\n",
      2,
    ],
  ])(
    "reports the script and line of the document's own console call %s",
    async (_, source, expectedLine) => {
      // Pinned page-event-console.spec.ts "should have location for console API
      // calls" reads url, line and lineNumber; columns differ across engines.
      const page = consolePage();
      const message = page.waitForEvent("console");
      const url = URL.createObjectURL(
        new Blob([source], { type: "text/javascript" })
      );
      const script = document.createElement("script");
      script.src = url;
      const loaded = new Promise((resolve) => (script.onload = resolve));
      document.head.append(script);
      await loaded;
      script.remove();
      URL.revokeObjectURL(url);

      const { url: reported, line, lineNumber } = (await message).location();
      expect({ url: reported, line, lineNumber }).toEqual({
        url,
        line: expectedLine,
        lineNumber: expectedLine,
      });
    }
  );

  it("does not recurse when a listener throws or itself calls a wrapped console method", () => {
    const logged = vi
      .spyOn(window.console, "error")
      .mockImplementation(() => {});
    const page = consolePage();
    const seen: string[] = [];
    page.on("console", () => {
      // Thrown, then logged through this same wrapped console.error: would
      // otherwise re-enter every "console" listener, including this one.
      throw new Error("listener failed");
    });
    page.on("console", (m) => {
      seen.push(m.text());
      // Logs itself: would otherwise re-enter every "console" listener too.
      if (seen.length === 1) console.log("from listener");
    });

    console.log("trigger");

    expect(seen).toEqual(["trigger"]);
    expect(listenerFailures(logged)).toEqual([
      [
        'page.on("console"): listener failed',
        expect.objectContaining({ message: "listener failed" }),
      ],
    ]);
  });

  // ── XMLHttpRequest ──────────────────────────────────────────────

  it("reports an XMLHttpRequest as request, response and requestfinished in the pinned order", async () => {
    const page = networkPage();
    const url = assetUrl("?xhr-ordered");
    const events: string[] = [];
    const record = (name: string) => (target: { url(): string }) => {
      if (target.url() === url) events.push(name);
    };
    page.on("request", record("request"));
    page.on("response", record("response"));
    page.on("requestfinished", record("requestfinished"));
    const finished = page.waitForEvent("requestfinished", {
      predicate: (request) => request.url() === url,
      timeout: 5_000,
    });

    const { ended } = sendXhr(url);
    expect(await ended).toBe("load");
    await finished;

    expect(events).toEqual(["request", "response", "requestfinished"]);
  });

  it("reports an XMLHttpRequest with the fields the document can fill", async () => {
    const page = networkPage();
    const waiting = page.waitForEvent("request", { timeout: 5_000 });
    sendXhr(`${assetUrl("?xhr-fields")}#fragment`, {
      method: "post",
      headers: [
        ["x-contract", "yes"],
        ["x-repeated", "one"],
        ["x-repeated", "two"],
        // The browser drops this forbidden name without an error.
        ["cookie", "never-sent=1"],
      ],
      body: "hello",
    });
    const request = await waiting;

    expect(request.url()).toBe(assetUrl("?xhr-fields"));
    expect(request.resourceType()).toBe("xhr");
    // `open` was given "post"; XMLHttpRequest uppercases the known methods.
    expect(request.method()).toBe("POST");
    expect(request.isNavigationRequest()).toBe(false);
    expect(request.headers()["x-contract"]).toBe("yes");
    // Per XMLHttpRequest, a repeated name appends instead of replacing.
    expect(request.headers()["x-repeated"]).toBe("one, two");
    expect(await request.headerValue("X-Contract")).toBe("yes");
    expect(request.headers()).not.toHaveProperty("cookie");
    expect(request.failure()).toBe(null);
    expect(request.postData()).toBe("hello");
  });

  it("reports a failed XMLHttpRequest as requestfailed with Playwright's failure shape", async () => {
    const page = networkPage();
    const failed = page.waitForEvent("requestfailed", { timeout: 5_000 });
    const { ended } = sendXhr("http://localhost:1/unreachable");
    expect(await ended).toBe("error");
    const request = await failed;

    expect(request.failure()).toEqual({ errorText: "XMLHttpRequest: error" });
    expect(await request.response()).toBe(null);
  });

  it("reports an aborted XMLHttpRequest as requestfailed", async () => {
    const page = networkPage();
    const failed = page.waitForEvent("requestfailed", { timeout: 5_000 });
    const { xhr, ended } = sendXhr(assetUrl("?xhr-aborted"));
    xhr.abort();
    expect(await ended).toBe("abort");

    expect((await failed).failure()).toEqual({
      errorText: "XMLHttpRequest: abort",
    });
  });

  it("reports an XMLHttpRequest opened again while in flight as aborted", async () => {
    const page = networkPage();
    const first = assetUrl("?xhr-reopened-first");
    const second = assetUrl("?xhr-reopened-second");
    const events: string[] = [];
    const record = (event: string) => (request: { url(): string }) => {
      const query = new URL(request.url()).search;
      if (query.startsWith("?xhr-reopened")) events.push(`${event}:${query}`);
    };
    page.on("request", record("request"));
    page.on("requestfinished", record("requestfinished"));
    page.on("requestfailed", record("requestfailed"));
    const finished = page.waitForEvent("requestfinished", {
      predicate: (request) => request.url() === second,
      timeout: 5_000,
    });

    const xhr = new XMLHttpRequest();
    const ended = new Promise((resolve) =>
      xhr.addEventListener("loadend", resolve)
    );
    xhr.open("GET", first);
    xhr.send();
    xhr.open("GET", second);
    xhr.send();
    await ended;
    await finished;

    expect(events).toEqual([
      "request:?xhr-reopened-first",
      "requestfailed:?xhr-reopened-first",
      "request:?xhr-reopened-second",
      "requestfinished:?xhr-reopened-second",
    ]);
  });

  it("reports an XMLHttpRequest the document opens again once it is done as finished", async () => {
    const page = networkPage();
    const url = assetUrl("?xhr-polled");
    const events: string[] = [];
    page.on("requestfinished", (request) => {
      if (request.url() === url) events.push("requestfinished");
    });
    page.on("requestfailed", (request) => {
      if (request.url() === url) events.push("requestfailed");
    });

    const xhr = new XMLHttpRequest();
    // This handler runs before the observation sees DONE.
    xhr.onreadystatechange = () => {
      if (xhr.readyState === xhr.DONE)
        xhr.open("GET", assetUrl("?xhr-polled-again"));
    };
    xhr.open("GET", url);
    xhr.send();
    await expect.poll(() => events).toEqual(["requestfinished"]);
  });

  it("reports nothing for a send the platform rejects", () => {
    const page = networkPage();
    const seen: unknown[] = [];
    page.on("request", (request) => seen.push(request));

    // `send` before `open` is the platform's InvalidStateError, and the
    // wrapper must let it through without reporting a request.
    expect(() => new XMLHttpRequest().send()).toThrow(DOMException);
    expect(seen).toEqual([]);
  });

  it("reports nothing for an XMLHttpRequest opened before the first listener", async () => {
    const page = networkPage();
    const xhr = new XMLHttpRequest();
    xhr.open("GET", assetUrl("?xhr-early"));
    const seen: string[] = [];
    page.on("request", (request) => seen.push(request.url()));

    const ended = new Promise((resolve) =>
      xhr.addEventListener("loadend", resolve)
    );
    xhr.send();
    await ended;

    expect(seen).toEqual([]);
  });

  // ── Dialog events ──────────────────────────────────────────────

  restoreDialogs();
  const dialogPage = listenedPages();

  it("leaves window.alert/confirm/prompt alone until the first dialog listener", () => {
    const { alert, confirm, prompt } = window;
    const page = dialogPage();
    page.on("pageerror", () => {});
    expect(window.alert).toBe(alert);
    expect(window.confirm).toBe(confirm);
    expect(window.prompt).toBe(prompt);
    page.on("dialog", () => {});
    expect(window.alert).not.toBe(alert);
    expect(window.confirm).not.toBe(confirm);
    expect(window.prompt).not.toBe(prompt);
  });

  it.each([
    ["dialog", "confirm", () => window],
    ["request", "send", () => XMLHttpRequest.prototype],
  ] as const)(
    "throws for a %s listener and replaces nothing while the page locks %s",
    async (event, name, holder) => {
      const functions = () => [
        window.alert,
        window.confirm,
        window.prompt,
        window.fetch,
        XMLHttpRequest.prototype.open,
        XMLHttpRequest.prototype.send,
      ];
      const before = functions();
      const page = dialogPage();

      await withLocked(holder(), name, async () => {
        for (const subscriber of [page, dialogPage()])
          expect(() => subscriber.on(event as "dialog", () => {})).toThrow(
            `The page has locked "${name}"`
          );
        await expect(page.waitForEvent(event as "dialog")).rejects.toThrow(
          `The page has locked "${name}"`
        );
        // The listener that could not start is gone, so it is not tried again.
        expect(() => page.on("pageerror", () => {})).not.toThrow();
      });

      expect(functions()).toEqual(before);
    }
  );

  it("leaves the page its dialogs when a setter of its own also refuses the undo", async () => {
    const { confirm } = window;
    const shown: string[] = [];
    const alert = (message: string) => void shown.push(message);

    await withRefusingSetter(window, "alert", alert, () =>
      withLocked(window, "prompt", () => {
        expect(() => dialogPage().on("dialog", () => {})).toThrow(
          'The page has locked "prompt"'
        );
        expect(window.confirm).toBe(confirm);
        window.alert("mine");
      })
    );

    expect(shown).toEqual(["mine"]);
  });

  it("reports closure once per page after all listeners share the decision", async () => {
    const observer = dialogPage();
    const handler = dialogPage();
    const events: string[] = [];
    const closed = vi.fn();
    observer.on("dialogclosed", closed);
    handler.on("dialog", (dialog) => {
      events.push("opening");
      void dialog.accept("answer");
      handler.once("dialogclosed", (result) => {
        expect(result).toBe(dialog);
        events.push("closed");
      });
    });

    expect(window.prompt("question")).toBe("answer");
    expect(events).toEqual(["opening", "closed"]);
    expect(closed).toHaveBeenCalledTimes(1);
    const dialog = closed.mock.calls[0][0];
    expect(dialog.page()).toBe(observer);
    await expect(dialog.dismiss()).rejects.toThrow("already handled");
  });

  it("dismisses a dialog no listener settles synchronously", () => {
    dialogPage().on("dialog", () => {
      // Never calls accept()/dismiss(): the wrapped call must still resolve,
      // dismissed, once every listener has run.
    });

    expect(window.confirm("boolean?")).toBe(false);
    expect(window.prompt("question?")).toBe(null);
  });

  it("lets a rejected receiver throw before anything is reported", () => {
    window.alert = function (this: unknown) {
      if (this !== window) throw new TypeError("Illegal invocation");
    } as typeof alert;
    const seen: unknown[] = [];
    dialogPage().on("dialog", (dialog) => seen.push(dialog));

    expect(() => window.alert.call({}, "hi")).toThrow(TypeError);
    expect(seen).toEqual([]);
  });

  // ── File chooser events ────────────────────────────────────────

  const fileChooserPage = listenedPages();

  it("patches file input activation only while a filechooser listener exists", () => {
    const click = HTMLElement.prototype.click;
    const showPicker = HTMLInputElement.prototype.showPicker;
    const input = document.createElement("input");
    input.type = "file";
    document.body.append(input);
    const cancelled = () =>
      !input.dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true })
      );
    const page = fileChooserPage();
    const listener = () => {};

    page.on("pageerror", () => {});
    expect(HTMLElement.prototype.click).toBe(click);
    page.on("filechooser", listener);
    page.on("filechooser", listener);
    expect(HTMLElement.prototype.click).not.toBe(click);
    expect(HTMLInputElement.prototype.showPicker).not.toBe(showPicker);
    expect(cancelled()).toBe(true);

    page.off("filechooser", listener);
    expect(HTMLElement.prototype.click).not.toBe(click);
    page.off("filechooser", listener);
    expect(HTMLElement.prototype.click).toBe(click);
    expect(HTMLInputElement.prototype.showPicker).toBe(showPicker);
    expect(cancelled()).toBe(false);
    input.remove();
  });
});
