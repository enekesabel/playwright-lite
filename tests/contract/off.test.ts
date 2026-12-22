import { describe, expect, it, vi } from "vitest";

import { createPage } from "../../src/index";
import { listenedPages, report, swallowWindowErrors } from "./pageEvents";
import {
  assetUrl,
  contractUrl,
  restoreFetch,
  sendXhr,
  xhrMethods,
} from "./network";
import { restoreConsole } from "./console";
import { restoreDialogs } from "./dialog";
import { withLocked, withRefusingSetter } from "./lockedProperty";

swallowWindowErrors();

describe("Page.off", () => {
  it("keeps the window pageerror listeners registered from page creation, independent of subscription", () => {
    const added = vi.spyOn(window, "addEventListener");
    const page = createPage();
    const types = (spy: typeof added) =>
      spy.mock.calls.map(([type]) => type).sort();
    expect(types(added)).toEqual(["error", "unhandledrejection"]);

    const removed = vi.spyOn(window, "removeEventListener");
    const first = vi.fn();
    const second = vi.fn();

    page.on("load", () => {});
    page.on("pageerror", first).on("pageerror", second);
    // Subscribing never re-registers: the window listeners already exist.
    expect(added).toHaveBeenCalledTimes(2);

    page.off("pageerror", first);
    page.off("pageerror", second);
    // No dispose exists to remove them on, so they stay registered.
    expect(removed).not.toHaveBeenCalled();

    report(new Error("after"));
    expect(first).not.toHaveBeenCalled();
    expect(second).not.toHaveBeenCalled();
  });

  // ── Network events ──────────────────────────────────────────────

  restoreFetch();

  it("restores window.fetch with the last network listener", () => {
    const native = window.fetch;
    const page = createPage();
    const first = () => {};
    const second = () => {};

    page.on("request", first);
    expect(window.fetch).not.toBe(native);
    page.on("response", second);
    page.off("request", first);
    expect(window.fetch).not.toBe(native);
    page.off("response", second);
    expect(window.fetch).toBe(native);
  });

  it("leaves a wrapper the document installed after ours in place, reporting once after a new subscription", async () => {
    const page = createPage();
    const listener = () => {};
    page.on("request", listener);

    const ours = window.fetch;
    const calls: unknown[] = [];
    const theirs = ((...args: Parameters<typeof fetch>) => {
      calls.push(args[0]);
      return ours(...args);
    }) as typeof fetch;
    window.fetch = theirs;

    page.off("request", listener);

    expect(window.fetch).toBe(theirs);
    await expect(window.fetch(contractUrl("."))).resolves.toBeInstanceOf(
      Response
    );
    expect(calls).toHaveLength(1);

    const seen: string[] = [];
    const resubscribed = (request: { url(): string }) =>
      seen.push(request.url());
    page.on("request", resubscribed);
    try {
      await window.fetch(contractUrl("."));
      expect(calls).toHaveLength(2);
      expect(seen).toEqual([contractUrl(".")]);
    } finally {
      page.off("request", resubscribed);
    }
    expect(window.fetch).toBe(theirs);
  });

  it("reports through a replacement of ours the document puts back after a new subscription", async () => {
    const page = createPage();
    const listener = () => {};
    page.on("request", listener);

    // A mock that saves ours and puts it back later, as test helpers do.
    const ours = window.fetch;
    window.fetch = (async () => new Response("mocked")) as typeof fetch;
    page.off("request", listener);

    const seen: string[] = [];
    const resubscribed = (request: { url(): string }) =>
      seen.push(request.url());
    page.on("request", resubscribed);
    try {
      window.fetch = ours;
      await window.fetch(contractUrl("."));
      expect(seen).toEqual([contractUrl(".")]);
    } finally {
      page.off("request", resubscribed);
    }
  });

  it("restores window.fetch only after every page has unsubscribed", async () => {
    const native = window.fetch;
    const first = createPage();
    const second = createPage();
    const seen: string[] = [];
    const onFirst = (request: { url(): string }) =>
      seen.push(`first:${request.url()}`);
    const onSecond = (request: { url(): string }) =>
      seen.push(`second:${request.url()}`);

    first.on("request", onFirst);
    second.on("request", onSecond);
    expect(window.fetch).not.toBe(native);

    await window.fetch(assetUrl("?shared"));

    first.off("request", onFirst);
    expect(window.fetch).not.toBe(native);
    second.off("request", onSecond);
    expect(window.fetch).toBe(native);

    expect(seen).toEqual([
      `first:${assetUrl("?shared")}`,
      `second:${assetUrl("?shared")}`,
    ]);
  });

  // ── XMLHttpRequest ──────────────────────────────────────────────

  it("restores the XMLHttpRequest methods with the last network listener", () => {
    const native = xhrMethods();
    const page = createPage();
    const listener = () => {};

    page.on("request", listener);
    expect(xhrMethods()).not.toEqual(native);

    page.off("request", listener);
    expect(xhrMethods()).toEqual(native);
  });

  it("restores the XMLHttpRequest methods after a send the platform rejected", () => {
    const native = xhrMethods();
    const page = createPage();
    const listener = () => {};
    page.on("request", listener);

    // The InvalidStateError must not leave a subscription behind that keeps
    // the wrappers installed past the last listener.
    expect(() => new XMLHttpRequest().send()).toThrow(DOMException);

    page.off("request", listener);
    expect(xhrMethods()).toEqual(native);
  });

  it("leaves an XMLHttpRequest method the document replaced after ours in place, reporting once after a new subscription", async () => {
    const native = xhrMethods();
    const page = createPage();
    const listener = () => {};
    page.on("request", listener);

    const ours = XMLHttpRequest.prototype.send;
    let calls = 0;
    const theirs = function (
      this: XMLHttpRequest,
      body?: Document | XMLHttpRequestBodyInit | null
    ) {
      calls++;
      return ours.call(this, body);
    };
    XMLHttpRequest.prototype.send = theirs;
    try {
      page.off("request", listener);

      expect(XMLHttpRequest.prototype.send).toBe(theirs);
      expect(XMLHttpRequest.prototype.open).toBe(native.open);
      expect(XMLHttpRequest.prototype.setRequestHeader).toBe(
        native.setRequestHeader
      );
      await expect(sendXhr(contractUrl(".")).ended).resolves.toBe("load");
      expect(calls).toBe(1);

      const seen: string[] = [];
      const resubscribed = (request: { url(): string }) =>
        seen.push(request.url());
      page.on("request", resubscribed);
      try {
        await expect(sendXhr(contractUrl(".")).ended).resolves.toBe("load");
        expect(calls).toBe(2);
        expect(seen).toEqual([contractUrl(".")]);
      } finally {
        page.off("request", resubscribed);
      }
    } finally {
      XMLHttpRequest.prototype.send = native.send;
    }
  });

  // ── Dialog events ──────────────────────────────────────────────

  restoreDialogs();
  const dialogPage = listenedPages();

  it("restores window.alert/confirm/prompt once the last dialog listener leaves", () => {
    const nativeAlert = window.alert;
    const nativeConfirm = window.confirm;
    const nativePrompt = window.prompt;
    const page = dialogPage();
    const listener = () => {};

    page.on("dialog", listener);
    expect(window.alert).not.toBe(nativeAlert);
    expect(window.confirm).not.toBe(nativeConfirm);
    expect(window.prompt).not.toBe(nativePrompt);

    page.off("dialog", listener);
    expect(window.alert).toBe(nativeAlert);
    expect(window.confirm).toBe(nativeConfirm);
    expect(window.prompt).toBe(nativePrompt);
  });

  it("restores the other functions when the page has locked one since", async () => {
    const { alert, prompt } = window;
    const page = dialogPage();
    const listener = () => {};
    page.on("dialog", listener);

    await withLocked(window, "confirm", () => {
      page.off("dialog", listener);
    });

    expect(window.alert).toBe(alert);
    expect(window.prompt).toBe(prompt);
  });

  it("restores the other functions when a setter of the page refuses one", async () => {
    const { confirm, prompt } = window;
    const shown: string[] = [];
    const alert = (message: string) => void shown.push(message);
    const page = dialogPage();
    const listener = () => {};

    await withRefusingSetter(window, "alert", alert, () => {
      page.on("dialog", listener);
      expect(() => page.off("dialog", listener)).toThrow(
        "The page's setter refuses"
      );
      expect(window.confirm).toBe(confirm);
      expect(window.prompt).toBe(prompt);
      window.alert("mine");
    });

    expect(shown).toEqual(["mine"]);
  });

  it("restores window.alert/confirm/prompt only after every page has unsubscribed", () => {
    const nativeConfirm = window.confirm;
    const first = dialogPage();
    const second = dialogPage();
    const onFirst = () => {};
    const onSecond = () => {};

    first.on("dialog", onFirst);
    second.on("dialog", onSecond);
    expect(window.confirm).not.toBe(nativeConfirm);

    first.off("dialog", onFirst);
    expect(window.confirm).not.toBe(nativeConfirm);
    second.off("dialog", onSecond);
    expect(window.confirm).toBe(nativeConfirm);
  });

  it("leaves a dialog function the document installed after ours in place, reaching the native one and reporting once after a new subscription", () => {
    // Stand in for the native dialogs, which would block the runner.
    const shown: string[] = [];
    window.alert = (message?: unknown) => void shown.push(`alert:${message}`);
    window.prompt = (message?: string) => {
      shown.push(`prompt:${message}`);
      return "native answer";
    };
    const page = dialogPage();
    const listener = () => {};
    page.on("dialog", listener);

    // Called without a receiver, as a Site's wrapper calls what it replaced.
    const { alert: ourAlert, prompt: ourPrompt } = window;
    const theirs = {
      alert: (message?: unknown) => ourAlert(`site ${message}`),
      prompt: (message?: string) => ourPrompt(`site ${message}`),
    };
    window.alert = theirs.alert;
    window.prompt = theirs.prompt;

    page.off("dialog", listener);

    expect(window.alert).toBe(theirs.alert);
    expect(window.prompt).toBe(theirs.prompt);
    window.alert("hi");
    expect(window.prompt("name?")).toBe("native answer");
    expect(shown).toEqual(["alert:site hi", "prompt:site name?"]);

    const seen: string[] = [];
    page.on("dialog", (dialog) => {
      seen.push(dialog.message());
      void dialog.dismiss();
    });
    window.alert("again");
    expect(seen).toEqual(["again"]);
  });

  // ── Console events ──────────────────────────────────────────────

  restoreConsole();

  it("restores console.log with the last console listener", () => {
    const native = console.log;
    const page = createPage();
    const first = () => {};
    const second = () => {};

    page.on("console", first);
    expect(console.log).not.toBe(native);
    page.once("console", second);
    page.off("console", first);
    expect(console.log).not.toBe(native);
    page.off("console", second);
    expect(console.log).toBe(native);
  });

  it("leaves a console.log the document installed after ours in place, reporting once after a new subscription", () => {
    // Stands in for the native method, so the call can be observed.
    const native: unknown[][] = [];
    console.log = (...args: unknown[]) => void native.push(args);
    const page = createPage();
    const listener = () => {};
    page.on("console", listener);

    const ours = console.log;
    const theirs = (...args: unknown[]) => ours("site:", ...args);
    console.log = theirs;

    page.off("console", listener);

    expect(console.log).toBe(theirs);
    console.log("hi");
    expect(native).toEqual([["site:", "hi"]]);

    const seen: string[] = [];
    const resubscribed = (m: { text(): string }) => seen.push(m.text());
    page.on("console", resubscribed);
    try {
      console.log("again");
      expect(native).toEqual([
        ["site:", "hi"],
        ["site:", "again"],
      ]);
      // The new subscription replaces the document's wrapper, so it reports
      // the call the document made, not the one its wrapper forwards.
      expect(seen).toEqual(["again"]);
    } finally {
      page.off("console", resubscribed);
    }
    expect(console.log).toBe(theirs);
  });

  it("restores console.log only after every page has unsubscribed", () => {
    const native = console.log;
    const first = createPage();
    const second = createPage();
    const seen: string[] = [];
    const onFirst = (m: { text(): string }) => seen.push(`first:${m.text()}`);
    const onSecond = (m: { text(): string }) => seen.push(`second:${m.text()}`);

    first.on("console", onFirst);
    second.on("console", onSecond);
    expect(console.log).not.toBe(native);

    console.log("shared");

    first.off("console", onFirst);
    expect(console.log).not.toBe(native);
    second.off("console", onSecond);
    expect(console.log).toBe(native);

    expect(seen).toEqual(["first:shared", "second:shared"]);
  });
});
