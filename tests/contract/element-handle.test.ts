import { describe, expect, it, vi } from "vitest";

import { createPage } from "../../src/index";
import { PageImpl } from "../../src/page";
import { closedShadow } from "./closedShadow";
import { emulateTouch } from "./touch";

describe("ElementHandle", () => {
  it("keeps page dollar results fixed while querying within their subtree", async () => {
    document.body.innerHTML =
      '<section id="root"><span class="child">before</span></section>';
    const page = createPage();
    const root = await page.$("#root");

    expect(root).toBeTruthy();
    if (!root) throw new Error("Expected root ElementHandle");
    expect(await page.$$(".child")).toHaveLength(1);
    await expect(
      root.$eval(".child", (element) => element.textContent)
    ).resolves.toBe("before");

    document.body.innerHTML = "";
    window.setTimeout(
      () => (document.body.innerHTML = '<p id="ready">ready</p>'),
      10
    );
    const waited = await page.waitForSelector("#ready", {
      state: "attached",
      timeout: 100,
    });
    if (!waited) throw new Error("Expected attached ElementHandle");
    await expect(waited.textContent()).resolves.toBe("ready");

    document.body.innerHTML =
      '<section id="root"><span class="child">after</span></section>';

    await expect(root.evaluate((element) => element.textContent)).resolves.toBe(
      "before"
    );
    await expect(
      root.$eval(".child", (element) => element.textContent)
    ).resolves.toBe("before");
  });

  it("returns fixed locator handle snapshots, distinguishes detached states, and releases disposed handles", async () => {
    document.body.innerHTML =
      '<input id="first" value="one"><input value="two">';
    const page = createPage();
    const handles = await page.locator("input").elementHandles();

    expect(handles).toHaveLength(2);
    expect(await handles[0].inputValue()).toBe("one");
    document.getElementById("first")!.remove();
    await expect(
      handles[0].waitForElementState("hidden", { timeout: 50 })
    ).resolves.toBeUndefined();
    await expect(
      handles[0].waitForElementState("visible", { timeout: 50 })
    ).rejects.toThrow(
      "elementHandle.waitForElementState: Element is not attached to the DOM"
    );
    await expect(
      handles[0].waitForElementState("enabled", { timeout: 50 })
    ).rejects.toThrow(
      "elementHandle.waitForElementState: Element is not attached to the DOM"
    );

    await handles[0].dispose();
    await expect(handles[0].dispose()).resolves.toBeUndefined();
    await expect(handles[0].textContent()).rejects.toThrow(/disposed/i);
  });

  it("bounds a stalled pinned stability check by the explicit timeout", async () => {
    document.body.innerHTML = '<div id="target"></div>';
    const page = PageImpl.fromWindow(window);
    const injected = (
      page as unknown as {
        actionableInjected: {
          checkElementStates: () => Promise<never>;
        };
      }
    ).actionableInjected;
    const checkElementStates = vi
      .spyOn(injected, "checkElementStates")
      .mockImplementation(() => new Promise<never>(() => {}));
    try {
      const target = await page.$("#target");

      if (!target) throw new Error("Expected target ElementHandle");
      const outcome = await Promise.race([
        target.waitForElementState("stable", { timeout: 25 }).then(
          () => "resolved",
          (error: unknown) => error
        ),
        new Promise((resolve) => window.setTimeout(resolve, 75, "pending")),
      ]);

      expect(outcome).toMatchObject({
        message: "elementHandle.waitForElementState: Timeout 25ms exceeded.",
      });
    } finally {
      checkElementStates.mockRestore();
    }
  });

  it("reports its own waitForSelector timeout", async () => {
    document.body.innerHTML = '<section id="root"></section>';
    const page = createPage();
    const root = (await page.$("#root"))!;

    await expect(
      root.waitForSelector("#missing", { timeout: 25 })
    ).rejects.toThrow("elementHandle.waitForSelector: Timeout 25ms exceeded.");
  });

  // Contract coverage: the upstream specs detach the element only during a wait
  // for something that was never in it.
  it.each(["attached", "visible", "hidden", "detached"] as const)(
    "waitForSelector for state %s rejects once its element is detached",
    async (state) => {
      const message =
        "elementHandle.waitForSelector: Element is not attached to the DOM";
      // Keeps the wait going for as long as the element is attached.
      const pending = ["attached", "visible"].includes(state) ? "b" : "span";
      document.body.innerHTML = '<section id="root"><span>in</span></section>';
      const root = (await createPage().$("#root"))!;

      const waiting = root.waitForSelector(pending, { state, timeout: 1_000 });
      document.querySelector("#root")!.remove();

      await expect(waiting).rejects.toThrow(message);
      for (const selector of ["span", "b"])
        await expect(
          root.waitForSelector(selector, { state, timeout: 1_000 }),
          selector
        ).rejects.toThrow(message);
    }
  );

  // Contract coverage: upstream specs pass an unknown `state` only to the Page
  // form. Pinned ElementHandleWaitForSelectorParams validates it the same way.
  it("rejects an unknown waitForSelector state with the pinned protocol text", async () => {
    document.body.innerHTML = '<section id="root"></section>';
    const root = (await createPage().$("#root"))!;

    for (const state of ["foo", true, null] as unknown[])
      await expect(
        root.waitForSelector("#missing", { state: state as "visible" }),
        String(state)
      ).rejects.toThrow(
        "elementHandle.waitForSelector: state: expected one of (attached|detached|visible|hidden)"
      );
  });

  // Contract coverage: the upstream detached specs cover waitForElementState,
  // not selectText. Pinned dom.ts throws `Element is not attached to the DOM`
  // and channelOwner.ts names the member.
  it("names selectText when its element is detached", async () => {
    document.body.innerHTML = '<input id="input" value="hello">';
    const handle = (await createPage().$("#input"))!;
    document.querySelector("#input")!.remove();

    await expect(handle.selectText({ timeout: 50 })).rejects.toThrow(
      "elementHandle.selectText: Element is not attached to the DOM"
    );
  });

  // Contract coverage: no upstream spec passes `strict` to the handle form.
  // Pinned Frame.waitForSelector parses the selector with the caller's
  // `strict` and callMatchedElements throws the strict mode violation before
  // any state check, so every state rejects; matches outside the handle do not
  // count.
  it.each(["attached", "visible", "hidden", "detached"] as const)(
    "waitForSelector with strict rejects several matches within the handle for state %s",
    async (state) => {
      document.body.innerHTML =
        '<section id="root"><span>span1</span><div><span>target</span></div></section>' +
        "<span>outside</span>";
      const root = (await createPage().$("#root"))!;

      const error = await root
        .waitForSelector("span", { strict: true, state, timeout: 100 })
        .then(
          () => null,
          (error: Error) => error
        );

      expect(error?.message).toContain(
        "strict mode violation: locator('span') resolved to 2 elements:"
      );
      expect(error?.message).toContain(
        "1) <span>span1</span> aka getByText('span1')"
      );
      expect(error?.message).toContain(
        "2) <span>target</span> aka getByText('target')"
      );
      expect(error?.message).not.toContain("outside");
    }
  );

  it("waitForSelector with strict resolves the single match within the handle", async () => {
    document.body.innerHTML =
      '<section id="root"><span>target</span></section><span>outside</span>';
    const root = (await createPage().$("#root"))!;

    const found = await root.waitForSelector("span", { strict: true });

    await expect(found!.textContent()).resolves.toBe("target");
  });

  it("waitForSelector with strict false resolves the first match", async () => {
    document.body.innerHTML =
      '<section id="root"><span>first</span><span>second</span></section>';
    const root = (await createPage().$("#root"))!;

    const found = await root.waitForSelector("span", { strict: false });

    await expect(found!.textContent()).resolves.toBe("first");
  });

  // Contract coverage: pinned client ElementHandle.$ sends only the selector
  // over the protocol, so `strict` never reaches the server and the first
  // match wins even though the public type declares the option.
  it("$ resolves the first match even with strict, as the pinned client does", async () => {
    document.body.innerHTML =
      '<section id="root"><span>span1</span><div><span>target</span></div></section>';
    const root = (await createPage().$("#root"))!;

    const found = await root.$("span", { strict: true });

    await expect(found!.textContent()).resolves.toBe("span1");
  });

  it("resolves Locator.elementHandle strictly as an attached fixed element", async () => {
    document.body.innerHTML = "<p>first</p><p>second</p>";
    const page = createPage();

    await expect(page.locator("p").elementHandle()).rejects.toThrow(
      /strict mode violation/
    );
    await expect(
      page.locator("p").first().elementHandle()
    ).resolves.toBeTruthy();
  });

  it("reports state and returns itself from asElement", async () => {
    document.body.innerHTML = `
      <button id="enabled">Enabled</button>
      <button id="disabled" disabled>Disabled</button>
      <div id="hidden" hidden></div>
    `;
    const page = createPage();
    const enabled = (await page.$("#enabled"))!;
    const disabled = (await page.$("#disabled"))!;
    const hidden = (await page.$("#hidden"))!;
    expect(enabled.asElement()).toBe(enabled);
    await expect(enabled.isEnabled()).resolves.toBe(true);
    await expect(disabled.isDisabled()).resolves.toBe(true);
    await expect(hidden.isVisible()).resolves.toBe(false);
    await expect(hidden.isHidden()).resolves.toBe(true);
  });

  it("preserves detached and disposed handle behavior", async () => {
    document.body.innerHTML = '<button id="target">Target</button>';
    const handle = (await createPage().$("#target"))!;
    document.querySelector("#target")!.remove();
    await expect(handle.isVisible()).resolves.toBe(false);
    await expect(handle.isHidden()).resolves.toBe(true);
    await expect(handle.isEnabled()).rejects.toThrow(
      "Element is not attached to the DOM"
    );
    await expect(handle.isDisabled()).rejects.toThrow(
      "Element is not attached to the DOM"
    );
    await handle.dispose();
    await expect(handle.isVisible()).rejects.toThrow(
      "ElementHandle has been disposed"
    );
  });

  it("stays fixed while Locators retry replacement nodes", async () => {
    document.body.innerHTML = "<button disabled>old</button>";
    const page = createPage();
    const handle = (await page.$("button"))!;
    const old = document.querySelector("button")!;
    const fixed = handle.click({ timeout: 500 }).catch((error: Error) => error);
    setTimeout(() => {
      const fresh = document.createElement("button");
      fresh.textContent = "new";
      old.replaceWith(fresh);
    }, 30);
    expect(((await fixed) as Error).message).toContain(
      "Element is not attached to the DOM"
    );
    await handle.dispose();
    await expect(handle.click()).rejects.toThrow(/disposed/);
  });

  it("times out, not detaches, when its click outlasts the deadline and removes it", async () => {
    document.body.innerHTML = "<button>go</button>";
    const page = createPage();
    const handle = (await page.$("button"))!;
    const button = document.querySelector("button")!;
    button.addEventListener("click", () => {
      const end = performance.now() + 700;
      while (performance.now() < end);
      button.remove();
    });

    const error = (await handle
      .click({ force: true, timeout: 500 })
      .catch((error) => error)) as Error;

    expect(error.name).toBe("TimeoutError");
    expect(error.message).toMatch(
      /^elementHandle\.click: Timeout 500ms exceeded\.\nCall log:\n[\s\S]*\n {4}- performing click action$/
    );
  });

  // Contract coverage: pinned dom.ts taps a handle without frames.ts's
  // hasTouch check, which the touch points stand in for here.
  it("taps its element only when the document reports touch points", async () => {
    document.body.innerHTML = "<button>go</button>";
    const page = createPage();
    const handle = (await page.$("button"))!;
    const taps: string[] = [];
    const button = document.querySelector("button")!;
    for (const type of ["touchstart", "click"])
      button.addEventListener(type, () => taps.push(type));

    await expect(handle.tap()).rejects.toThrow(
      "elementHandle.tap: The page does not support tap. Use hasTouch context option to enable touch support."
    );
    expect(taps).toEqual([]);
    emulateTouch();
    await handle.tap();

    expect(taps).toEqual(["touchstart", "click"]);
  });

  it("supports every handle pointer method and preserves checked idempotence", async () => {
    document.body.innerHTML = '<button>go</button><input type="checkbox">';
    const page = createPage();
    const button = (await page.$("button"))!;
    let clicks = 0;
    document.querySelector("button")!.addEventListener("click", () => clicks++);
    await button.hover();
    await button.click();
    await button.dblclick();
    expect(clicks).toBe(3);
    const checkbox = (await page.$("input"))!;
    let changes = 0;
    document
      .querySelector("input")!
      .addEventListener("change", () => changes++);
    await checkbox.check();
    await checkbox.check();
    await checkbox.uncheck();
    await checkbox.setChecked(true);
    expect(await checkbox.isChecked()).toBe(true);
    expect(changes).toBe(3);
  });

  it("presses a key into the fixed element", async () => {
    document.body.innerHTML = '<input value="hello"><input value="other">';
    const page = createPage();
    const handle = (await page.$("input"))!;

    await handle.press("w");

    expect(document.querySelectorAll("input")[0].value).toBe("whello");
    expect(document.querySelectorAll("input")[1].value).toBe("other");
  });

  it("selects the text of the fixed element", async () => {
    document.body.innerHTML = '<input value="hello">';
    const page = createPage();
    const handle = (await page.$("input"))!;

    await handle.selectText();

    const input = document.querySelector("input")!;
    expect(input.selectionStart).toBe(0);
    expect(input.selectionEnd).toBe(5);
  });

  it("fills the fixed element", async () => {
    document.body.innerHTML = '<input value="one"><input value="two">';
    const page = createPage();
    const handle = (await page.$("input"))!;

    await handle.fill("filled");

    expect(document.querySelectorAll("input")[0].value).toBe("filled");
    expect(document.querySelectorAll("input")[1].value).toBe("two");
  });

  // Pinned dom.ts runs `checkElementStates` only when `force` is unset, for the
  // handle form exactly as for the selector forms. The date input keeps the
  // assertion on InjectedScript's direct set-value path, which completes
  // without any keyboard input of its own.
  it("fills, selects and selects text on a hidden fixed element with force", async () => {
    document.body.innerHTML =
      '<input id=date type=date style="display:none">' +
      '<input id=text value=hello style="display:none">' +
      '<select id=select style="display:none"><option value=one>One</option></select>';
    const page = createPage();
    const date = (await page.$("#date"))!;
    const text = (await page.$("#text"))!;
    const select = (await page.$("#select"))!;

    await expect(date.fill("2020-01-01", { timeout: 20 })).rejects.toThrow(
      /Timeout 20ms exceeded/
    );
    await expect(select.selectOption("one", { timeout: 20 })).rejects.toThrow(
      /Timeout 20ms exceeded/
    );
    await expect(text.selectText({ timeout: 20 })).rejects.toThrow(
      /Timeout 20ms exceeded/
    );

    await date.fill("2020-01-01", { force: true });
    await expect(select.selectOption("one", { force: true })).resolves.toEqual([
      "one",
    ]);
    await text.selectText({ force: true });

    expect(document.querySelector<HTMLInputElement>("#date")!.value).toBe(
      "2020-01-01"
    );
    expect(document.querySelector<HTMLSelectElement>("#select")!.value).toBe(
      "one"
    );
    const input = document.querySelector<HTMLInputElement>("#text")!;
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, 5]);
  });

  it("reports a fill rejection through the handle member", async () => {
    document.body.innerHTML = "<select><option>one</option></select>";
    const page = createPage();
    const handle = (await page.$("select"))!;

    const error = await handle.fill("x").then(
      () => null,
      (error: Error) => error
    );

    expect(error!.message).toBe(
      "elementHandle.fill: Error: Element is not an <input>, <textarea> or [contenteditable] element\n" +
        "Call log:\n  - attempting fill action\n" +
        "    - waiting for element to be visible, enabled and editable"
    );
  });

  // Pinned dom.ts logs the state wait only when the action is not forced.
  it("omits the state wait from a forced fill call log", async () => {
    document.body.innerHTML = "<select><option>one</option></select>";
    const page = createPage();
    const handle = (await page.$("select"))!;

    const error = await handle.fill("x", { force: true }).then(
      () => null,
      (error: Error) => error
    );

    expect(error!.message).toBe(
      "elementHandle.fill: Error: Element is not an <input>, <textarea> or [contenteditable] element\n" +
        "Call log:\n  - attempting fill action"
    );
  });

  it("focuses the fixed element", async () => {
    document.body.innerHTML = '<input id="one"><input id="two">';
    const page = createPage();
    const handle = (await page.$("input"))!;

    await handle.focus();

    expect(document.activeElement!.id).toBe("one");
  });

  it("types into the fixed element", async () => {
    document.body.innerHTML = '<input value="hello"><input value="other">';
    const page = createPage();
    const handle = (await page.$("input"))!;

    await handle.type("world");

    expect(document.querySelectorAll("input")[0].value).toBe("worldhello");
    expect(document.querySelectorAll("input")[1].value).toBe("other");
  });

  it("selects an option on the fixed element", async () => {
    document.body.innerHTML =
      "<select><option>one</option><option>two</option></select>" +
      "<select><option>three</option></select>";
    const page = createPage();
    const handle = (await page.$("select"))!;

    await expect(handle.selectOption("two")).resolves.toEqual(["two"]);

    expect(document.querySelectorAll("select")[0].value).toBe("two");
  });

  it("sets input files on the fixed element", async () => {
    document.body.innerHTML = '<input type="file"><input type="file">';
    const page = createPage();
    const handle = (await page.$("input"))!;

    await handle.setInputFiles({
      name: "upload.txt",
      mimeType: "text/plain",
      buffer: new TextEncoder().encode("contents") as Buffer,
    });

    const inputs = document.querySelectorAll<HTMLInputElement>("input");
    expect(Array.from(inputs[0].files!, (file) => file.name)).toEqual([
      "upload.txt",
    ]);
    expect(inputs[1].files!.length).toBe(0);
  });

  it("dispatches an event on the fixed element", async () => {
    document.body.innerHTML = "<button>go</button><button>other</button>";
    const page = createPage();
    const handle = (await page.$("button"))!;
    const clicked: string[] = [];
    for (const button of document.querySelectorAll("button"))
      button.addEventListener("click", () => clicked.push(button.textContent!));

    await handle.dispatchEvent("click");

    expect(clicked).toEqual(["go"]);
  });

  it("keeps action members bound to a detached or disposed handle", async () => {
    document.body.innerHTML = '<input value="one">';
    const page = createPage();
    const handle = (await page.$("input"))!;
    document.querySelector("input")!.remove();

    await expect(handle.focus()).rejects.toThrow(
      "Element is not attached to the DOM"
    );
    await expect(handle.type("x")).rejects.toThrow(
      "Element is not attached to the DOM"
    );
    await expect(handle.dispatchEvent("click")).rejects.toThrow(
      "Element is not attached to the DOM"
    );
    await handle.dispose();
    await expect(handle.fill("x")).rejects.toThrow(/disposed/);
  });

  it("evaluates against the pinned node and keeps a node result as an ElementHandle", async () => {
    document.body.innerHTML = '<div id="outer"><span>Text</span></div>';
    const page = createPage();
    const outer = (await page.$("#outer"))!;

    const child = await outer.evaluateHandle(
      (element, selector: string) => element.querySelector(selector),
      "span"
    );

    const childElement = child.asElement();
    expect(childElement).toBe(child);
    await expect(childElement!.textContent()).resolves.toBe("Text");
    await expect(
      (await outer.evaluateHandle((element) => element.id)).jsonValue()
    ).resolves.toBe("outer");
  });

  it("previews the node the way the pinned injected script does", async () => {
    document.body.innerHTML =
      '<div id="outer" name="value"><span>Text</span></div>';
    const page = createPage();

    expect(String(await page.$("#outer"))).toBe(
      'JSHandle@<div id="outer" name="value">…</div>'
    );
    expect(String(await page.$("span"))).toBe("JSHandle@<span>Text</span>");
    const text = await page
      .locator("span")
      .evaluateHandle((element) => element.firstChild);
    expect(String(text)).toBe("JSHandle@#text=Text");
  });

  it.each(["check", "uncheck", "setChecked"] as const)(
    "reports the invoked checked method: %s",
    async (method) => {
      document.body.innerHTML = "<button>go</button>";
      const page = createPage();
      const handle = (await page.$("button"))!;
      const error = await (
        method === "setChecked" ? handle.setChecked(true) : handle[method]()
      ).then(
        () => null,
        (error: Error) => error
      );
      expect(error).toBeInstanceOf(Error);
      expect(error!.message.startsWith(`elementHandle.${method}:`)).toBe(true);
      expect(error!.message).toContain("Not a checkbox");
    }
  );

  describe("screenshot", () => {
    it("captures the element the handle holds", async () => {
      document.body.style.margin = "0";
      document.body.innerHTML = `<div id="target" style="width: 20px; height: 10px; background: rgb(255, 0, 0)"></div>`;
      const handle = (await createPage().$("#target"))!;
      const bytes = await handle.screenshot();
      const image = await createImageBitmap(new Blob([bytes as BlobPart]));

      expect([image.width, image.height]).toEqual([20, 10]);
      document.body.removeAttribute("style");
    });

    it("rejects once its element is detached", async () => {
      document.body.innerHTML = `<div id="target">x</div>`;
      const handle = (await createPage().$("#target"))!;
      document.getElementById("target")!.remove();

      await expect(handle.screenshot()).rejects.toThrow(
        new Error(
          "elementHandle.screenshot: Element is not attached to the DOM\nCall log:\n  - taking element screenshot\n  - waiting for fonts to load...\n  - fonts loaded\n  - attempting scroll into view action\n    - waiting for element to be stable"
        )
      );
    });
  });

  it("clicks and types into an element inside a closed shadow root", async () => {
    const { roots } = await closedShadow("<input id=field>");
    const page = createPage();
    const field = roots[0].querySelector("input")!;
    const clicks: EventTarget[] = [];
    field.addEventListener("click", (event) => clicks.push(event.target!));
    const handle = await page.evaluateHandle(() =>
      window.closedShadowElements!.get("field")!
    );

    await handle.asElement()!.click();
    await page.keyboard.type("ab");

    expect(clicks).toEqual([field]);
    expect(field.value).toBe("ab");
  });
});
