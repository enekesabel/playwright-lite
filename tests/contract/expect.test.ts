/* eslint-disable @typescript-eslint/no-explicit-any -- intentional casts to test runtime validation */
import { describe, expect, it } from "vitest";

import { createPage, expect as browserExpect } from "../../src/index";
import { PageImpl } from "../../src/page";
import { closedShadow } from "./closedShadow";

// eslint-disable-next-line no-control-regex -- matches ANSI color codes
const stripAnsi = (text: string) => text.replace(/\u001b\[[0-9;]*m/g, "");

/** The toMatchAriaSnapshot forms that need Playwright Test reject alike. */
async function expectSnapshotFileFormsToReject(target: unknown) {
  const matchers = browserExpect(target as any) as any;
  await expect(
    matchers.toMatchAriaSnapshot({ name: "title.aria.yml" })
  ).rejects.toThrow(
    "toMatchAriaSnapshot(): unsupported Playwright option(s): name."
  );
  await expect(matchers.toMatchAriaSnapshot()).rejects.toThrow(
    "toMatchAriaSnapshot(): the options-only form reads the expected snapshot from a Playwright Test snapshot file"
  );
  await expect(matchers.toMatchAriaSnapshot({ timeout: 20 })).rejects.toThrow(
    "toMatchAriaSnapshot(): the options-only form reads the expected snapshot from a Playwright Test snapshot file"
  );
  await expect(matchers.toMatchAriaSnapshot("")).rejects.toThrow(
    "toMatchAriaSnapshot(): an empty expected snapshot is a missing baseline"
  );
  await expect(matchers.not.toMatchAriaSnapshot("")).rejects.toThrow(
    `Matchers using ".not" can't generate new baselines`
  );
}

describe("expect(locator)", () => {
  it("keeps Locator assertions out of ordinary expectations at type level", () => {
    const locator = createPage().locator("body");
    const typeOnly = (condition: boolean) => {
      if (!condition) return;
      browserExpect(locator).toHaveText("body");
      // @ts-expect-error Locator assertions are not generic value matchers.
      browserExpect(1).toBeVisible();
      // @ts-expect-error ignoreCase is not a toHaveId option.
      browserExpect(locator).toHaveId("body", { ignoreCase: true });
      // @ts-expect-error Locator role expectations use Playwright's ARIA role union.
      browserExpect(locator).toHaveRole("not-an-aria-role");
    };
    typeOnly(false);
  });
  // Locator hooks are exercised directly because this browser contract owns the
  // adapter boundary. Page assertions below use the public `expect(page)` API.

  it("retries and exposes state, text, count, value, attribute, and accessibility assertions", async () => {
    document.body.innerHTML = `
      <button id="button" class="primary active" aria-label="Publish" aria-description="Publishes this draft">Publish</button>
      <input id="check" type="checkbox"><input id="unchecked" type="checkbox"><input id="value" value="Ready" data-state="ready" readonly>
      <input id="disabled" disabled><div id="empty"></div><div id="hidden" hidden></div><div id="property"></div>
      <input id="error" role="textbox" aria-invalid="true" aria-errormessage="message"><div id="message">Required</div>
      <select id="select" multiple><option selected value="a">A</option><option selected value="b">B</option></select>
      <ul><li>First item</li><li>Second item</li></ul><div id="target">before<span hidden> hidden</span></div>`;
    const page = createPage();
    const check = document.querySelector<HTMLInputElement>("#check")!;
    check.indeterminate = true;
    (
      document.getElementById("property") as HTMLElement & { state?: unknown }
    ).state = { ready: true };
    (document.getElementById("button") as HTMLButtonElement).focus();
    window.setTimeout(() => {
      document.getElementById("target")!.firstChild!.textContent = "after";
    }, 25);

    await browserExpect(page.locator("#button")).toBeAttached();
    await browserExpect(page.locator("#missing")).toBeAttached({
      attached: false,
    });
    await browserExpect(page.locator("#button")).toBeVisible();
    await browserExpect(page.locator("#button")).toBeEnabled();
    await browserExpect(page.locator("#disabled")).toBeDisabled();
    await browserExpect(page.locator("#disabled")).toBeEnabled({
      enabled: false,
    });
    await browserExpect(page.locator("#value")).toBeEditable({
      editable: false,
    });
    await browserExpect(page.locator("#empty")).toBeEmpty();
    await browserExpect(page.locator("#button")).toBeFocused();
    await browserExpect(page.locator("#hidden")).toBeHidden();
    await browserExpect(page.locator("#hidden")).toBeVisible({
      visible: false,
    });
    await browserExpect(page.locator("#check")).toBeChecked({
      indeterminate: true,
    });
    await browserExpect(page.locator("#unchecked")).not.toBeChecked();
    await browserExpect(page.locator("#button")).toBeInViewport({ ratio: 0 });
    await browserExpect(page.locator("#target")).toHaveText("after", {
      timeout: 200,
      useInnerText: true,
    });
    await browserExpect(page.locator("li")).toContainText(["First", "Second"]);
    await browserExpect(page.locator("li")).toHaveClass(["", ""]);
    await browserExpect(page.locator("#button")).toContainClass(
      "active primary"
    );
    await browserExpect(page.locator("li")).toHaveCount(2);
    await browserExpect(page.locator("#value")).toHaveAttribute(
      "data-state",
      "READY",
      { ignoreCase: true }
    );
    await browserExpect(page.locator("#value")).toHaveValue("Ready");
    await browserExpect(page.locator("#select")).toHaveValues(["a", "b"]);
    await browserExpect(page.locator("#button")).toHaveAccessibleName(
      "publish",
      { ignoreCase: true }
    );
    await browserExpect(page.locator("#button")).toHaveAccessibleDescription(
      "Publishes this draft"
    );
    await browserExpect(page.locator("#error")).toHaveAccessibleErrorMessage(
      "Required"
    );
    await browserExpect(page.locator("#button")).toHaveRole("button");
    await browserExpect(page.locator("#button")).toHaveId("button");
    await browserExpect(page.locator("#button")).toHaveCSS(
      "display",
      "inline-block"
    );
    await browserExpect(page.locator("#property")).toHaveJSProperty("state", {
      ready: true,
    });
  });

  it("supports negation, missing elements, ARIA text, cancellation, and representative failures", async () => {
    document.body.innerHTML =
      '<h1>Accessible title</h1><div id="value">actual</div>';
    const page = createPage();
    await browserExpect(page.locator("#missing")).not.toBeVisible();
    await browserExpect(page.locator("body")).toMatchAriaSnapshot(
      '- heading "Accessible title" [level=1]'
    );

    const controller = new AbortController();
    window.setTimeout(() => controller.abort("stop it"), 10);
    await expect(
      browserExpect(page.locator("#missing")).toHaveText("expected", {
        timeout: 200,
        signal: controller.signal,
      })
    ).rejects.toThrow(
      /Error: element\(s\) not found\n\nCall log:[\s\S]*\n {2}- operation was aborted: stop it\n$/
    );
    await expect(
      browserExpect(page.locator("#value"), "custom message").toHaveText(
        "expected",
        { timeout: 20 }
      )
    ).rejects.toThrow(
      // Contract coverage: pinned heads the call log with the custom message.
      /custom message[\s\S]*expect\(locator\)\.toHaveText\(expected\) failed[\s\S]*Expected:[\s\S]*Received:[\s\S]*Timeout: +20ms[\s\S]*Call log:\n {2}- custom message locator\('#value'\) with timeout 20ms\n/
    );
  });

  it("fails an assertion the page's close interrupts with its last value, not a timeout", async () => {
    document.body.innerHTML = "<div id=value>hello</div>";
    const page = createPage();
    const pending = browserExpect(page.locator("#value"))
      .toHaveText("world", { timeout: 60_000 })
      .catch((error: Error) => error);
    await new Promise((resolve) => setTimeout(resolve, 50));

    await page.close();
    const error = (await pending) as Error;

    expect(error.message).toContain(
      "expect(locator).toHaveText(expected) failed"
    );
    expect(error.message).toContain('Received: "hello"');
    expect(error.message).toContain(
      "Target page, context or browser has been closed"
    );
    expect(error.message).not.toContain("Timeout:");
  });

  it("uses the locator brand and preserves pinned failure diagnostics", async () => {
    const fakeLocator = {
      _expect: async () => ({ matches: true }),
      toString: () => "fake",
    };
    expect((browserExpect(fakeLocator) as any).toBeVisible).toBeUndefined();

    document.body.innerHTML =
      '<input id="check" type="checkbox"><h1>Title</h1>';
    const page = createPage();
    const error = (await browserExpect(page.locator("#check"))
      .toBeChecked({ timeout: 20 })
      .catch(
        (reason: Error & { matcherResult?: Record<string, unknown> }) => reason
      )) as Error & { matcherResult?: Record<string, unknown> };
    expect(error.message).toContain("Received: unchecked");
    expect(error.message).toContain(
      "Expect \"toBeChecked\" locator('#check') with timeout 20ms"
    );
    expect(error.message).toContain("locator resolved to <input");
    expect(error.message).toContain('unexpected value "unchecked"');
    expect(error.matcherResult?.timeout).toBe(20);
    // Contract coverage: the corpus checks only that `log` is an array. Pinned
    // `compressCallLog` counts the repeated checks under `waiting for`.
    expect(error.matcherResult?.log).toEqual([
      "  - Expect \"toBeChecked\" locator('#check') with timeout 20ms",
      "  - waiting for locator('#check')",
      expect.stringMatching(
        /^ {4}\d+ × locator resolved to <input id="check" type="checkbox"\/>$/
      ),
      expect.stringMatching(/^ {6,}- unexpected value "unchecked"$/),
    ]);

    const ariaError = (await browserExpect(page.locator("body"))
      .toMatchAriaSnapshot(
        `
        - heading "Other" [level=1]
      `,
        { timeout: 20 }
      )
      .catch(
        (reason: Error & { matcherResult?: Record<string, unknown> }) => reason
      )) as Error & { matcherResult?: Record<string, unknown> };
    expect(ariaError.matcherResult?.actual).toContain('heading "Title"');
    // Pinned toMatchAriaSnapshot.ts returns no `ariaSnapshot` field.
    expect(ariaError.matcherResult).not.toHaveProperty("ariaSnapshot");
  });

  // Contract coverage: the corpus asserts toMatchAriaSnapshot's negated form
  // only when it passes.
  it("prints the matched snapshot when a negated toMatchAriaSnapshot fails", async () => {
    document.body.innerHTML = "<h1>Title</h1>";
    const error = (await browserExpect(createPage().locator("body"))
      .not.toMatchAriaSnapshot('- heading "Title"', { timeout: 20 })
      .catch((reason: Error) => reason)) as Error;
    expect(stripAnsi(error.message)).toContain(
      "expect(locator).not.toMatchAriaSnapshot(expected) failed\n\n" +
        "Locator:  locator('body')\n" +
        'Expected: not "- heading \\"Title\\""\n' +
        'Received: "- heading \\"Title\\" [level=1]"\n' +
        "Timeout:  20ms\n"
    );
  });

  it("preserves the received snapshot when the matching pattern is not literal text", async () => {
    document.body.innerHTML = "<button>Submit</button>";
    const error = (await browserExpect(createPage().locator("body"))
      .not.toMatchAriaSnapshot("- button /Sub.*/", { timeout: 20 })
      .catch((reason: Error) => reason)) as Error;
    expect(stripAnsi(error.message)).toContain(
      'Received: "- button \\"Submit\\""'
    );
  });

  // Contract coverage: this package has no snapshot files or test runner, so
  // the forms that need them reject.
  it("rejects the toMatchAriaSnapshot forms that need a snapshot file or a test runner", async () => {
    document.body.innerHTML = "<h1>Title</h1>";
    await expectSnapshotFileFormsToReject(createPage().locator("body"));
  });

  // Contract coverage: the corpus asserts call logs only for CSS locators and
  // for counts that found an element.
  it("renders the call log's locator and a missing count like pinned Playwright", async () => {
    document.body.innerHTML = "<div>no buttons</div>";
    const page = createPage();
    const byRole = (await browserExpect(
      page.getByRole("button", { name: "Go" })
    )
      .toBeVisible({ timeout: 20 })
      .catch((error: Error) => error)) as Error;
    expect(byRole.message).toContain(
      "\nCall log:\n" +
        "  - Expect \"toBeVisible\" getByRole('button', { name: 'Go' }) with timeout 20ms\n" +
        "  - waiting for getByRole('button', { name: 'Go' })\n"
    );

    const description = "A".repeat(300) + "\nbutton";
    const described = (await browserExpect(
      page.locator("button").describe(description)
    )
      .toBeVisible({ timeout: 20 })
      .catch((error: Error) => error)) as Error;
    expect(described.message).toContain(
      `  - Expect "toBeVisible" ${"A".repeat(300)}\\nbutton with timeout 20ms\n`
    );

    const count = (await browserExpect(page.locator("span"))
      .toHaveCount(2, { timeout: 20 })
      .catch((error: Error) => error)) as Error;
    expect(count.message).toMatch(
      /\n {2}- waiting for locator\('span'\)\n {4}\d+ × locator resolved to 0 elements\n {6,}- unexpected value "0"\n$/
    );
  });

  // Contract coverage: the corpus's pre-match errors are an invalid selector
  // and a strict mode violation on the first check. Pinned `Frame.expect`
  // parses an ARIA template before it logs `waiting for`, and
  // toMatchAriaSnapshot.ts returns only four fields for an error.
  it("reports an ARIA template that does not parse as the assertion's error", async () => {
    document.body.innerHTML = "<button>X</button>";
    const error = (await browserExpect(createPage().locator("button"))
      .toMatchAriaSnapshot("- button [checked=foo]", { timeout: 50 })
      .catch(
        (reason: Error & { matcherResult?: Record<string, unknown> }) => reason
      )) as Error & { matcherResult?: Record<string, unknown> };
    expect(error.message).toBe(
      "expect(locator).toMatchAriaSnapshot(expected) failed\n\n" +
        "Locator: locator('button')\n" +
        'Expected: "- button [checked=foo]"\n' +
        'Error: Value of "checked" attribute must be a boolean or "mixed":\n\n' +
        "button [checked=foo]\n" +
        "                ^\n\n" +
        "Call log:\n" +
        "  - Expect \"toMatchAriaSnapshot\" locator('button') with timeout 50ms\n"
    );
    expect(Object.keys(error.matcherResult!).sort()).toEqual([
      "expected",
      "message",
      "name",
      "pass",
    ]);
  });

  // Contract coverage: the corpus's strict mode violation happens on the first
  // check. One that appears mid-wait keeps the checks logged before it.
  it("reports a strict mode violation found mid-wait with the call log so far", async () => {
    document.body.innerHTML = "<div>a</div>";
    window.setTimeout(
      () => document.body.insertAdjacentHTML("beforeend", "<div>b</div>"),
      30
    );
    const error = (await browserExpect(createPage().locator("div"))
      .toHaveText("foo", { timeout: 1000 })
      .catch((reason: Error) => reason)) as Error;
    expect(error.message).toMatch(
      /^expect\(locator\)\.toHaveText\(expected\) failed\n\nLocator: locator\('div'\)\nExpected: "foo"\nError: strict mode violation: locator\('div'\) resolved to 2 elements:\n[\s\S]*\n\nCall log:\n {2}- Expect "toHaveText" locator\('div'\) with timeout 1000ms\n {2}- waiting for locator\('div'\)\n {4}(?:- |\d+ × )locator resolved to <div>a<\/div>\n {4,}- unexpected value "a"\n$/
    );
  });

  // Contract coverage: the corpus aborts only with an Error or string reason.
  it("reports an already-aborted signal without a reason detail when the reason is null", async () => {
    document.body.innerHTML = "<div>content</div>";
    const controller = new AbortController();
    controller.abort(null);
    const error = (await browserExpect(createPage().locator("div"))
      .toBeHidden({ signal: controller.signal })
      .catch((reason: Error) => reason)) as Error;
    expect(error.message).toBe(
      "expect(locator).toBeHidden() failed\n\n" +
        "Locator: locator('div')\n" +
        "Expected: hidden\n" +
        "Error: The assertion was aborted\n"
    );
  });

  it("rejects invalid scalar text expectations before querying the document", async () => {
    document.body.innerHTML = '<div id="UPPER"></div>';
    const locator = createPage().locator("#missing");
    await expect(
      (browserExpect(locator) as any).toHaveText(42)
    ).rejects.toThrow("expected value must be a string or regular expression");
    await expect(
      (browserExpect(locator) as any).toHaveCSS("display", 42)
    ).rejects.toThrow("expected value must be a string or regular expression");
    await expect(
      (browserExpect(createPage().locator("div")) as any).toHaveId("upper", {
        ignoreCase: true,
        timeout: 20,
      })
    ).rejects.toThrow('Expected: "upper"');
  });

  it("throws synchronously for a non-string toHaveRole role", () => {
    const matchers = browserExpect(createPage().locator("#missing")) as any;
    for (const role of [/button/, 42, undefined])
      for (const call of [matchers.toHaveRole, matchers.not.toHaveRole])
        expect(() => call(role)).toThrow(
          new Error('"role" argument in toHaveRole must be a string')
        );
  });

  it("rejects a boxed String toHaveRole role through text validation", async () => {
    const matchers = browserExpect(createPage().locator("#missing")) as any;
    await expect(matchers.toHaveRole(new String("button"))).rejects.toThrow(
      "expected value must be a string or regular expression"
    );
  });

  it("throws a RegExp toContainClass expectation synchronously", async () => {
    document.body.innerHTML =
      '<div class="foo"></div><div class="hello bar"></div><div class="baz"></div>';
    const locator = createPage().locator("div");
    const matchers = browserExpect(locator.first()) as any;
    expect(() => matchers.toContainClass(/foo|bar/)).toThrow(
      '"expected" argument in toContainClass cannot be a RegExp value'
    );
    expect(() => matchers.not.toContainClass(/foo/)).toThrow(
      '"expected" argument in toContainClass cannot be a RegExp value'
    );
    expect(() =>
      (browserExpect(locator) as any).toContainClass(["foo", "hello", /baz/])
    ).toThrow(
      '"expected" argument in toContainClass cannot contain RegExp values'
    );
    await browserExpect(locator).toContainClass(["foo", "hello", "baz"]);
  });

  it("allows an extended matcher to override a Locator matcher name", async () => {
    const extended = browserExpect.extend({
      toHaveText(_received: unknown, expected: string) {
        return { pass: expected === "custom", message: () => "custom text" };
      },
    });

    await extended(createPage().locator("#missing")).toHaveText("custom");
  });

  it("keeps Page-named custom matchers on non-Page values", () => {
    let customCalls = 0;
    const isolatedExpect = browserExpect.extend({});
    const extended = isolatedExpect.extend({
      toHaveTitle(received: unknown, expected: string) {
        customCalls++;
        return {
          pass: received === expected,
          message: () => "custom title",
        };
      },
    });

    extended("title").toHaveTitle("title");
    expect(customCalls).toBe(1);
  });

  it("toBeFocused reports focus inside a closed shadow root as the page does", async () => {
    await closedShadow("<input id=field>");
    const page = createPage();

    await page.locator("closed=field").focus();

    await browserExpect(page.locator("#host")).toBeFocused();
    await browserExpect(page.locator("closed=field")).toBeFocused();
  });

  // Playwright snapshots the page at every failing check. Here that runs in the
  // page's own thread, so only the check that ends the assertion takes one.
  it.each([
    ["a missing element", "#missing", "body"],
    ["a hidden element", "#hidden", "body"],
    ["a visible element", "#shown", "#shown"],
  ])("snapshots the page once for %s", async (_, selector, snapshotted) => {
    document.body.innerHTML =
      "<p id=hidden hidden>hidden</p><p id=shown><button>inside</button></p><p>other</p>";
    const page = createPage();
    // Only a snapshot reads the style of the button; a check reads its target's.
    const button = document.querySelector("button")!;
    const getComputedStyle = window.getComputedStyle;
    let reads = 0;
    window.getComputedStyle = (element, pseudo) => {
      if (element === button) reads++;
      return getComputedStyle.call(window, element, pseudo);
    };
    const fail = async (timeout: number) => {
      reads = 0;
      const error = await browserExpect(page.locator(selector))
        .toHaveAttribute("data-ready", "", { timeout })
        .then(
          () => undefined,
          (error) => error
        );
      return { reads, snapshot: error.matcherResult.ariaSnapshot };
    };

    try {
      const snapshot = await page.locator(snapshotted).ariaSnapshot();
      const once = { reads, snapshot };
      expect(once.reads).toBeGreaterThan(0);
      expect(await fail(1)).toEqual(once);
      expect(await fail(400)).toEqual(once);
    } finally {
      window.getComputedStyle = getComputedStyle;
    }
  });
});

describe("Page._evaluateExpression", () => {
  it("evaluates a stringified function with arg (isFunction=true via bridge)", async () => {
    const page = createPage();
    const fn = (x: number) => x + 10;
    // Simulate bridge transport: String(fn) + explicit isFunction.
    const result = await (page as any)._evaluateExpression(String(fn), true, 5);
    expect(result).toBe(15);
  });

  it("string + isFunction=false returns expression value, not function", async () => {
    const page = createPage();
    // '(() => 42)' as a non-function expression evaluates to the
    // function object, but isFunction=false means it is not called.
    const result = await (page as any)._evaluateExpression("1 + 2", false);
    expect(result).toBe(3);
  });
});

describe("Page._waitForFunctionExpression", () => {
  it("evaluates interval callback source in the controlled window", async () => {
    const iframe = document.createElement("iframe");
    document.body.appendChild(iframe);
    const page = new PageImpl(
      iframe.contentWindow! as Window & typeof globalThis
    );
    const pageWindow = page.window as typeof window & {
      __waitForFunctionCalls?: number;
      builtins?: { Date: DateConstructor };
    };
    pageWindow.builtins = { Date: pageWindow.Date };

    try {
      const handle = await page._waitForFunctionExpression(
        `() => {
            window.__waitForFunctionCalls =
              (window.__waitForFunctionCalls || 0) + 1;
            return window.builtins.Date.now() &&
              window.__waitForFunctionCalls >= 2
              ? window.__waitForFunctionCalls
              : false;
          }`,
        true,
        undefined,
        { polling: 1 }
      );
      const calls = await handle.jsonValue();

      await new Promise((resolve) => pageWindow.setTimeout(resolve, 20));
      expect(pageWindow.__waitForFunctionCalls).toBe(calls);
    } finally {
      iframe.remove();
    }
  });

  it("cleans up interval polling after predicate rejection", async () => {
    const page = createPage() as unknown as PageImpl;
    (
      window as typeof window & { __waitForFunctionRejects?: number }
    ).__waitForFunctionRejects = 0;

    await expect(
      page._waitForFunctionExpression(
        `() => {
            window.__waitForFunctionRejects =
              (window.__waitForFunctionRejects || 0) + 1;
            throw new Error("stop polling");
          }`,
        true,
        undefined,
        { polling: 1 }
      )
    ).rejects.toThrow("stop polling");

    await new Promise((resolve) => window.setTimeout(resolve, 20));
    expect(
      (window as typeof window & { __waitForFunctionRejects?: number })
        .__waitForFunctionRejects
    ).toBe(1);
    delete (window as typeof window & { __waitForFunctionRejects?: number })
      .__waitForFunctionRejects;
  });
});

describe("public expect", () => {
  it("supports equality, deep asymmetric matching, and negation", () => {
    browserExpect(2 + 2).toBe(4);
    browserExpect({
      name: "Ada Lovelace",
      roles: ["author", "mathematician"],
    }).toEqual({
      name: browserExpect.stringContaining("Lovelace"),
      roles: browserExpect.arrayContaining(["mathematician"]),
    });
    browserExpect({ enabled: true }).not.toEqual({ enabled: false });
  });

  it("supports promise modifiers", async () => {
    await browserExpect(Promise.resolve({ answer: 42 })).resolves.toEqual({
      answer: 42,
    });
    await browserExpect(Promise.reject(new Error("offline"))).rejects.toThrow(
      "offline"
    );
  });

  it("includes a custom message on failure", () => {
    expect(() => browserExpect(1, "expected answer").toBe(2)).toThrow(
      /expected answer[\s\S]*Expected: 2[\s\S]*Received: 1/
    );
  });

  it("supports custom matchers and configured timeouts", () => {
    const extended = browserExpect.extend({
      toBeWithin(received: unknown, floor: number, ceiling: number) {
        const pass =
          typeof received === "number" &&
          received >= floor &&
          received <= ceiling;
        return {
          pass,
          message: () => `${String(received)} is outside the range`,
        };
      },
      toUseTimeout(_received: unknown, expected: number) {
        return {
          pass: this.timeout === expected,
          message: () => `received timeout ${this.timeout}`,
        };
      },
    });

    extended(5).toBeWithin(1, 10);
    extended.configure({ timeout: 17 })(null).toUseTimeout(17);
  });

  it("expect.extend should be immutable", () => {
    const calls: string[] = [];
    const expectFoo = browserExpect.extend({
      toFoo() {
        calls.push("foo");
        return { pass: true, message: () => "" };
      },
    });
    const expectFoo2 = browserExpect.extend({
      toFoo() {
        calls.push("foo2");
        return { pass: true, message: () => "" };
      },
    });
    const expectBar = expectFoo.extend({
      toBar() {
        calls.push("bar");
        return { pass: true, message: () => "" };
      },
    });

    expectFoo(undefined).toFoo();
    expectFoo2(undefined).toFoo();
    expectBar(undefined).toFoo();
    expectBar(undefined).toBar();

    expect(calls).toEqual(["foo", "foo2", "foo", "bar"]);
  });

  it("expect.extend should fall back to legacy behavior", () => {
    const calls: string[] = [];
    const legacyExpect = browserExpect.configure({});
    legacyExpect.extend({
      toFoo() {
        calls.push("foo");
        return { pass: true, message: () => "" };
      },
    });
    legacyExpect.extend({
      toFoo() {
        calls.push("foo2");
        return { pass: true, message: () => "" };
      },
    });
    legacyExpect.extend({
      toBar() {
        calls.push("bar");
        return { pass: true, message: () => "" };
      },
    });

    const legacyMatchers = legacyExpect(undefined) as unknown as {
      toBar(): void;
      toFoo(): void;
    };
    legacyMatchers.toFoo();
    legacyMatchers.toBar();

    expect(calls).toEqual(["foo2", "bar"]);
  });

  it("expect.extend should not override builtin matchers through legacy behavior", () => {
    let customCalls = 0;
    const legacyExpect = browserExpect.configure({});
    legacyExpect.extend({
      toBe() {
        customCalls++;
        return { pass: true, message: () => "" };
      },
    });

    expect(() => legacyExpect(1).toBe(2)).toThrow(/Expected: 2/);
    expect(customCalls).toBe(0);
  });

  it("expect.extend should not override Page matchers through returned instances", async () => {
    let customCalls = 0;
    const isolatedExpect = browserExpect.extend({});
    const extended = isolatedExpect.extend({
      toHaveTitle() {
        customCalls++;
        return { pass: true, message: () => "custom matcher ran" };
      },
    });
    const page = createPage();
    document.title = "Reserved Page matcher";

    await extended(page).toHaveTitle("Reserved Page matcher");
    expect(customCalls).toBe(0);
  });

  it("awaits thenable custom matcher results", async () => {
    const extended = browserExpect.extend({
      toBeThenable(received: unknown, expected: unknown) {
        return {
          then(
            resolve: (result: { pass: boolean; message: () => string }) => void
          ) {
            resolve({
              pass: received === expected,
              message: () => "values differ",
            });
          },
        } as Promise<{ pass: boolean; message: () => string }>;
      },
    });

    await extended("same").toBeThenable("same");
  });

  it("polls until success and reports the last failure on timeout", async () => {
    let value = 0;
    await browserExpect
      .poll(() => ++value, { timeout: 200, intervals: [0] })
      .toBe(3);

    await expect(
      browserExpect
        .poll(() => "waiting", { timeout: 20, intervals: [0] })
        .toBe("ready")
    ).rejects.toThrow(
      /Expected: "ready"[\s\S]*Received: "waiting"[\s\S]*Timeout 20ms exceeded/
    );
  });

  it("applies negation while polling", async () => {
    let value = 0;
    await browserExpect
      .poll(() => ++value, { timeout: 200, intervals: [0] })
      .not.toBeLessThan(3);
    expect(value).toBe(3);
  });

  it("does not retry a polling callback that throws", async () => {
    let attempts = 0;
    await expect(
      browserExpect
        .poll(() => {
          attempts++;
          throw new Error("predicate failed");
        })
        .toBe("ready")
    ).rejects.toThrow("predicate failed");
    expect(attempts).toBe(1);
  });

  it("retries toPass callbacks and times out with the last failure", async () => {
    let attempts = 0;
    await browserExpect(() => {
      browserExpect(++attempts).toBe(3);
    }).toPass({ timeout: 200, intervals: [0] });

    await expect(
      browserExpect(() => browserExpect("actual").toBe("expected")).toPass({
        timeout: 20,
        intervals: [0],
      })
    ).rejects.toThrow(
      /Expected: "expected"[\s\S]*Received: "actual"[\s\S]*Timeout 20ms exceeded/
    );
  });

  it("rejects soft assertions without a test failure owner", () => {
    expect(() => (browserExpect as unknown as { soft: unknown }).soft).toThrow(
      "Soft assertions require Playwright Test's failure-reporting context"
    );
    expect(() =>
      (
        browserExpect.configure as unknown as (options: {
          soft: boolean;
        }) => unknown
      )({ soft: true })
    ).toThrow(
      "Soft assertions require Playwright Test's failure-reporting context"
    );
    browserExpect.configure({ soft: false })(1).toBe(1);
  });

  it("matches Playwright toThrow stack formatting", () => {
    const thrown = new Error("boom");
    thrown.stack =
      "Error: boom\n    at thrower (example.js:10:2)\n    at caller (caller.js:20:3)";

    let message = "";
    try {
      browserExpect(() => {
        throw thrown;
      }).toThrow("other");
    } catch (error) {
      message = (error as Error).message;
    }

    expect(message).toBe(
      'expect(received).toThrow(expected)\n\nExpected substring: "other"\nReceived message:   "boom"\n\n      at thrower (example.js:10:2)\n      at caller (caller.js:20:3)'
    );
  });

  it("matches Playwright rejects.toThrow AggregateError formatting", async () => {
    const first = new Error("first");
    first.stack = "Error: first\n    at one (one.js:1:2)";
    const second = new TypeError("second");
    second.stack = "TypeError: second\n    at two (two.js:3:4)";
    const aggregate = new AggregateError([first, second], "many");
    aggregate.stack =
      "AggregateError: many\n    at aggregate (aggregate.js:5:6)";

    let message = "";
    try {
      await browserExpect(Promise.reject(aggregate)).rejects.toThrow("other");
    } catch (error) {
      message = (error as Error).message;
    }

    expect(message).toBe(
      'expect(received).rejects.toThrow(expected)\n\nExpected substring: "other"\nReceived message:   "many"\n  ● Test suite failed to run\n\n    AggregateError: many\n\n      at aggregate (aggregate.js:5:6)\n\n    Errors contained in AggregateError:\n     first\n\n          at one (one.js:1:2)\n\n     TypeError: second\n\n          at two (two.js:3:4)\n\n'
    );
  });
});

/**
 * The test runner's own document element carries attributes of its choosing;
 * the call log previews it, so only the element's shape is compared.
 */
function withoutHtmlAttributes(message: string): string {
  return message.replace(/<html\b[^>\n]*>…<\/html>/, "<html>…</html>");
}

describe("Page assertions", () => {
  // Contract coverage: this package has no snapshot files or test runner, so
  // the forms that need them reject.
  it("rejects the toMatchAriaSnapshot forms that need a snapshot file or a test runner", async () => {
    document.body.innerHTML = "<h1>Title</h1>";
    await expectSnapshotFileFormsToReject(createPage());
  });

  it("does not treat Page-shaped lookalikes as Pages", () => {
    let pageExpectCalled = false;
    let customMatcherCalled = false;
    const lookalike = {
      title: async () => "lookalike",
      url: () => "https://example.test/",
      _expect: async () => {
        pageExpectCalled = true;
        return { matches: true };
      },
    };
    const isolatedExpect = browserExpect.extend({});
    const extended = isolatedExpect.extend({
      toHaveTitle(received: unknown) {
        customMatcherCalled = true;
        return {
          pass: received === lookalike,
          message: () => "custom title",
        };
      },
    });
    const matchers = extended(lookalike) as unknown as Record<string, unknown>;

    expect(matchers.toHaveTitle).toBeTypeOf("function");
    (matchers.toHaveTitle as () => void)();
    expect(customMatcherCalled).toBe(true);
    expect(matchers.toHaveURL).toBeUndefined();
    expect(pageExpectCalled).toBe(false);
  });

  it("supports immediate and retried title assertions", async () => {
    const page = createPage();
    document.title = "Checkout";
    await browserExpect(page).toHaveTitle("Checkout");

    document.title = "Before";
    window.setTimeout(() => {
      document.title = "After";
    }, 25);
    await browserExpect(page).toHaveTitle("After", { timeout: 200 });
  });

  it("supports title regular expressions, ignoreCase, and negation", async () => {
    const page = createPage();
    document.title = "Checkout ready";
    await browserExpect(page).toHaveTitle(/READY$/i);
    await browserExpect(page).toHaveTitle("CHECKOUT READY", {
      ignoreCase: true,
    });
    await browserExpect(page).not.toHaveTitle("Sign in");
  });

  it("preserves RegExp flags without mutating caller state", async () => {
    const page = createPage();
    document.title = "xxFOO";

    await browserExpect(page).not.toHaveTitle(/foo/y, { ignoreCase: true });
    await browserExpect(page).not.toHaveTitle(/foo/i, { ignoreCase: false });

    const titlePattern = /FOO/g;
    titlePattern.lastIndex = 2;
    await browserExpect(page).toHaveTitle(titlePattern);
    expect(titlePattern.lastIndex).toBe(2);

    const original = page.url();
    const mixedCase = new URL(original);
    mixedCase.pathname = "/FOO";
    try {
      window.history.replaceState({}, "", mixedCase.href);
      await browserExpect(page).not.toHaveURL(/foo/i, { ignoreCase: false });

      const urlPattern = /FOO/g;
      urlPattern.lastIndex = 1;
      await browserExpect(page).toHaveURL(urlPattern);
      expect(urlPattern.lastIndex).toBe(1);
    } finally {
      window.history.replaceState({}, "", original);
    }
  });

  it("normalizes title strings but tests regular expressions against the raw title", async () => {
    const page = createPage();
    document.title = "  Hello\u200b \u00ad world  ";
    await browserExpect(page).toHaveTitle("Hello world");
    await browserExpect(page).toHaveTitle(/Hello\u200b \u00ad world/);

    const regexFailure = (await browserExpect(page)
      .toHaveTitle(/Hello world/, { timeout: 20 })
      .catch((error: Error) => error)) as Error;
    expect(regexFailure.message).toContain(
      "Expected pattern: /Hello world/\nReceived string:"
    );
    expect(regexFailure.message).toContain("Timeout: 20ms");
  });

  it("treats a zero timeout as an unlimited title assertion timeout", async () => {
    const page = createPage();
    document.title = "Before";
    window.setTimeout(() => {
      document.title = "After";
    }, 25);
    await browserExpect(page).toHaveTitle("After", { timeout: 0 });
  });

  it("reports title timeout, cancellation, custom messages, and failure details", async () => {
    const page = createPage();
    document.title = "Bye";
    const timeout = (await browserExpect(page)
      .toHaveTitle("Hello", { timeout: 20 })
      .catch((error: Error) => error)) as Error;
    expect(timeout.message).toContain(
      'expect(page).toHaveTitle(expected) failed\n\nExpected: "Hello"\nReceived: "Bye"\nTimeout:  20ms'
    );
    expect(timeout.message).toContain(
      '- Expect "toHaveTitle" with timeout 20ms'
    );

    // Contract coverage: the corpus aborts toHaveTitle only before it starts.
    const controller = new AbortController();
    const pending = browserExpect(page).toHaveTitle("Hello", {
      timeout: 200,
      signal: controller.signal,
    });
    window.setTimeout(() => controller.abort(new Error("stop it")), 10);
    const aborted = (await pending.catch((error: Error) => error)) as Error;
    // One attempt or more, depending on how much a busy machine fits in.
    expect(withoutHtmlAttributes(aborted.message)).toMatch(
      /^expect\(page\)\.toHaveTitle\(expected\) failed\n\nExpected: "Hello"\nReceived: "Bye"\n\nCall log:\n {2}- Expect "toHaveTitle" with timeout 200ms\n {4}(?:- |\d+ × )locator resolved to <html>…<\/html>\n {4,}- unexpected value "Bye"\n {2}- operation was aborted: stop it\n$/
    );

    // Contract coverage: the corpus never fails a negated page assertion.
    const negated = (await browserExpect(page)
      .not.toHaveTitle("Bye", { timeout: 20 })
      .catch((error: Error) => error)) as Error;
    expect(negated.message).toContain(
      '\nCall log:\n  - Expect "not toHaveTitle" with timeout 20ms\n'
    );

    const alreadyAborted = new AbortController();
    alreadyAborted.abort(new Error("already aborted"));
    const rejected = (await browserExpect(page)
      .toHaveTitle("Hello", { timeout: 200, signal: alreadyAborted.signal })
      .catch((error: Error) => error)) as Error;
    expect(rejected.message).toBe(
      "expect(page).toHaveTitle(expected) failed\n\n" +
        'Expected: "Hello"\n' +
        "Error: The assertion was aborted: already aborted\n"
    );

    const custom = (await browserExpect(page, "custom title")
      .toHaveTitle("Hello", { timeout: 20 })
      .catch((error: Error) => error)) as Error;
    expect(custom.message).toContain(
      "custom title\n\nexpect(page).toHaveTitle"
    );
    expect(custom.message).toContain(
      "\nCall log:\n  - custom title with timeout 20ms\n"
    );
  });

  it("fails an assertion the page's close interrupts with its last value, not a timeout", async () => {
    document.title = "Bye";
    const page = createPage();
    const pending = browserExpect(page)
      .toHaveTitle("Hello", { timeout: 60_000 })
      .catch((error: Error) => error);

    await page.close();
    const error = (await pending) as Error;

    expect(error.message).toContain(
      'expect(page).toHaveTitle(expected) failed\n\nExpected: "Hello"\nReceived: "Bye"'
    );
    expect(error.message).toContain(
      "- Target page, context or browser has been closed"
    );
    expect(error.message).not.toContain("Timeout:");
  });

  it("supports matching and retrying current-document URL forms", async () => {
    const page = createPage();
    const original = page.url();
    try {
      await browserExpect(page).toHaveURL(original);
      await browserExpect(page).toHaveURL(
        new RegExp(new URL(original).pathname)
      );
      await browserExpect(page).toHaveURL((url) => url.href === original);
      await browserExpect(page).not.toHaveURL("");
      const emptyString = (await browserExpect(page)
        .toHaveURL("", { timeout: 20 })
        .catch((error: Error) => error)) as Error;
      expect(emptyString.message).toContain(
        'Expected: ""\nReceived: ' +
          JSON.stringify(original) +
          "\nTimeout:  20ms"
      );

      const expected = `${original}#ready`;
      const waiting = browserExpect(page).toHaveURL(expected, { timeout: 200 });
      window.setTimeout(() => {
        window.history.pushState({}, "", expected);
      }, 25);
      await waiting;
    } finally {
      window.history.replaceState({}, "", original);
    }
  });

  // Every row was checked against pinned Playwright. Unlike `waitForURL`, a
  // string is no glob pattern: it is parsed as a URL and compared whole.
  it.each([
    ["/dashboard", "**/dashboard", false],
    ["/dashboard", "ORIGIN/*", false],
    ["/dashboard", "/dashboard", false],
    ["/?q={a}", "ORIGIN/?q={a}", true],
    ["/dashboard", "ORIGIN/other/../dashboard", true],
    ["/my%20page", "ORIGIN/my page", true],
  ])("at %s, toHaveURL(%j) matches: %s", async (path, url, matches) => {
    const page = createPage();
    const original = page.url();
    const { origin } = new URL(original);
    const expected = url.replace("ORIGIN", origin);
    try {
      window.history.replaceState({}, "", path);
      await (matches
        ? browserExpect(page).toHaveURL(expected)
        : browserExpect(page).not.toHaveURL(expected));
      await expect(
        matches
          ? browserExpect(page).not.toHaveURL(expected, { timeout: 20 })
          : browserExpect(page).toHaveURL(expected, { timeout: 20 })
      ).rejects.toThrow("toHaveURL(expected) failed");
    } finally {
      window.history.replaceState({}, "", original);
    }
  });

  it("reports the expected URL as it was compared, like pinned Playwright", async () => {
    const page = createPage();
    const { origin } = new URL(page.url());
    await expect(
      browserExpect(page).toHaveURL(`${origin}/a/../b c`, { timeout: 20 })
    ).rejects.toThrow(`Expected: "${origin}/b%20c"`);
  });

  it("supports URLPattern when the browser provides it and ignoreCase", async () => {
    const page = createPage();
    const original = page.url();
    try {
      await browserExpect(page).toHaveURL(original.toUpperCase(), {
        ignoreCase: true,
      });
      const URLPatternConstructor = (
        window as typeof window & {
          URLPattern?: new (init: { pathname: string }) => unknown;
        }
      ).URLPattern;
      if (URLPatternConstructor) {
        await browserExpect(page).toHaveURL(
          new URLPatternConstructor({
            pathname: new URL(original).pathname,
          }) as any
        );
      }
    } finally {
      window.history.replaceState({}, "", original);
    }
  });

  it("applies URL ignoreCase to predicates and URLPattern matching", async () => {
    const page = createPage();
    const original = page.url();
    const mixedCase = new URL(original);
    mixedCase.pathname = "/MiXeD-Case";
    try {
      window.history.replaceState({}, "", mixedCase.href);
      await browserExpect(page).toHaveURL(
        (url) => url.pathname === "/mixed-case",
        { ignoreCase: true }
      );

      const URLPatternConstructor = (
        window as typeof window & {
          URLPattern?: new (init: { pathname: string }) => unknown;
        }
      ).URLPattern;
      if (URLPatternConstructor) {
        await browserExpect(page).toHaveURL(
          new URLPatternConstructor({ pathname: "/mixed-case" }) as any,
          { ignoreCase: true }
        );
      }
    } finally {
      window.history.replaceState({}, "", original);
    }
  });

  it("supports URL negation and reports timeout, cancellation, and custom messages", async () => {
    const page = createPage();
    const original = page.url();
    try {
      await browserExpect(page).not.toHaveURL(`${original}#other`);
      const timeout = (await browserExpect(page)
        .toHaveURL(`${original}#missing`, { timeout: 20 })
        .catch((error: Error) => error)) as Error;
      expect(timeout.message).toContain(
        `expect(page).toHaveURL(expected) failed\n\nExpected: ${JSON.stringify(`${original}#missing`)}\nReceived: ${JSON.stringify(original)}\nTimeout:  20ms`
      );

      const controller = new AbortController();
      const pending = browserExpect(page).toHaveURL(`${original}#missing`, {
        timeout: 200,
        signal: controller.signal,
      });
      window.setTimeout(() => controller.abort("stop it"), 10);
      const aborted = (await pending.catch((error: Error) => error)) as Error;
      expect(aborted.message).toContain(
        `Expected: ${JSON.stringify(`${original}#missing`)}\nReceived: ${JSON.stringify(original)}\n\nCall log:\n`
      );
      expect(aborted.message).toMatch(
        /\n {2}- operation was aborted: stop it\n$/
      );

      const custom = (await browserExpect(page, "custom URL")
        .toHaveURL(`${original}#missing`, { timeout: 20 })
        .catch((error: Error) => error)) as Error;
      expect(custom.message).toContain("custom URL\n\nexpect(page).toHaveURL");
    } finally {
      window.history.replaceState({}, "", original);
    }
  });

  it("matches pinned predicate timeout and abort formatting", async () => {
    const page = createPage();
    const original = page.url();

    const timeout = (await browserExpect(page)
      .toHaveURL(() => false, { timeout: 20 })
      .catch((error: Error) => error)) as Error;
    expect(timeout.message).toBe(
      "expect(page).toHaveURL(expected) failed\n\n" +
        "Expected: predicate to succeed\n" +
        `Received: ${JSON.stringify(original)}\n` +
        "Timeout:  20ms\n"
    );
    // Contract coverage: pinned toHaveURL.ts `toHaveURLWithPredicate` returns
    // no call log or ARIA snapshot.
    const predicateResult = (timeout as Error & { matcherResult: object })
      .matcherResult;
    expect(predicateResult).toMatchObject({ timeout: 20 });
    expect(predicateResult).not.toHaveProperty("log");
    expect(predicateResult).not.toHaveProperty("ariaSnapshot");

    const controller = new AbortController();
    const pending = browserExpect(page).toHaveURL(() => false, {
      timeout: 200,
      signal: controller.signal,
    });
    window.setTimeout(() => controller.abort("stop it"), 10);
    const aborted = (await pending.catch((error: Error) => error)) as Error;
    expect(aborted.message).toBe(
      "expect(page).toHaveURL(expected) failed\n\n" +
        "Expected: predicate to succeed\n" +
        "Error: The assertion was aborted: stop it\n"
    );

    const URLPatternConstructor = (
      window as typeof window & {
        URLPattern?: new (init: { pathname: string }) => unknown;
      }
    ).URLPattern;
    if (URLPatternConstructor) {
      const patternFailure = (await browserExpect(page)
        .toHaveURL(
          new URLPatternConstructor({ pathname: "/__missing__" }) as any,
          { timeout: 20 }
        )
        .catch((error: Error) => error)) as Error;
      expect(patternFailure.message).toBe(
        "expect(page).toHaveURL(expected) failed\n\n" +
          "Expected: predicate to succeed\n" +
          `Received: ${JSON.stringify(original)}\n` +
          "Timeout:  20ms\n"
      );
    }
  });

  // Pinned `toHaveURLWithPredicate` waits through the client's `waitForURL`,
  // which reads a timeout that is not a number as the navigation default.
  it("waits for a URL predicate with the navigation default for a non-number timeout", async () => {
    const page = createPage({ navigationTimeout: 0 });
    // The URL changes after expect's own default would have expired.
    const assert = browserExpect.configure({ timeout: 20 });
    const original = location.href;
    const timer = window.setTimeout(
      () => history.replaceState(null, "", "#predicate-default"),
      100
    );
    try {
      await assert(page).toHaveURL((url) => url.hash === "#predicate-default", {
        timeout: "5" as unknown as number,
      });
    } finally {
      window.clearTimeout(timer);
      history.replaceState(null, "", original);
    }
  });

  it("matches pinned invalid-value and regular-expression failure formatting", async () => {
    const page = createPage();
    const invalid = (await browserExpect(page)
      .toHaveURL({} as any)
      .catch((error: Error) => error)) as Error;
    expect(invalid.message).toBe(
      "expect(page).toHaveURL(expected) failed\n\n" +
        "Error: expected value must be a string or regular expression\n" +
        "Expected has type:  object\n" +
        "Expected has value: {}\n"
    );

    document.title = "Bye";
    const regexFailure = (await browserExpect(page)
      .toHaveTitle(/Hello/, { timeout: 20 })
      .catch((error: Error) => error)) as Error;
    const message = withoutHtmlAttributes(regexFailure.message);
    expect(message).toContain(
      "expect(page).toHaveTitle(expected) failed\n\n" +
        "Expected pattern: /Hello/\n" +
        'Received string:  "Bye"\n' +
        "Timeout: 20ms\n\n" +
        "Call log:\n" +
        '  - Expect "toHaveTitle" with timeout 20ms\n'
    );
    expect(message).toMatch(
      /\n {4}(?:- |\d+ × )locator resolved to <html>…<\/html>\n {4,}- unexpected value "Bye"\n$/
    );
    // Contract coverage: the corpus checks a page matcher's `ariaSnapshot`
    // only. Pinned toMatchText.ts also returns its call log and timeout.
    expect(
      (regexFailure as Error & { matcherResult: object }).matcherResult
    ).toMatchObject({
      actual: "Bye",
      timeout: 20,
      log: expect.arrayContaining([
        '  - Expect "toHaveTitle" with timeout 20ms',
      ]),
    });
  });

  it("types Page matchers only for Page values", () => {
    const page = createPage();
    const pageMatchers = browserExpect(page);
    const assertPageMatchers = (value: {
      toHaveTitle(expected: string | RegExp): Promise<void>;
      toHaveURL(
        expected: string | RegExp | ((url: URL) => boolean)
      ): Promise<void>;
    }) => value;
    assertPageMatchers(pageMatchers);

    const genericMatchers = browserExpect("title");
    const locatorMatchers = browserExpect(page.locator("body"));
    type GenericMatchers = typeof genericMatchers;
    type LocatorMatchers = typeof locatorMatchers;
    // @ts-expect-error Page assertions are not generic value matchers.
    type GenericPageTitle = GenericMatchers["toHaveTitle"];
    // @ts-expect-error Page assertions are not Locator matchers.
    type LocatorPageURL = LocatorMatchers["toHaveURL"];
    void page;
    void pageMatchers;
    void genericMatchers;
    void locatorMatchers;
    void (undefined as unknown as GenericPageTitle);
    void (undefined as unknown as LocatorPageURL);
  });
});
