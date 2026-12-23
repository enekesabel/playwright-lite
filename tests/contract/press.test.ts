/* eslint-disable @typescript-eslint/no-explicit-any -- intentional casts to test runtime validation */
import { describe, expect, it } from "vitest";
import { server } from "vitest/browser";

import { createPage } from "../../src/index";
import { closedShadow } from "./closedShadow";

describe("Locator.press", () => {
  it("press accepts the delay option", async () => {
    document.body.innerHTML = '<input type="text" />';
    const page = createPage();
    await page.locator("input").press("a", { delay: 1 });
    expect(document.querySelector<HTMLInputElement>("input")!.value).toBe("a");
  });

  it("releases pressed keys when an abort interrupts the press delay", async () => {
    document.body.innerHTML = '<input type="text" />';
    const page = createPage();
    const input = document.querySelector("input") as HTMLInputElement;
    const keydowns: {
      key: string;
      repeat: boolean;
      shiftKey: boolean;
    }[] = [];
    input.addEventListener("keydown", (event) =>
      keydowns.push({
        key: event.key,
        repeat: event.repeat,
        shiftKey: event.shiftKey,
      })
    );
    const reason = new Error("stop");
    const controller = new AbortController();
    window.setTimeout(() => controller.abort(reason), 50);

    const started = Date.now();
    const error = await page
      .locator("input")
      .press("Shift+a", {
        delay: 500,
        signal: controller.signal,
        timeout: 0,
      } as any)
      .then(
        () => undefined,
        (error) => error
      );
    const elapsed = Date.now() - started;

    expect(error?.name).toBe("AbortError");
    expect(error.message).toMatch(/^locator\.press: stop\nCall log:/);
    expect(error.cause).toBe(reason);
    expect(elapsed).toBeLessThan(300);

    expect(keydowns).toEqual([
      { key: "Shift", repeat: false, shiftKey: true },
      { key: "a", repeat: false, shiftKey: true },
    ]);

    const typed = input.value;
    await page.locator("input").press("a");
    expect(keydowns.at(-1)).toEqual({
      key: "a",
      repeat: false,
      shiftKey: false,
    });
    expect(input.value).toBe(`${typed}a`);

    await expect(
      page.locator("input").press("Shift+a", { delay: 500, timeout: 50 } as any)
    ).rejects.toThrow("Timeout 50ms exceeded");
    await page.locator("input").press("a");
    expect(keydowns.at(-1)).toEqual({
      key: "a",
      repeat: false,
      shiftKey: false,
    });
  });

  it("presses text, Enter, modifiers, and Space with Playwright-like key details", async () => {
    document.body.innerHTML = `
      <form><input id="input" type="text" /></form>
      <textarea id="textarea"></textarea>
      <button id="button" type="button">activate</button>
    `;
    const page = createPage();
    const form = document.querySelector("form")!;
    let submitted = 0;
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      submitted++;
    });
    const events: Array<{
      code: string;
      ctrlKey: boolean;
      key: string;
      shiftKey: boolean;
      type: string;
    }> = [];
    for (const type of ["keydown", "keyup"])
      document.querySelector("#input")!.addEventListener(type, (event) => {
        const key = event as KeyboardEvent;
        events.push({
          code: key.code,
          ctrlKey: key.ctrlKey,
          key: key.key,
          shiftKey: key.shiftKey,
          type: key.type,
        });
      });
    let activations = 0;
    document
      .querySelector("#button")!
      .addEventListener("click", () => activations++);

    await page.locator("#input").press("h");
    await page.locator("#input").press("Shift+i");
    await page.locator("#input").press("Control+Shift+1");
    await page.locator("#input").press("Control+a");
    await page.locator("#input").press("Enter");
    await page.locator("#textarea").press("Enter");
    await page.locator("#button").press("Space");

    expect((document.querySelector("#input") as HTMLInputElement).value).toBe(
      "hi"
    );
    expect(
      (document.querySelector("#input") as HTMLInputElement).selectionStart
    ).toBe(0);
    expect(
      (document.querySelector("#input") as HTMLInputElement).selectionEnd
    ).toBe(2);
    expect(submitted).toBe(1);
    expect(activations).toBe(1);
    expect(
      (document.querySelector("#textarea") as HTMLTextAreaElement).value
    ).toBe("\n");
    expect(events).toContainEqual({
      code: "Digit1",
      ctrlKey: true,
      key: "1",
      shiftKey: true,
      type: "keydown",
    });
    expect(events).toContainEqual({
      code: "ControlLeft",
      ctrlKey: true,
      key: "Control",
      shiftKey: false,
      type: "keydown",
    });
    expect(events).toContainEqual({
      code: "ShiftLeft",
      ctrlKey: true,
      key: "Shift",
      shiftKey: false,
      type: "keyup",
    });
    expect(events).toContainEqual({
      code: "ControlLeft",
      ctrlKey: false,
      key: "Control",
      shiftKey: false,
      type: "keyup",
    });
    await expect(page.locator("#input").press("NotARealKey")).rejects.toThrow(
      'Unknown key: "NotARealKey"'
    );
    await page.locator("#input").press("ArrowLeft");
  });

  it("keeps final modifiers active for keydown and removes them before keyup", async () => {
    document.body.innerHTML = "<input />";
    const page = createPage();
    const events: Array<{
      key: string;
      ctrlKey: boolean;
      shiftKey: boolean;
      type: string;
    }> = [];
    const input = document.querySelector("input")!;
    for (const type of ["keydown", "keyup"])
      input.addEventListener(type, (event) => {
        const key = event as KeyboardEvent;
        events.push({
          key: key.key,
          ctrlKey: key.ctrlKey,
          shiftKey: key.shiftKey,
          type: key.type,
        });
      });

    await page.locator("input").press("Shift");
    await page.locator("input").press("Control+Shift");

    expect(events).toEqual([
      { key: "Shift", ctrlKey: false, shiftKey: true, type: "keydown" },
      { key: "Shift", ctrlKey: false, shiftKey: false, type: "keyup" },
      { key: "Control", ctrlKey: true, shiftKey: false, type: "keydown" },
      { key: "Shift", ctrlKey: true, shiftKey: true, type: "keydown" },
      { key: "Shift", ctrlKey: true, shiftKey: false, type: "keyup" },
      { key: "Control", ctrlKey: false, shiftKey: false, type: "keyup" },
    ]);
  });

  it("applies selection on keydown and Space activation on keyup", async () => {
    document.body.innerHTML = '<input value="abc" /><button>go</button>';
    const page = createPage();
    const input = document.querySelector("input") as HTMLInputElement;
    const button = document.querySelector("button")!;
    input.setSelectionRange(3, 3);
    let selectionAtKeyup: [number | null, number | null] | undefined;
    let clicksAtKeyup = -1;
    let clicks = 0;
    input.addEventListener("keyup", () => {
      selectionAtKeyup = [input.selectionStart, input.selectionEnd];
    });
    button.addEventListener("keyup", () => (clicksAtKeyup = clicks));
    button.addEventListener("click", () => clicks++);

    await page.locator("input").press("Control+a");
    await page.locator("button").press("Space");

    expect(selectionAtKeyup).toEqual([0, 3]);
    expect(clicksAtKeyup).toBe(0);
    expect(clicks).toBe(1);
  });

  it("applies Enter defaults only for supported controls", async () => {
    document.body.innerHTML = `
      <form>
        <input id=text type=text />
        <button id=button type=button>button</button>
        <input id=submit type=submit value=submit />
        <input id=checkbox type=checkbox />
        <input id=radio type=radio name=choice />
      </form>
    `;
    const page = createPage();
    const form = document.querySelector("form")!;
    let submissions = 0;
    let buttonClicks = 0;
    let submitClicks = 0;
    let checkboxClicks = 0;
    let radioClicks = 0;
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      submissions++;
    });
    document
      .querySelector("#button")!
      .addEventListener("click", () => buttonClicks++);
    document
      .querySelector("#submit")!
      .addEventListener("click", () => submitClicks++);
    document
      .querySelector("#checkbox")!
      .addEventListener("click", () => checkboxClicks++);
    document
      .querySelector("#radio")!
      .addEventListener("click", () => radioClicks++);

    await page.locator("#button").press("Enter");
    await page.locator("#submit").press("Enter");
    await page.locator("#text").press("Enter");
    await page.locator("#checkbox").press("Enter");
    await page.locator("#radio").press("Enter");

    expect(buttonClicks).toBe(1);
    // Itself, and once for each other field, which the button submits.
    expect(submitClicks).toBe(4);
    expect(submissions).toBe(4);
    expect(checkboxClicks).toBe(0);
    expect(radioClicks).toBe(0);
    expect(
      (document.querySelector("#checkbox") as HTMLInputElement).checked
    ).toBe(false);
    expect((document.querySelector("#radio") as HTMLInputElement).checked).toBe(
      false
    );
  });

  // The markup is that of Playwright in the same browser.
  it.each([
    [
      "Enter",
      server.browser === "firefox"
        ? "<div>a</div><div>b</div>"
        : "a<div>b</div>",
      ["insertParagraph"],
      "a\nb",
    ],
    ["Shift+Enter", "a<br>b", ["insertLineBreak"], "a\nb"],
    ["Control+Enter", "ab", [], "ab"],
    ["Alt+Enter", "ab", [], "ab"],
  ])(
    "breaks a line of text only where %s does",
    async (key, html, edits, text) => {
      document.body.innerHTML =
        "<div id=box contenteditable></div><textarea id=area></textarea>";
      const page = createPage();
      const breaks: Record<string, string[]> = { beforeinput: [], input: [] };
      for (const [type, inputTypes] of Object.entries(breaks))
        document.querySelector("#box")!.addEventListener(type, (event) => {
          const { inputType } = event as InputEvent;
          if (inputType !== "insertText") inputTypes.push(inputType);
        });

      for (const id of ["#box", "#area"])
        for (const each of ["a", key, "b"]) await page.locator(id).press(each);

      expect(document.querySelector("#box")!.innerHTML).toBe(html);
      expect(breaks).toEqual({ beforeinput: edits, input: edits });
      expect(document.querySelector("textarea")!.value).toBe(text);
    }
  );

  // Contract coverage: no corpus spec submits a form with Enter through its
  // button. The expected submissions are those of Playwright on Chromium.
  it.each([
    [
      "the first submit button",
      "<button name=b value=1>1</button><button name=b value=2>2</button>",
      "q=v&b=1",
    ],
    ["an image button", "<input type=image name=i>", "q=v&i.x=0&i.y=0"],
    [
      "a button hidden from view",
      "<button name=b value=1 hidden>1</button>",
      "q=v&b=1",
    ],
    [
      "no disabled button",
      "<button disabled>1</button><button>2</button>",
      undefined,
    ],
    [
      "the form itself without a submit button",
      "<button type=button>1</button><input type=checkbox name=c>",
      "q=v",
    ],
    [
      "no form with two text fields and no button",
      "<input name=r type=number>",
      undefined,
    ],
  ])("submits a form on Enter through %s", async (_, controls, expected) => {
    document.body.innerHTML = `<form><input id=field name=q value=v>${controls}</form>`;
    const page = createPage();
    const form = document.querySelector("form")!;
    const submissions: string[] = [];
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const data = new FormData(form, event.submitter);
      submissions.push(
        Array.from(data, ([name, value]) => `${name}=${value as string}`).join(
          "&"
        )
      );
    });

    await page.locator("#field").press("Enter");

    expect(submissions).toEqual(expected === undefined ? [] : [expected]);
  });

  it.each([
    "<input id=field type=number>",
    "<input id=field type=date>",
    "<input id=field type=checkbox>",
    "<input id=field type=radio>",
    "<select id=field><option>1</select>",
  ])("clicks the form's submit button on Enter in %s", async (field) => {
    document.body.innerHTML = `<form>${field}<button>go</button></form>`;
    const page = createPage();
    const events: string[] = [];
    for (const type of ["click", "submit"])
      document.querySelector("form")!.addEventListener(type, (event) => {
        if (type === "submit") event.preventDefault();
        events.push(`${type}:${(event.target as Element).localName}`);
      });

    await page.locator("#field").press("Enter");

    expect(events).toEqual(["click:button", "submit:form"]);
  });

  it("does nothing on Enter with a modifier that types no text", async () => {
    document.body.innerHTML =
      "<form><input id=field><button id=submit>go</button></form>";
    const page = createPage();
    const events: string[] = [];
    for (const type of ["keypress", "click", "submit"])
      document.querySelector("form")!.addEventListener(type, (event) => {
        event.preventDefault();
        events.push(type);
      });

    for (const modifier of ["Control", "Alt", "Meta"])
      for (const id of ["#field", "#submit"])
        await page.locator(id).press(`${modifier}+Enter`);

    expect(events).toEqual([]);
  });

  it.each([
    ["a link", "<a id=target href='#followed'>go</a>"],
    [
      "an SVG link",
      "<svg width=50 height=50><a id=target href='#followed'><text y=20>go</text></a></svg>",
    ],
  ])("follows %s on Enter once, and not on Space", async (_, html) => {
    history.replaceState(null, "", "#");
    document.body.innerHTML = html;
    const page = createPage();
    let clicks = 0;
    const target = document.querySelector("#target")!;
    target.addEventListener("click", () => clicks++);

    await page.locator("#target").press("Space");
    expect([clicks, location.hash]).toEqual([0, ""]);
    await page.locator("#target").press("Enter");
    expect([clicks, location.hash]).toEqual([1, "#followed"]);
    history.replaceState(null, "", "#");
  });

  it("reports held modifiers on the click that follows a link", async () => {
    document.body.innerHTML = "<a href='#followed'>go</a>";
    const events: string[] = [];
    document.querySelector("a")!.addEventListener("click", (event) => {
      event.preventDefault();
      events.push(`${event.ctrlKey} ${event.shiftKey} ${event.detail}`);
    });
    await createPage().locator("a").press("Control+Shift+Enter");
    expect(events).toEqual(["true true 0"]);
  });

  it("follows no link when the page cancels the keydown or the link is not one", async () => {
    history.replaceState(null, "", "#");
    document.body.innerHTML = `
      <a id=canceled href="#followed">go</a>
      <a id=anchor tabindex=0>no link</a>
      <div contenteditable><a href="#followed">edited</a></div>`;
    document
      .querySelector("#canceled")!
      .addEventListener("keydown", (event) => event.preventDefault());
    const page = createPage();
    for (const selector of ["#canceled", "#anchor", "[contenteditable]"])
      await page.locator(selector).press("Enter");
    expect(location.hash).toBe("");
  });

  it("opens and closes details from their summary on Enter and on Space", async () => {
    document.body.innerHTML = `
      <details><summary id=first>one</summary>
        <summary id=second tabindex=0>two</summary>body</details>
      <summary id=orphan tabindex=0>three</summary>`;
    const details = document.querySelector("details")!;
    const page = createPage();
    const states: boolean[] = [];
    let clicks = 0;
    document.body.onclick = () => clicks++;
    for (const key of ["Enter", "Enter", "Space", "Space"]) {
      await page.locator("#first").press(key);
      states.push(details.open);
    }
    expect(states).toEqual([true, false, true, false]);
    expect(clicks).toBe(4);

    details.open = true;
    for (const id of ["#second", "#orphan"])
      for (const key of ["Enter", "Space"]) await page.locator(id).press(key);
    expect([details.open, clicks]).toEqual([true, 4]);

    document.querySelector<HTMLElement>("#first")!.onkeydown = () => false;
    await page.locator("#first").press("Enter");
    await page.locator("#first").press("Space");
    expect([details.open, clicks]).toEqual([true, 4]);
    document.body.onclick = null;
  });

  it("routes selector presses through the shared current-focus keyboard path", async () => {
    document.body.innerHTML = "<input id=first /><input id=second />";
    const page = createPage();
    const first = document.querySelector("#first") as HTMLInputElement;
    const second = document.querySelector("#second") as HTMLInputElement;
    first.addEventListener("keydown", () => second.focus());

    await page.locator("#first").press("a");

    expect(first.value).toBe("");
    expect(second.value).toBe("a");
  });

  // Pinned crInput.ts hands the keydown to the browser whole, so a deadline
  // that expires during it stops the press only before the keyup.
  it("lands a keydown whole when the press deadline expires during it", async () => {
    document.body.innerHTML = `<input id=input />`;
    const page = createPage();
    const input = document.querySelector("#input") as HTMLInputElement;
    // Long enough for the keydown to start in time on a slow machine.
    const timeout = 500;
    input.addEventListener("keydown", () =>
      queueMicrotask(() => {
        const end = Date.now() + timeout;
        while (Date.now() < end) {
          // Outlast the deadline, which was set before this keydown.
        }
      })
    );

    await expect(
      page.locator("#input").press("a", { timeout })
    ).rejects.toThrow("Timeout 500ms exceeded");
    expect(input.value).toBe("a");
  });

  // Contract coverage: no corpus spec presses a key on an input that takes no
  // typed text. Chromium hands a key's text only to text fields, so these
  // inputs see only the key events: no beforeinput, textInput or input.
  it("inserts no text into inputs that take no typed text", async () => {
    const types = ["file", "checkbox", "radio", "color", "range", "date"];
    document.body.innerHTML = types
      .map((type) => `<input id=${type} type=${type} />`)
      .join("");
    const page = createPage();
    const events: string[] = [];
    for (const type of types) {
      const input = document.querySelector(`#${type}`)!;
      for (const event of [
        "keydown",
        "keypress",
        "beforeinput",
        "textInput",
        "input",
        "keyup",
      ])
        input.addEventListener(event, () => events.push(`${type}:${event}`));
    }
    const values = () =>
      types.map(
        (type) => document.querySelector<HTMLInputElement>(`#${type}`)!.value
      );
    const before = values();

    for (const type of types) await page.locator(`#${type}`).press("a");

    expect(values()).toEqual(before);
    expect(events).toEqual(
      types.flatMap((type) => [
        `${type}:keydown`,
        `${type}:keypress`,
        `${type}:keyup`,
      ])
    );
  });

  // Contract coverage: no corpus spec activates these inputs from the keyboard.
  // Chromium clicks these inputs like a button (KeyboardClickableInputTypeView).
  it("activates file, color and image inputs with Space and Enter", async () => {
    const types = ["file", "color", "image"];
    document.body.innerHTML = types
      .map((type) => `<input id=${type} type=${type} />`)
      .join("");
    const page = createPage();
    const events: string[] = [];
    for (const type of types)
      for (const event of ["keydown", "keypress", "input", "click", "keyup"])
        document.querySelector(`#${type}`)!.addEventListener(event, (e) => {
          events.push(`${type}:${event}`);
          // Only the click is observable; no picker opens for the page.
          if (event === "click") e.preventDefault();
        });

    for (const type of types) {
      await page.locator(`#${type}`).press("Space");
      await page.locator(`#${type}`).press("Enter");
    }

    expect(
      document.querySelector<HTMLInputElement>("#file")!.files
    ).toHaveLength(0);
    // Chromium clicks on Space keyup and on Enter keypress.
    expect(events).toEqual(
      types.flatMap((type) =>
        [
          "keydown",
          "keypress",
          "keyup",
          "click",
          "keydown",
          "keypress",
          "click",
          "keyup",
        ].map((event) => `${type}:${event}`)
      )
    );
  });

  it("presses into an element inside nested closed shadow roots", async () => {
    const { roots } = await closedShadow("<input id=field>", { depth: 2 });
    const page = createPage();

    await page.locator("closed=field").press("a");

    expect(roots[1].querySelector("input")!.value).toBe("a");
  });
});

describe("Page.press", () => {
  it("delegates the browser-feasible action without recursive dispatch", async () => {
    document.body.innerHTML = `<input id=input />`;
    const page = createPage();

    await page.press("#input", "b");

    expect((document.querySelector("#input") as HTMLInputElement).value).toBe(
      "b"
    );
  });
});
