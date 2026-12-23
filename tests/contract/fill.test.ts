/* eslint-disable @typescript-eslint/no-explicit-any -- intentional casts to test runtime validation */
import { afterEach, describe, expect, it } from "vitest";
import { server } from "vitest/browser";

import { createPage } from "../../src/index";
import { closedShadow } from "./closedShadow";

describe("Locator.fill", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  // Upstream FI-025 also fills inside the iframe, beyond the single-document boundary.
  it("moves focus from an iframe to the editable host before filling", async () => {
    document.body.innerHTML = "<div contenteditable></div><iframe></iframe>";
    const page = createPage();
    await page.focus("iframe");
    await page.fill("div", "some value");
    const host = document.querySelector("div");
    expect(document.activeElement).toBe(host);
    expect(host?.textContent).toBe("some value");
  });

  it("focuses the editing host when filling a paragraph inside it", async () => {
    document.body.innerHTML = "<div contenteditable><p>old</p></div>";
    await createPage().locator("p").fill("new");
    expect(document.activeElement).toBe(document.querySelector("div"));
    expect(document.querySelector("p")?.textContent).toBe("new");
  });

  it("fills text in one input event", async () => {
    document.body.innerHTML = '<input id="input" />';
    const page = createPage();
    const input = document.querySelector("#input") as HTMLInputElement;
    const values: string[] = [];
    input.addEventListener("input", () => values.push(input.value));

    await page.fill("#input", "ab");

    expect(values).toEqual(["ab"]);
  });

  it("fills text inputs, textareas, and contenteditables through InjectedScript", async () => {
    document.body.innerHTML = `
      <input id="input" type="text" value="old" />
      <textarea id="textarea">old</textarea>
      <div id="editable" contenteditable>old</div>
    `;
    const page = createPage();
    const inputEvents: string[] = [];
    for (const element of document.querySelectorAll("input, textarea, div"))
      element.addEventListener("input", () => inputEvents.push(element.id));

    await page.locator("#input").fill("new input");
    await page.locator("#textarea").fill("new textarea");
    await page.locator("#editable").fill("new editable");

    expect((document.querySelector("#input") as HTMLInputElement).value).toBe(
      "new input"
    );
    expect(
      (document.querySelector("#textarea") as HTMLTextAreaElement).value
    ).toBe("new textarea");
    expect(document.querySelector("#editable")!.textContent).toBe(
      "new editable"
    );
    expect(inputEvents).toEqual(["input", "textarea", "editable"]);
  });

  // Playwright answers needsinput with Keyboard.insertText, so a rich-text
  // editor that owns its DOM cancels beforeinput and inserts the text into
  // the range the event names.
  it("lets an editor that cancels beforeinput insert into its target range", async () => {
    document.body.innerHTML = '<div id="editor" contenteditable>old</div>';
    const page = createPage();
    const editor = document.querySelector("#editor") as HTMLElement;
    const events: string[] = [];
    editor.addEventListener("beforeinput", (event) => {
      event.preventDefault();
      events.push(`${event.type}:${event.inputType}:${event.data}`);
      const [target] = event.getTargetRanges();
      const range = document.createRange();
      range.setStart(target.startContainer, target.startOffset);
      range.setEnd(target.endContainer, target.endOffset);
      range.deleteContents();
      range.insertNode(document.createTextNode(event.data!));
    });
    for (const type of ["textInput", "input"])
      editor.addEventListener(type, () => events.push(type));

    await page.locator("#editor").fill("new");

    expect(editor.textContent).toBe("new");
    expect(events).toEqual(["beforeinput:insertText:new"]);
  });

  it("fills number inputs through the pinned needsinput path", async () => {
    document.body.innerHTML = '<input id="number" type="number" value="123" />';
    const page = createPage();
    const number = document.querySelector("#number") as HTMLInputElement;
    const events: string[] = [];
    for (const type of ["input", "change"])
      number.addEventListener(type, () => events.push(type));

    await page.fill("#number", "42");
    expect(number.value).toBe("42");
    await page.fill("#number", "-10e5");
    expect(number.value).toBe("-10e5");
    await page.fill("#number", "");

    expect(number.value).toBe("");
    expect(events).toEqual(["input", "input", "input"]);
  });

  it("fills, replaces, and clears email inputs without using selection APIs", async () => {
    document.body.innerHTML =
      '<input id="email" type="email" value="before@example.test" />';
    const page = createPage();
    const email = document.querySelector("#email") as HTMLInputElement;
    const events: string[] = [];
    email.addEventListener("input", () => events.push(email.value));

    await page.fill("#email", "first@example.test");
    await page.locator("#email").fill("second@example.test");
    await page.fill("#email", "");

    expect(email.value).toBe("");
    expect(events).toEqual(["first@example.test", "second@example.test", ""]);
  });

  it("uses InjectedScript input-type validation and editability checks for fill", async () => {
    document.body.innerHTML = `
      <input id="checkbox" type="checkbox" />
      <input id="disabled" disabled />
      <input id="readonly" readonly value="before" />
    `;
    const page = createPage();

    await expect(
      page.locator("#checkbox").fill("x", { timeout: 200 })
    ).rejects.toThrow(/cannot be filled/);
    await expect(
      page.locator("#disabled").fill("x", { timeout: 200 })
    ).rejects.toThrow(/not enabled/);
    await expect(
      page.locator("#readonly").fill("x", { timeout: 200 })
    ).rejects.toThrow(/not editable/);
    expect(
      (document.querySelector("#readonly") as HTMLInputElement).value
    ).toBe("before");
  });

  it.each([
    ["wrapping", '<label>Caption<input value="old"></label>'],
    [
      "linked",
      '<label for="control">Caption</label><input id="control" value="old">',
    ],
  ])("fills a %s label's control", async (_kind, markup) => {
    document.body.innerHTML = markup;
    const page = createPage();
    const label = page.locator("label");

    await label.fill("new value");
    expect(document.querySelector("input")?.value).toBe("new value");
    expect(document.querySelector("label")?.textContent).toBe("Caption");

    await label.fill("");
    expect(document.querySelector("input")?.value).toBe("");
    expect(document.querySelector("label")?.textContent).toBe("Caption");
  });

  // Contract coverage: no corpus spec leaves the field after filling it. A
  // browser fires change only for text it edited itself.
  it.each([
    ["text", "<input id=field value=old>", "new"],
    ["textarea", "<textarea id=field>old</textarea>", "new"],
    ["email", "<input id=field type=email value=old>", "a@example.test"],
    ["number", "<input id=field type=number value=7>", "42"],
    ["emptied text", "<input id=field value=old>", ""],
    ["emptied number", "<input id=field type=number value=7>", ""],
  ])(
    "fires change when a filled %s field loses focus",
    async (_, html, text) => {
      document.body.innerHTML = `${html}<button>next</button>`;
      const page = createPage();
      const field = document.querySelector("#field") as HTMLInputElement;
      const events: string[] = [];
      for (const type of ["input", "change"])
        field.addEventListener(type, () =>
          events.push(`${type}:${field.value}`)
        );

      await page.locator("#field").fill(text);
      await page.locator("button").click();

      expect(events).toEqual([`input:${text}`, `change:${text}`]);
    }
  );

  it.each([
    ["maxlength", "<input id=field maxlength=3>", "abcdef", "abc"],
    [
      "a textarea's maxlength",
      "<textarea id=field maxlength=3>old</textarea>",
      "abcdef",
      "abc",
    ],
    ["one line", "<input id=field>", "a\nb", "a b"],
  ])("fills no more than %s allows", async (_, html, text, expected) => {
    document.body.innerHTML = html;
    const page = createPage();

    await page.locator("#field").fill(text);

    expect(document.querySelector<HTMLInputElement>("#field")!.value).toBe(
      expected
    );
  });

  it("fills nothing into an input whose page cancels the beforeinput", async () => {
    document.body.innerHTML = "<input id=digits value=7>";
    const page = createPage();
    const input = document.querySelector("#digits") as HTMLInputElement;
    input.addEventListener("beforeinput", (event) => {
      if (/\D/.test(event.data ?? "")) event.preventDefault();
    });

    await page.locator("#digits").fill("abc");
    expect(input.value).toBe("7");
    await page.locator("#digits").fill("12");
    expect(input.value).toBe("12");
  });

  // Chromium and WebKit take seconds to insert this many lines, one input
  // event or two for each, and freeze the page meanwhile.
  it.each([
    ["the whole text", "", undefined],
    ["as much as maxlength allows", "maxlength=40", 40],
  ])("fills %s of 2,000 lines in one edit", async (_, attribute, length) => {
    document.body.innerHTML = `<textarea ${attribute}>old</textarea><button>`;
    const area = document.querySelector("textarea")!;
    const events: string[] = [];
    for (const type of ["beforeinput", "input", "change"])
      area.addEventListener(type, () => events.push(type));
    const text = Array.from({ length: 2000 }, (_, i) => `line ${i}`).join("\n");

    await createPage().locator("textarea").fill(text);
    document.querySelector("button")!.focus();

    expect(area.value).toBe(text.slice(0, length));
    expect(events).toEqual(["beforeinput", "input", "change"]);
  });

  it("keeps the old value when the page cancels the text input of a long text", async () => {
    document.body.innerHTML = "<textarea>old</textarea>";
    const area = document.querySelector("textarea")!;
    area.addEventListener("textInput", (event) => event.preventDefault());

    await createPage().locator("textarea").fill("line\n".repeat(200));

    expect(area.value).toBe("old");
  });

  // page-fill.spec.ts's "should throw nice error without injected script stack
  // when element is not an <input>" covers the Page form upstream.
  it("reports an injected rejection under its own member name", async () => {
    document.body.innerHTML = `<select><option>value1</option></select>`;
    const page = createPage();

    await expect(page.locator("select").fill("")).rejects.toThrow(
      "locator.fill: Error: Element is not an <input>, <textarea> or [contenteditable] element\nCall log:"
    );
  });

  // page-fill.spec.ts's "should throw if passed a non-string value" covers this
  // upstream, but its setup navigates away from the fixture document.
  it("rejects a non-string value like the pinned protocol validation", async () => {
    document.body.innerHTML = '<input id="input" value="before" />';
    const page = createPage();

    await expect(page.locator("#input").fill(123 as any)).rejects.toThrow(
      "value: expected string, got number"
    );
    expect((document.querySelector("#input") as HTMLInputElement).value).toBe(
      "before"
    );
  });

  // Pinned dom.ts `_fill` runs `checkElementStates` only when `force` is
  // unset. The date input keeps the assertion on InjectedScript's direct
  // set-value path, which completes without any keyboard input of its own.
  it("skips the visible, enabled and editable wait with force", async () => {
    document.body.innerHTML = `
      <input id="hidden" type="date" style="display:none" />
      <input id="disabled" type="date" disabled />
      <input id="readonly" type="date" readonly />
    `;
    const page = createPage();

    for (const id of ["#hidden", "#disabled", "#readonly"]) {
      await expect(
        page.locator(id).fill("2020-01-01", { timeout: 20 }),
        id
      ).rejects.toThrow(/Timeout 20ms exceeded/);
      await page.locator(id).fill("2020-01-01", { force: true });
      expect(document.querySelector<HTMLInputElement>(id)!.value, id).toBe(
        "2020-01-01"
      );
    }
  });

  // Pinned `force` skips only the state wait: InjectedScript still decides
  // whether the element can be filled at all.
  it("keeps the InjectedScript input-type check under force", async () => {
    document.body.innerHTML = `
      <input id="checkbox" type="checkbox" style="display:none" />
      <select id="select" style="display:none"><option>one</option></select>
    `;
    const page = createPage();

    await expect(
      page.locator("#checkbox").fill("x", { force: true })
    ).rejects.toThrow('Input of type "checkbox" cannot be filled');
    const error = await page
      .locator("#select")
      .fill("x", { force: true })
      .then(
        () => undefined,
        (error: Error) => error
      );
    expect(error?.message).toContain(
      "locator.fill: Error: Element is not an <input>, <textarea> or [contenteditable] element"
    );
    // Pinned dom.ts logs the state wait only when the action is not forced.
    expect(error?.message).toContain("- attempting fill action");
    expect(error?.message).not.toContain(
      "waiting for element to be visible, enabled and editable"
    );
  });

  it.each([
    ["number", "42", "42"],
    ["email", "a@example.test", "a@example.test"],
    ["date", "2020-01-01", "2020-01-01"],
    ["time", "13:15", "13:15"],
    ["range", "20", "20"],
    ["color", "#FF0000", "#ff0000"],
  ])(
    "fills a %s input past a page-defined value setter",
    async (type, value, expected) => {
      // React tracks a controlled input's value with its own setter on the
      // element and reports a change only for a value that setter has not
      // recorded. Playwright writes the value from an isolated world, which
      // that setter never sees.
      document.body.innerHTML = `<input id="input" type="${type}" />`;
      const page = createPage();
      const input = document.querySelector("#input") as HTMLInputElement;
      const native = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
      )!;
      let recorded = input.value;
      const tracker: PropertyDescriptor = {
        configurable: true,
        enumerable: false,
        get(this: HTMLInputElement) {
          return native.get!.call(this);
        },
        set(this: HTMLInputElement, next: string) {
          recorded = String(next);
          native.set!.call(this, next);
        },
      };
      Object.defineProperty(input, "value", tracker);
      const changes: string[] = [];
      input.addEventListener("input", () => {
        if (input.value === recorded) return;
        recorded = input.value;
        changes.push(input.value);
      });

      await page.locator("#input").fill(value);

      expect(changes).toEqual([expected]);
      expect(Object.getOwnPropertyDescriptor(input, "value")).toEqual(tracker);
    }
  );

  it.each([
    // Only Chromium keeps the caret after text a focus handler writes; Playwright
    // fills "hello" in Firefox and WebKit too.
    [
      "text",
      "focused",
      "hello",
      server.browser === "chromium" ? "focusedhello" : "hello",
    ],
    ["date", "2019-01-01", "2020-01-01", "2020-01-01"],
  ])(
    "keeps a page-defined value setter for a %s input's focus handler",
    async (type, focusedValue, value, expected) => {
      // Playwright only writes fill's own value from its isolated world: a
      // focus handler's write goes through React's tracker, so only the filled
      // result is a change.
      document.body.innerHTML = `<input id="input" type="${type}" />`;
      const page = createPage();
      const input = document.querySelector("#input") as HTMLInputElement;
      const native = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
      )!;
      let recorded = input.value;
      Object.defineProperty(input, "value", {
        configurable: true,
        get(this: HTMLInputElement) {
          return native.get!.call(this);
        },
        set(this: HTMLInputElement, next: string) {
          recorded = String(next);
          native.set!.call(this, next);
        },
      });
      const changes: string[] = [];
      input.addEventListener("input", () => {
        if (input.value === recorded) return;
        recorded = input.value;
        changes.push(input.value);
      });
      input.addEventListener("focus", () => {
        input.value = focusedValue;
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });

      await page.locator("#input").fill(value);

      expect(changes).toEqual([expected]);
    }
  );

  it("retries disabled actions until the state becomes actionable", async () => {
    document.body.innerHTML = `
      <input id="input" disabled />
    `;
    const page = createPage();

    window.setTimeout(() => {
      (document.querySelector("#input") as HTMLInputElement).disabled = false;
    }, 25);

    await page.locator("#input").fill("ready");

    expect((document.querySelector("#input") as HTMLInputElement).value).toBe(
      "ready"
    );
  });

  it("fills an input inside a closed shadow root", async () => {
    const { roots } = await closedShadow("<input id=field>");
    const page = createPage();
    const field = roots[0].querySelector("input")!;
    const inputs: EventTarget[] = [];
    field.addEventListener("input", (event) => inputs.push(event.target!));

    await page.locator("closed=field").fill("ab");

    expect(field.value).toBe("ab");
    expect(inputs).toEqual([field]);
  });
});

describe("Page.fill", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("delegates the browser-feasible action without recursive dispatch", async () => {
    document.body.innerHTML = `<input id=input />`;
    const page = createPage();

    await page.fill("#input", "a");

    expect((document.querySelector("#input") as HTMLInputElement).value).toBe(
      "a"
    );
  });

  it("forwards force to the shared fill path", async () => {
    document.body.innerHTML = '<input id=input type=date style="display:none">';
    const page = createPage();

    await page.fill("#input", "2020-01-01", { force: true });

    expect((document.querySelector("#input") as HTMLInputElement).value).toBe(
      "2020-01-01"
    );
  });
});
