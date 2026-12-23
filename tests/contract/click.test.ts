/* eslint-disable @typescript-eslint/no-explicit-any -- intentional casts to test runtime validation */
import { describe, expect, it } from "vitest";
import { server } from "vitest/browser";

import { createPage } from "../../src/index";
import { closedShadow } from "./closedShadow";
import { withLocked } from "./lockedProperty";

describe("Locator.click", () => {
  // A wrong point misses the button until the timeout. WebKit can draw no frame
  // for 0.7 s on a new page, and the click waits for frames.
  const hitTimeout = 5000;

  // Upstream CL-030 also requires a trusted event, which a document cannot dispatch.
  it.each(["rotateY(180deg)", "rotate(45deg)"])(
    "hits the visible part of a button with %s",
    async (transform) => {
      document.body.innerHTML = "<button>Click target</button>";
      const button = document.querySelector("button")!;
      button.style.cssText = `position:fixed;left:-280px;top:80px;width:360px;height:80px;transform:${transform}`;
      let clicked = false;
      button.onclick = () => {
        clicked = true;
      };
      await createPage().locator("button").click({ timeout: hitTimeout });
      expect(clicked).toBe(true);
    }
  );

  it.each([
    ["rotate(-45deg)", -155, 80, 240, 20],
    ["scaleX(-1)", -30, 288, 200, 24],
  ] as const)(
    "uses the visible box when a rotated button's parent has %s",
    async (transform, left, top, width, height) => {
      document.body.innerHTML = `
        <div style="position:fixed;left:${left}px;top:${top}px;width:${width}px;height:${height}px;transform:${transform}">
          <button style="display:block;width:100%;height:100%;transform:rotate(45deg)">Go</button>
        </div>`;
      let clicked = false;
      document.querySelector("button")!.onclick = () => {
        clicked = true;
      };
      await createPage().locator("button").click({ timeout: hitTimeout });
      expect(clicked).toBe(true);
    }
  );

  it("clicks while the page locks a pointer capture function", async () => {
    document.body.innerHTML = "<button>go</button>";
    const events: string[] = [];
    for (const type of ["pointerdown", "click"])
      document
        .querySelector("button")!
        .addEventListener(type, () => events.push(type));
    const page = createPage();

    await withLocked(Element.prototype, "setPointerCapture", async () => {
      await page.locator("button").click();
      await page.locator("button").click();
    });

    expect(events).toEqual(["pointerdown", "click", "pointerdown", "click"]);
  });

  it("times out hidden or disabled actions without dispatching events", async () => {
    document.body.innerHTML = `
      <button id="hidden" style="display:none">hidden</button>
      <button id="disabled" disabled>disabled</button>
    `;
    const page = createPage();
    const events: string[] = [];
    document
      .querySelectorAll("button")
      .forEach((button) =>
        button.addEventListener("click", () => events.push(button.id))
      );

    await expect(
      page.locator("#hidden").click({ timeout: 200 })
    ).rejects.toThrow(/Timeout 200ms exceeded.*not visible/);
    await expect(
      page.locator("#disabled").click({ timeout: 200 })
    ).rejects.toThrow(/Timeout 200ms exceeded.*not enabled/);
    expect(events).toEqual([]);
  });

  // The pinned disabled-fieldset tests click only native controls. The events
  // are what real Playwright's click sends to each of these in Chromium.
  it.each([
    ["a link", "<a id=target href='#clicked'>link</a>"],
    ["a role=button", "<div id=target role=button>button</div>"],
    ["plain text", "<span id=target>text</span>"],
    ["a checkbox in its legend", "<legend><input id=target type=checkbox>"],
  ])("clicks %s inside a disabled fieldset", async (_, content) => {
    document.body.innerHTML = `<fieldset disabled>${content}</fieldset>`;
    const target = document.querySelector("#target")!;
    const events: string[] = [];
    for (const type of ["mousedown", "mouseup", "click"])
      target.addEventListener(type, (event) => {
        events.push(type);
        if (target.matches("a")) event.preventDefault();
      });

    await createPage().locator("#target").click();

    expect(events).toEqual(["mousedown", "mouseup", "click"]);
    if (target instanceof HTMLInputElement) expect(target.checked).toBe(true);
  });

  /** A form control of the page's own, showing `shadow`. */
  function ownControl(shadow: string): string {
    if (!customElements.get("own-control"))
      customElements.define(
        "own-control",
        class extends HTMLElement {
          static formAssociated = true;
          connectedCallback() {
            this.attachShadow({ mode: "open" }).innerHTML =
              this.getAttribute("shadow")!;
          }
        }
      );
    return `<own-control shadow="${shadow}">Save</own-control>`;
  }

  it.each([
    ["a button", "button", () => "<button>Save</button>"],
    [
      "the page's own control",
      "own-control",
      () => ownControl("<slot></slot>"),
    ],
  ])(
    "sends no mousedown or click to %s that a fieldset disables",
    async (_, selector, content) => {
      document.body.innerHTML = `<fieldset disabled>${content()}</fieldset>`;
      const events: string[] = [];
      for (const type of ["pointerdown", "mousedown", "pointerup", "click"])
        document
          .querySelector(selector)!
          .addEventListener(type, () => events.push(type));

      await createPage().locator(selector).click({ force: true });

      expect(events).toEqual(["pointerdown", "pointerup"]);
    }
  );

  it("clicks a button inside the page's own control that a fieldset disables", async () => {
    document.body.innerHTML = `<fieldset disabled>${ownControl("<button>Save</button>")}</fieldset>`;
    let clicks = 0;
    document
      .querySelector("own-control")!
      .shadowRoot!.querySelector("button")!
      .addEventListener("click", () => clicks++);

    await createPage().locator("own-control button").click();

    expect(clicks).toBe(1);
  });

  it("keeps the actionability timeout message when the deadline expires mid-action", async () => {
    document.body.innerHTML = "<button>ok</button>";
    const page = createPage();
    const button = document.querySelector("button") as HTMLButtonElement & {
      scrollIntoViewIfNeeded?: () => void;
    };
    // Burn the deadline between the preflight check and the actionability
    // wait that follows the scroll.
    const stall = () => {
      const end = Date.now() + 400;
      while (Date.now() < end);
    };
    button.scrollIntoViewIfNeeded = stall;
    button.scrollIntoView = stall;

    const error = await page
      .locator("button")
      .click({ timeout: 200 })
      .then(
        () => undefined,
        (error: Error) => error
      );

    expect(error?.message).not.toContain("action: Timeout");
    expect(error?.message).toMatch(/^locator\.click: Timeout 200ms exceeded\./);
    // The deadline ended the wait for stability before it compared two
    // boxes, so nothing says the element moved.
    expect(error?.message).not.toContain("not stable");
    expect(error?.message).toMatch(/\n {4}- scrolling into view if needed$/);
  });

  it("dispatches an ordered pointer/mouse prefix before one native click", async () => {
    document.body.innerHTML = "<div id=parent><button>go</button></div>";
    const page = createPage();
    const events: Array<{
      type: string;
      button: number;
      buttons: number;
      clientX: number;
      clientY: number;
      detail: number;
    }> = [];
    const button = document.querySelector("button")!;
    button.setAttribute(
      "style",
      "position: fixed; left: 10px; top: 20px; width: 100px; height: 40px"
    );
    for (const type of [
      "pointerover",
      "pointerenter",
      "mouseover",
      "mouseenter",
      "pointermove",
      "mousemove",
      "pointerdown",
      "mousedown",
      "pointerup",
      "mouseup",
      "click",
    ])
      button.addEventListener(type, (event) => {
        const mouse = event as MouseEvent;
        events.push({
          type,
          button: mouse.button,
          buttons: mouse.buttons,
          clientX: mouse.clientX,
          clientY: mouse.clientY,
          detail: mouse.detail,
        });
      });

    await page.locator("button").click();

    expect(events.map((event) => event.type)).toEqual([
      "pointerover",
      "pointerenter",
      "mouseover",
      "mouseenter",
      "pointermove",
      "mousemove",
      "pointerdown",
      "mousedown",
      "pointerup",
      "mouseup",
      "click",
    ]);
    expect(events[6]).toMatchObject({ button: 0, buttons: 1, detail: 0 });
    expect(events[7]).toMatchObject({
      button: 0,
      buttons: 1,
      clientX: 60,
      clientY: 40,
      detail: 1,
    });
    expect(events[8]).toMatchObject({ button: 0, buttons: 0, detail: 0 });
    expect(events[9]).toMatchObject({ button: 0, buttons: 0, detail: 1 });
    expect(events[10]).toMatchObject({
      button: 0,
      buttons: 0,
      clientX: 60,
      clientY: 40,
      detail: 1,
    });
  });

  it("runs trial checks without dispatching clicks", async () => {
    document.body.innerHTML = `
      <button id=button style="position: fixed; left: 10px; top: 20px; width: 100px; height: 40px">go</button>
      <button id=disabled disabled style="position: fixed; left: 10px; top: 80px; width: 100px; height: 40px">no</button>
    `;
    const page = createPage();
    let clicks = 0;
    document
      .querySelector("#button")!
      .addEventListener("click", () => clicks++);

    await page.locator("#button").click({ trial: true });

    expect(clicks).toBe(0);
    await expect(
      page.locator("#disabled").click({ trial: true, timeout: 200 })
    ).rejects.toThrow(/not enabled/);
  });

  it("respects preventDefault on click and keeps native activation working", async () => {
    document.body.innerHTML = `
      <button id=button style="position: fixed; left: 10px; top: 20px; width: 100px; height: 40px">go</button>
      <input id=checkbox type=checkbox />
    `;
    const page = createPage();
    const button = document.querySelector("#button")!;
    const checkbox = document.querySelector("#checkbox") as HTMLInputElement;
    let activations = 0;
    let changes = 0;
    button.addEventListener("click", () => activations++);
    checkbox.addEventListener("change", () => changes++);

    checkbox.addEventListener("click", (event) => event.preventDefault(), {
      once: true,
    });
    await page.locator("#checkbox").click();
    expect(checkbox.checked).toBe(false);
    expect(changes).toBe(0);

    await page.locator("#button").click();
    expect(activations).toBe(1);
  });

  it("does not bubble enter events and suppresses compatibility mouse events after canceled pointerdown", async () => {
    document.body.innerHTML = "<div id=parent><button>go</button></div>";
    const page = createPage();
    const parent = document.querySelector("#parent")!;
    const button = document.querySelector("button")!;
    button.setAttribute(
      "style",
      "position: fixed; left: 10px; top: 20px; width: 100px; height: 40px"
    );
    const propagated: string[] = [];
    const targetEvents: string[] = [];
    for (const type of [
      "pointerover",
      "pointerenter",
      "mouseover",
      "mouseenter",
    ])
      parent.addEventListener(type, (event) =>
        propagated.push(event.target === parent ? type : `${type} (bubbled)`)
      );
    button.addEventListener("pointerdown", (event) => {
      targetEvents.push("pointerdown");
      event.preventDefault();
    });
    for (const type of ["mousedown", "mouseup", "focus", "click"])
      button.addEventListener(type, () => targetEvents.push(type));

    await page.locator("button").click();

    // The parent is entered too, by its own enter events; only over bubbles.
    expect(propagated).toEqual([
      "pointerover (bubbled)",
      "pointerenter",
      "mouseover (bubbled)",
      "mouseenter",
    ]);
    expect(targetEvents).toEqual(["pointerdown", "click"]);
    expect(document.activeElement).not.toBe(button);
  });

  it("bounds a suspended stability check without a late click", async () => {
    document.body.innerHTML = '<button id="button">Click</button>';
    const button = document.querySelector("#button")!;
    let clicks = 0;
    button.addEventListener("click", () => clicks++);
    const requestAnimationFrame = window.requestAnimationFrame;
    window.requestAnimationFrame = (() =>
      0) as typeof window.requestAnimationFrame;
    try {
      const page = createPage();
      await expect(
        page.locator("#button").click({ timeout: 20 } as any)
      ).rejects.toThrow("Timeout 20ms exceeded");
      expect(clicks).toBe(0);
    } finally {
      window.requestAnimationFrame = requestAnimationFrame;
    }
  }, 500);

  it("click succeeds without options", async () => {
    document.body.innerHTML = "<button>ok</button>";
    const page = createPage();
    await page.locator("button").click();
  });

  it("dispatches right and middle buttons without a primary click", async () => {
    document.body.innerHTML = "<button>go</button>";
    const page = createPage();
    const events: [string, number, number][] = [];
    const button = document.querySelector("button")!;
    for (const name of [
      "mousedown",
      "mouseup",
      "contextmenu",
      "click",
      "auxclick",
    ])
      button.addEventListener(name, (event) => {
        const mouse = event as MouseEvent;
        events.push([name, mouse.button, mouse.buttons]);
      });
    await page.click("button", { button: "right" });
    await page.locator("button").click({ button: "middle" });
    expect(events).toEqual([
      ["mousedown", 2, 2],
      ["contextmenu", 2, 2],
      ["mouseup", 2, 0],
      ["auxclick", 2, 0],
      ["mousedown", 1, 4],
      ["mouseup", 1, 0],
      ["auxclick", 1, 0],
    ]);
  });

  it("restores held modifiers after overrides and trial runs", async () => {
    document.body.innerHTML = "<button>go</button>";
    const page = createPage();
    const modifiers: [boolean, boolean][] = [];
    const keyboardEvents: string[] = [];
    const button = document.querySelector("button")!;
    button.addEventListener("click", (event) =>
      modifiers.push([event.ctrlKey, event.shiftKey])
    );
    button.addEventListener("keydown", (event) =>
      keyboardEvents.push(event.key)
    );
    await page.keyboard.down("Control");
    await page.locator("button").click({ modifiers: ["Shift"] });
    await page.click("button");
    await page.locator("button").click({ modifiers: ["Alt"], trial: true });
    await page.click("button");
    await page.keyboard.up("Control");
    expect(modifiers).toEqual([
      [false, true],
      [true, false],
      [true, false],
    ]);
    expect(keyboardEvents).toContain("Alt");
  });

  it("preserves click counts, delay, pressure and microtask ordering", async () => {
    document.body.innerHTML = "<button>go</button>";
    const page = createPage();
    const button = document.querySelector("button")!;
    const details: number[] = [];
    const pressures: number[] = [];
    const gaps: number[] = [];
    let downAt = 0;
    let microtaskRan = false;
    button.addEventListener("pointerdown", (event) =>
      pressures.push(event.pressure)
    );
    button.addEventListener("pointerup", (event) =>
      pressures.push(event.pressure)
    );
    button.addEventListener("mousedown", () => {
      downAt = performance.now();
      microtaskRan = false;
      queueMicrotask(() =>
        queueMicrotask(() => {
          microtaskRan = true;
        })
      );
    });
    button.addEventListener("mouseup", () => {
      gaps.push(performance.now() - downAt);
      expect(microtaskRan).toBe(true);
    });
    button.addEventListener("click", (event) => details.push(event.detail));
    await page.click("button", { clickCount: 3, delay: 25 });
    expect(details).toEqual([1, 2, 3]);
    expect(pressures).toEqual([0.5, 0, 0.5, 0, 0.5, 0]);
    expect(gaps).toHaveLength(3);
    expect(gaps.every((gap) => gap >= 25)).toBe(true);
  });

  it("lets a click land whole when its signal aborts during a press", async () => {
    document.body.innerHTML = "<button>go</button>";
    const page = createPage();
    const button = document.querySelector("button")!;
    const events: string[] = [];
    const controller = new AbortController();
    button.addEventListener("pointerdown", () => controller.abort());
    for (const type of ["pointerdown", "mousedown", "pointerup", "click"])
      button.addEventListener(type, () => events.push(type));
    await expect(
      page.click("button", { delay: 1, signal: controller.signal } as never)
    ).rejects.toThrow();
    // Pinned crInput.ts hands the press to the browser whole; the abort
    // stops the click before its release.
    expect(events).toEqual(["pointerdown", "mousedown"]);
  });

  it("force bypasses hit checks, not geometry or actual event targeting", async () => {
    document.body.innerHTML =
      '<button style="position:fixed;left:30px;top:30px;width:80px;height:40px">go</button><div id="cover" style="position:fixed;inset:0;z-index:10"></div>';
    const page = createPage();
    let buttonClicks = 0,
      coverClicks = 0;
    document
      .querySelector("button")!
      .addEventListener("click", () => buttonClicks++);
    document
      .querySelector("#cover")!
      .addEventListener("click", () => coverClicks++);
    await page.locator("button").click({ force: true });
    expect([buttonClicks, coverClicks]).toEqual([0, 1]);
    document.querySelector("button")!.style.display = "none";
    await expect(page.click("button", { force: true })).rejects.toThrow(
      "Element is not visible"
    );
    expect([buttonClicks, coverClicks]).toEqual([0, 1]);
  });

  it("scrolls only the containers that do not show the target", async () => {
    document.body.innerHTML = `
      <div style="height: 3000px"></div>
      <button id=seen style="position: absolute; left: 0; top: 1100px">Seen</button>
      <div id=list style="position: absolute; left: 0; top: 1200px; height: 100px; overflow: auto">
        <button id=hidden style="display: block; margin: 500px 0">Hidden</button>
      </div>`;
    window.scrollTo(0, 1000);
    const page = createPage();

    await page.locator("#seen").click();
    expect(window.scrollY).toBe(1000);

    await page.locator("#hidden").click();
    expect(document.getElementById("list")!.scrollTop).toBeGreaterThan(0);
    expect(window.scrollY).toBe(1000);
  });

  it("honors scroll: none and rejects a target outside the viewport", async () => {
    document.body.innerHTML =
      '<div style="height:120px;overflow:auto"><button style="margin-top:3000px">go</button></div>';
    const page = createPage();
    const container = document.querySelector("div")!;
    await expect(
      page.locator("button").click({ scroll: "none", force: true })
    ).rejects.toThrow("outside of the viewport");
    expect(container.scrollTop).toBe(0);
  });

  it("does not dispatch delayed activation after timeout and restores modifiers", async () => {
    document.body.innerHTML = "<button>go</button>";
    const page = createPage();
    const events: string[] = [];
    const button = document.querySelector("button")!;
    for (const name of ["mousedown", "mouseup", "click"])
      button.addEventListener(name, () => events.push(name));
    await expect(
      page.click("button", { delay: 500, timeout: 150, modifiers: ["Shift"] })
    ).rejects.toThrow("Timeout 150ms exceeded");
    await new Promise((resolve) => setTimeout(resolve, 550));
    expect(events).toEqual(["mousedown"]);
    let shifted = true;
    button.addEventListener("click", (event) => {
      shifted = event.shiftKey;
    });
    await page.click("button");
    expect(shifted).toBe(false);
  });

  it("intercepts layout changes caused by hover before activating", async () => {
    document.body.innerHTML =
      '<button style="position:fixed;left:30px;top:30px;width:80px;height:40px">go</button>';
    const page = createPage();
    let clicks = 0;
    const button = document.querySelector("button")!;
    button.addEventListener("click", () => clicks++);
    button.addEventListener(
      "pointerover",
      () => {
        const cover = document.createElement("div");
        cover.id = "cover";
        cover.style.cssText = "position:fixed;inset:0;z-index:100";
        cover.addEventListener("click", () => clicks++);
        document.body.append(cover);
      },
      { once: true }
    );
    await expect(page.click("button", { timeout: 200 })).rejects.toThrow(
      "Timeout 200ms exceeded"
    );
    expect(clicks).toBe(0);
    document.querySelector("#cover")!.remove();
    await page.click("button");
    expect(clicks).toBe(1);
  });

  it("retries with the freshly resolved node when the old element is replaced", async () => {
    document.body.innerHTML = "<button disabled>old</button>";
    const page = createPage();
    const old = document.querySelector("button")!;
    let clicks = 0;
    const resolved = page.locator("button").click({ timeout: 1000 });
    setTimeout(() => {
      const fresh = document.createElement("button");
      fresh.textContent = "new";
      fresh.addEventListener("click", () => clicks++);
      old.replaceWith(fresh);
    }, 30);
    await resolved;
    expect(clicks).toBe(1);
  });

  // Contract coverage: the corpus's detach log test replaces the element by
  // navigating. Pinned frames.ts restarts the attempt on the new element.
  it("logs a replaced element as detached and restarts the attempt", async () => {
    document.body.innerHTML = '<button id="a" disabled>old</button>';
    const page = createPage();
    const old = document.querySelector("button")!;
    setTimeout(() => {
      const fresh = document.createElement("button");
      fresh.id = "b";
      fresh.disabled = true;
      old.replaceWith(fresh);
    }, 150);
    const error = (await page
      .locator("button")
      .click({ timeout: 600 })
      .catch((reason: Error) => reason)) as Error;
    expect(error.message).toMatch(
      /\n {4}- waiting for element to be visible, enabled and stable\n {2}- element was detached from the DOM, retrying\n {4}- locator resolved to <button id="b" disabled><\/button>\n {2}- attempting click action\n/
    );
  });

  it("retries hidden actions until the state becomes actionable", async () => {
    document.body.innerHTML = `
      <button id="button" style="display:none">go</button>
    `;
    const page = createPage();
    let clicked = false;
    document
      .querySelector("#button")!
      .addEventListener("click", () => (clicked = true));

    window.setTimeout(() => {
      document.querySelector("#button")!.removeAttribute("style");
    }, 25);

    await page.locator("#button").click();

    expect(clicked).toBe(true);
  });

  // Pinned input.ts Mouse.move interpolates `steps` positions between the
  // pointer's previous location and the action point, the last one landing
  // exactly on it. A fresh page starts the pointer at the pinned 0,0 origin.
  it("emits interpolated mousemove positions for steps", async () => {
    document.body.innerHTML = `
      <div id="target" style="position:fixed; left:150px; top:280px; width:100px; height:40px">Click me</div>
    `;
    const page = createPage();
    const moves: [number, number][] = [];
    const record = (event: MouseEvent) =>
      moves.push([event.clientX, event.clientY]);
    document.addEventListener("mousemove", record);

    try {
      // Centerpoint at 150 + 100/2, 280 + 40/2 = 200, 300.
      await page.locator("#target").click({ steps: 5 });
    } finally {
      document.removeEventListener("mousemove", record);
    }

    expect(moves).toEqual([
      [40, 60],
      [80, 120],
      [120, 180],
      [160, 240],
      [200, 300],
    ]);
  });

  it("emits one mousemove at the action point without steps", async () => {
    document.body.innerHTML = `
      <div id="target" style="position:fixed; left:150px; top:280px; width:100px; height:40px">Click me</div>
    `;
    const page = createPage();
    const moves: [number, number][] = [];
    const record = (event: MouseEvent) =>
      moves.push([event.clientX, event.clientY]);
    document.addEventListener("mousemove", record);

    try {
      await page.locator("#target").click();
    } finally {
      document.removeEventListener("mousemove", record);
    }

    expect(moves).toEqual([[200, 300]]);
  });

  it("clicks an element inside nested closed shadow roots, which outside listeners see as the host", async () => {
    const { host, roots } = await closedShadow(
      "<button id=inner>inner</button>",
      { depth: 2 }
    );
    const page = createPage();
    const inner = roots[1].querySelector("#inner")!;
    const name = (node: EventTarget) =>
      node === window
        ? "window"
        : node === document
          ? "document"
          : (node as Element).id || (node as Node).nodeName;
    const inside: string[] = [];
    for (const type of ["pointerdown", "mousedown", "mouseup", "click"])
      inner.addEventListener(type, (event) =>
        inside.push(`${type}:${name(event.target!)}`)
      );
    const outside: string[][] = [];
    const record = (event: Event) =>
      outside.push(event.composedPath().map(name));
    document.addEventListener("click", record);

    try {
      await page.locator("closed=inner").click();
    } finally {
      document.removeEventListener("click", record);
    }

    expect(inside).toEqual([
      "pointerdown:inner",
      "mousedown:inner",
      "mouseup:inner",
      "click:inner",
    ]);
    expect(outside).toEqual([["host", "BODY", "HTML", "document", "window"]]);
    expect(roots[1].activeElement).toBe(inner);
    expect(document.activeElement).toBe(host);
  });

  it("focuses through a closed shadow root that delegates focus", async () => {
    const { host, roots } = await closedShadow(
      "<span id=label>name</span><input id=field>",
      { delegatesFocus: true }
    );
    const page = createPage();

    await page.locator("closed=label").click();

    expect(roots[0].activeElement).toBe(roots[0].querySelector("#field"));
    expect(document.activeElement).toBe(host);
  });

  describe("the caret", () => {
    const style = "<style>* { font: 16px/20px monospace }</style>";
    // Between the fifth and the sixth character of a 16px monospace line.
    const fifth = { x: 3 + 5 * 9.6, y: 10 };
    const text = (element: Element) =>
      (element as HTMLInputElement).value ?? element.innerHTML;

    it.each([
      ["<input value=12>", "123"],
      ["<input type=password value=12>", "123"],
      ["<input type=email value=12>", "123"],
      ["<input type=number value=12>", "123"],
      ["<textarea>1\n2</textarea>", "1\n23"],
      ["<div contenteditable>12</div>", "123"],
    ])("goes past the text of %s", async (html, typed) => {
      document.body.innerHTML = style + html;
      const field = document.body.lastElementChild!;
      const page = createPage();
      const box = field.getBoundingClientRect();
      await page.locator("body > :last-child").click({
        position: { x: 100, y: box.height - 8 },
      });
      await page.keyboard.type("3");
      expect(text(field)).toBe(typed);
    });

    it("goes to the paragraph and the place that was clicked", async () => {
      document.body.innerHTML = `${style}<div contenteditable><p>one</p><p>two</p></div>`;
      const page = createPage();
      await page.locator("p").nth(1).click();
      await page.keyboard.type("2");
      await page
        .locator("p")
        .nth(0)
        .click({ position: { x: 1, y: 10 } });
      await page.keyboard.type("1");
      expect(document.querySelector("div")!.innerHTML).toBe(
        "<p>1one</p><p>two2</p>"
      );
    });

    it("follows the clicks in one field, and extends with Shift", async () => {
      document.body.innerHTML = `${style}<input value="0123456789">`;
      const page = createPage();
      const input = page.locator("input");
      const element = document.querySelector("input")!;
      await input.click({ position: { x: 1, y: 10 } });
      expect([element.selectionStart, element.selectionEnd]).toEqual([0, 0]);
      await input.click({ position: fifth, modifiers: ["Shift"] });
      const { selectionStart, selectionEnd } = element;
      expect(selectionStart).toBe(0);
      expect(selectionEnd).toBeGreaterThan(3);
      expect(selectionEnd).toBeLessThan(8);
      await input.click();
      expect([element.selectionStart, element.selectionEnd]).toEqual([10, 10]);
    });

    // As in Safari before 26.2.
    it.each([
      "<input value=ab>",
      "<input type=email value=ab>",
      "<textarea>ab</textarea>",
    ])(
      "goes to the end of %s in a browser without caretPositionFromPoint",
      async (html) => {
        document.body.innerHTML = style + html;
        const field = document.body.lastElementChild as HTMLInputElement;
        field.select();
        const page = createPage();
        Object.defineProperty(document, "caretPositionFromPoint", {
          configurable: true,
          value: undefined,
        });
        try {
          await page.locator("body > :last-child").click();
        } finally {
          Reflect.deleteProperty(document, "caretPositionFromPoint");
        }
        await page.keyboard.type("X");
        expect(field.value).toBe("abX");
      }
    );

    it("goes into nested closed shadow roots", async () => {
      const { roots } = await closedShadow(
        `${style}<input id=field value=ab><div contenteditable><p>one</p><p id=second>two</p></div>`,
        { depth: 2 }
      );
      const page = createPage();
      await page.locator("closed=field").click();
      await page.keyboard.type("X");
      await page.locator("closed=second").click();
      await page.keyboard.type("Y");
      expect(roots[1].querySelector("input")!.value).toBe("abX");
      expect(roots[1].querySelector("#second")!.innerHTML).toBe("twoY");
    });

    it("stays when the page cancels the mousedown", async () => {
      document.body.innerHTML = `${style}<input value=abc>`;
      const input = document.querySelector("input")!;
      input.focus();
      input.setSelectionRange(1, 2);
      input.onmousedown = (event) => event.preventDefault();
      await createPage().locator("input").click();
      expect([input.selectionStart, input.selectionEnd]).toEqual([1, 2]);
    });

    describe("in what is selected", () => {
      /** Selects all of the last element, and logs what a click leaves selected. */
      const setup = (html: string) => {
        document.body.innerHTML = style + html;
        const element = document.body.lastElementChild as HTMLInputElement;
        element.focus();
        if (element.select) element.select();
        else getSelection()!.selectAllChildren(element);
        const log: string[] = [];
        const note = (when: string) =>
          log.push(`${when}: ${getSelection()!.toString()}`);
        for (const type of ["mousedown", "mouseup", "click"])
          window.addEventListener(type, () => note(type), { once: true });
        const click = async () => {
          await createPage()
            .locator("body > :last-child")
            .click({ position: fifth });
          note("after");
          return log;
        };
        return { element, click };
      };
      const kept = [
        "mousedown: hello world",
        "mouseup: hello world",
        "click: hello world",
        "after: hello world",
      ];

      it.each([
        ["the page's text", "<p style='margin:0 3px'>hello world</p>"],
        ["a field", '<input value="hello world">'],
        ["a textarea", "<textarea>hello world</textarea>"],
        ["an editor", "<div contenteditable>hello world</div>"],
      ])("waits for the release in %s", async (_, html) => {
        const { element, click } = setup(html);
        expect(await click()).toEqual([
          "mousedown: hello world",
          "mouseup: hello world",
          server.browser === "firefox" ? "click: " : "click: hello world",
          "after: ",
        ]);
        // Only Firefox places a caret in text that is not editable.
        if (element.localName === "p" && server.browser !== "firefox")
          return expect(getSelection()!.rangeCount).toBe(0);
        const at = element.selectionStart ?? getSelection()!.anchorOffset;
        expect(at).toBeGreaterThan(3);
        expect(at).toBeLessThan(8);
      });

      it("stays away when the page cancels the mouseup", async () => {
        const { element, click } = setup('<input value="hello world">');
        element.onmouseup = (event) => event.preventDefault();
        expect(await click()).toEqual(kept);
      });

      it("stays away on a link", async () => {
        const { click } = setup("<a href='#here'>hello world</a>");
        expect(await click()).toEqual(kept);
      });

      it("stays away when the mouse moves before the release", async () => {
        const { element } = setup("<p style='margin:0'>hello world</p>");
        const page = createPage();
        const { left, top } = element.getBoundingClientRect();
        await page.mouse.move(left + fifth.x, top + fifth.y);
        await page.mouse.down();
        await page.mouse.move(left + 80, top + fifth.y);
        await page.mouse.up();
        expect(getSelection()!.toString()).toBe("hello world");
      });

      it("leaves what the page selects during the click", async () => {
        const { element, click } = setup("<p>hello world</p>");
        const text = element.firstChild!;
        element.onclick = () =>
          getSelection()!.setBaseAndExtent(text, 0, text, 5);
        expect((await click()).at(-1)).toBe("after: hello");
      });
    });

    // A real press on a link can start a drag of it, so it selects nothing.
    it.each([
      ["", "hello world", {}],
      [" on a double click", "hello world", { clickCount: 2 }],
      [" with Shift", "hello world", { modifiers: ["Shift" as const] }],
      [" with a picture", "<img style='width:60px;height:20px'>", {}],
    ])("stays away from a link%s", async (_, content, options) => {
      document.body.innerHTML = `${style}<p>one two</p><a href="#here">${content}</a>`;
      document.querySelector("a")!.onclick = (event) => event.preventDefault();
      getSelection()!.removeAllRanges();
      const link = createPage().locator("a");
      await link.click({ position: { x: 20, y: 10 }, ...options });
      expect(getSelection()!.rangeCount).toBe(0);

      const text = document.querySelector("p")!.firstChild!;
      getSelection()!.setBaseAndExtent(text, 4, text, 7);
      await link.click({ position: { x: 20, y: 10 }, ...options });
      expect(getSelection()!.toString()).toBe("two");
    });

    it("goes into a link in an editor", async () => {
      document.body.innerHTML = `${style}<div contenteditable><a href="#here">one</a></div>`;
      const page = createPage();
      await page.locator("a").click({ position: { x: 1, y: 10 } });
      await page.keyboard.type("X");
      expect(document.querySelector("div")!.textContent).toBe("Xone");
    });

    // Only Firefox selects in a link that cannot be dragged.
    it("goes into a link that cannot be dragged only in Firefox", async () => {
      document.body.innerHTML = `${style}<a href="#here" draggable=false>hello world</a>`;
      getSelection()!.removeAllRanges();
      await createPage().locator("a").click();
      expect(getSelection()!.rangeCount).toBe(
        server.browser === "firefox" ? 1 : 0
      );
    });

    it.each(["text", "number"])(
      "leaves the content of a %s field that selects it on focus",
      async (type) => {
        document.body.innerHTML = `${style}<input type=${type} value=123>`;
        const input = document.querySelector("input")!;
        input.onfocus = () => input.select();
        const page = createPage();
        await page.locator("input").click();
        await page.keyboard.type("4");
        expect(input.value).toBe("4");
        // The focused field no longer selects its content.
        await page.locator("input").click();
        await page.keyboard.type("5");
        expect(input.value).toBe("45");
      }
    );

    it("types nothing into a part of an editor that is not editable", async () => {
      document.body.innerHTML = `<div contenteditable>to <span contenteditable=false>Ada</span> now</div>`;
      const editor = document.querySelector("div")!;
      const before = editor.innerHTML;
      const page = createPage();
      await page.locator("span").click();
      await page.keyboard.type("X");
      expect(editor.innerHTML).toBe(before);
    });

    it("selects the line of a textarea or the paragraph on a triple click", async () => {
      document.body.innerHTML = `${style}<textarea>one\ntwo</textarea><input value="one two"><div contenteditable><p>one</p><p>t<b>w</b>o</p></div>`;
      const page = createPage();
      for (const selector of ["textarea", "input", "p >> nth=1"]) {
        await page
          .locator(selector)
          .click({ clickCount: 3, position: { x: 8, y: 10 } });
        await page.keyboard.type("X");
      }
      const [area, input] = document.querySelectorAll("textarea, input");
      // Chromium and WebKit take the line's break too, as they do for a user.
      expect(text(area)).toMatch(/^X\n?two$/);
      expect(text(input)).toBe("X");
      expect(document.querySelectorAll("p")[0].textContent).toBe("one");
      expect(document.querySelectorAll("p")[1].textContent).toBe("X");
    });
  });

  it.each([
    ["a slider", "<input type=range value=0>", "fill()"],
    [
      "an open list box",
      "<select size=3><option>a<option>b<option>c</select>",
      "selectOption()",
    ],
  ])("never succeeds without changing %s", async (_, html, instead) => {
    document.body.innerHTML = html;
    const control = document.body.firstElementChild as
      HTMLInputElement | HTMLSelectElement;
    const before = control.value;
    const events: string[] = [];
    control.addEventListener("click", () => events.push("click"));
    const error = await createPage()
      .locator("body > *")
      .click()
      .then(
        () => undefined,
        (reason: Error) => reason.message
      );
    // WebKit moves a slider for a dispatched press; the others need the error.
    if (control.value === before)
      expect(error).toMatch(/^locator\.click: The press did not /);
    if (control.value === before) expect(error).toContain(instead);
    else expect(error).toBe(undefined);
    expect(events).toEqual(["click"]);
  });

  it("clicks a list box beside its options, the first of which is hidden", async () => {
    document.body.innerHTML =
      "<select size=6><option hidden>a<option>b<option>c</select>";
    const select = document.querySelector("select")!;

    await createPage()
      .locator("select")
      .click({ position: { x: 10, y: select.clientHeight - 5 } });

    expect(select.selectedIndex).toBe(-1);
  });

  // A real click there leaves the slider as it is, too.
  it.each([
    ["with its default value, in the middle", "", 0.5, "50"],
    ["of any step, in the middle", "min=0 max=1 step=any", 0.5, "0.5"],
    ["with one possible value", "min=5 max=5", 0.5, "5"],
    ["that stands upright", "style='writing-mode:vertical-lr'", 0.5, "50"],
    ["at its right end, there", "value=100", 0.99, "100"],
    ["at its left end, there", "value=0", 0.01, "0"],
    ["that runs from right to left, at its end", "dir=rtl value=100", 0, "100"],
    [
      "at its lower end, there",
      "value=100 style='writing-mode:vertical-lr'",
      0.99,
      "100",
    ],
    ["at the step nearest to the click", "step=25 value=75", 0.68, "75"],
    ["with a step that misses its end", "max=10 step=4 value=8", 0.99, "8"],
  ])("clicks a slider %s", async (_, attributes, place, value) => {
    document.body.innerHTML = `<input type=range ${attributes}>`;
    const slider = document.querySelector("input")!;
    const { width, height } = slider.getBoundingClientRect();

    await createPage()
      .locator("input")
      .click({
        position:
          width > height
            ? { x: place * width, y: height / 2 }
            : { x: width / 2, y: place * height },
      });

    expect(slider.value).toBe(value);
  });

  // A real click moves the slider there, so a click that does not must throw.
  it.each([
    ["at its right end, on the left", "value=100", 0.01],
    ["at its left end, on the right", "value=0", 0.99],
    ["from right to left at its end, on the right", "dir=rtl value=100", 0.99],
    [
      "with two values at the lower one, in the middle",
      "max=1 value=0 style='width:200px'",
      0.5,
    ],
    ["at another step than the clicked one", "step=25 value=75", 0.5],
  ])("never leaves a slider %s", async (_, attributes, place) => {
    document.body.innerHTML = `<input type=range ${attributes}>`;
    const slider = document.querySelector("input")!;
    const before = slider.value;
    const { width, height } = slider.getBoundingClientRect();
    const click = createPage()
      .locator("input")
      .click({ position: { x: place * width, y: height / 2 } });

    // WebKit moves a slider for a dispatched press.
    if (server.browser === "webkit") {
      await click;
      expect(slider.value).not.toBe(before);
    } else await expect(click).rejects.toThrow("did not move the slider");
  });

  // The thumb does not grow with the slider. Chromium's is 16 pixels wide.
  it.each([
    ["thin", "width:200px;height:12px", { x: 109, y: 6 }],
    ["thick", "width:200px;height:40px", { x: 109, y: 20 }],
    [
      "thick upright",
      "writing-mode:vertical-lr;width:40px;height:200px",
      { x: 20, y: 109 },
    ],
  ])(
    "never leaves a %s slider beside its thumb",
    async (_, style, position) => {
      document.body.innerHTML = `<input type=range style="${style}">`;
      const click = createPage().locator("input").click({ position });

      // WebKit's thumb is wider, so the click lands on it.
      if (server.browser === "webkit") await click;
      else await expect(click).rejects.toThrow("did not move the slider");
    }
  );

  // The value a click belongs to depends on the thumb's width, which is 20
  // pixels in Firefox and WebKit on a thinner slider too.
  it("clicks a thin slider near its last step", async () => {
    document.body.innerHTML = `<input type=range step=25 value=75 style="width:200px;height:10px">`;
    const slider = document.querySelector("input")!;
    const click = createPage()
      .locator("input")
      .click({ position: { x: 168, y: 5 } });

    if (server.browser === "firefox")
      await expect(click).rejects.toThrow("did not move the slider");
    else {
      await click;
      expect(slider.value).toBe(server.browser === "webkit" ? "100" : "75");
    }
  });

  // Chromium takes hold of the thumb there, and Firefox moves it to the click.
  it("clicks the thumb of a slider", async () => {
    document.body.innerHTML = `<input type=range value=53 style="width:200px">`;
    const click = createPage().locator("input").click();

    if (server.browser === "firefox")
      await expect(click).rejects.toThrow("did not move the slider");
    else await click;
  });

  it.each(["focus", "pointerup"])(
    "clicks a slider the page shifts on %s, which is no drag",
    async (type) => {
      document.body.innerHTML = `<input type=range style="position: relative">`;
      const slider = document.querySelector("input")!;
      slider.addEventListener(type, () => (slider.style.left = "12px"));

      await createPage().locator("input").click();

      expect(slider.value).toBe("50");
    }
  );

  describe("concurrent clicks", () => {
    const setup = () => {
      document.body.innerHTML = `
        <button id="x" style="position:absolute;left:300px;top:10px">X</button>
        <button id="y" style="position:absolute;left:400px;top:10px">Y</button>`;
      const clicks: string[] = [];
      for (const button of document.querySelectorAll("button"))
        button.addEventListener("click", () => clicks.push(button.id));
      return { page: createPage(), clicks };
    };

    it.each([2, 4])("delivers each of %i clicks on one element", async (n) => {
      const { page, clicks } = setup();

      const settled = await Promise.allSettled(
        Array.from({ length: n }, () => page.locator("#x").click())
      );

      expect(settled.map(({ status }) => status)).toEqual(
        Array(n).fill("fulfilled")
      );
      expect(clicks).toEqual(Array(n).fill("x"));
    });

    // The move enters every ancestor, which takes more events than one input
    // task dispatches; at these depths it ends around the press.
    it.each([119, 120, 121])(
      "delivers both of two clicks %i levels deep",
      async (depth) => {
        document.body.innerHTML = `${"<div>".repeat(depth)}<button>go</button>${"</div>".repeat(depth)}`;
        let clicks = 0;
        document.querySelector("button")!.onclick = () => clicks++;
        const page = createPage();

        await Promise.all([page.click("button"), page.click("button")]);

        expect(clicks).toBe(2);
      }
    );

    // Pinned injectedScript.ts keeps one hit-target interceptor, which the
    // later click replaces, so Playwright 1.66 usually delivers only the last
    // click; both calls still resolve. In Firefox the checks before the clicks
    // can end in different frames, and both arrive, as they do at times in
    // Playwright.
    it("delivers only the last of clicks on two elements", async () => {
      const { page, clicks } = setup();

      const settled = await Promise.allSettled([
        page.locator("#x").click(),
        page.locator("#y").click(),
      ]);

      expect(settled.map(({ status }) => status)).toEqual([
        "fulfilled",
        "fulfilled",
      ]);
      expect(
        server.browser === "firefox" ? [["y"], ["x", "y"]] : [["y"]]
      ).toContainEqual(clicks);
    });

    const setupSlider = async () => {
      document.body.innerHTML = "<input type=range><button>Save</button>";
      const page = createPage();
      const middle = async (selector: string) => {
        const box = (await page.locator(selector).boundingBox())!;
        return [box.x + box.width / 2, box.y + box.height / 2] as const;
      };
      return [page, await middle("input"), await middle("button")] as const;
    };

    it("clicks a slider and another element at once, which is no drag", async () => {
      const [page, slider, button] = await setupSlider();

      await Promise.all([
        page.mouse.click(...slider),
        page.mouse.click(...button),
      ]);
    });

    it("releases a slider as the mouse moves on, which is no drag", async () => {
      const [page, slider, button] = await setupSlider();
      await page.mouse.move(...slider);
      await page.mouse.down();

      await Promise.all([page.mouse.up(), page.mouse.move(...button)]);
    });
  });
});

describe("Page.click", () => {
  it("delegates the browser-feasible action without recursive dispatch", async () => {
    document.body.innerHTML = `<button id=button>Click</button>`;
    const page = createPage();
    const button = document.querySelector("#button")!;
    let clicks = 0;
    button.addEventListener("click", () => clicks++);

    await page.click("#button");

    expect(clicks).toBe(1);
  });
});

describe.each(["Page", "Locator"] as const)("%s.click options", (owner) => {
  it("checks trial actionability without dispatching input events", async () => {
    document.body.innerHTML = '<button id="target" disabled>Click</button>';
    const button = document.querySelector<HTMLButtonElement>("#target")!;
    const events: string[] = [];
    for (const name of [
      "pointerdown",
      "mousedown",
      "pointerup",
      "mouseup",
      "click",
    ])
      button.addEventListener(name, () => events.push(name));
    const page = createPage();
    const click =
      owner === "Page"
        ? page.click.bind(page, "#target")
        : page.locator("#target").click.bind(page.locator("#target"));
    await expect(click({ trial: true, timeout: 50 })).rejects.toThrow(
      "Timeout 50ms exceeded"
    );
    button.disabled = false;
    await click({ trial: true });
    expect(events).toEqual([]);
    await click();
    expect(events).toContain("click");
  });

  it("uses the requested padding-box position", async () => {
    document.body.innerHTML =
      '<button id="target" style="width:100px;height:60px;border:8px solid black">Click</button>';
    const button = document.querySelector<HTMLButtonElement>("#target")!;
    let point: { x: number; y: number } | undefined;
    button.addEventListener("click", (event) => {
      point = { x: event.clientX, y: event.clientY };
    });
    const page = createPage();
    const options = { position: { x: 20, y: 10 } };
    if (owner === "Page") await page.click("#target", options);
    else await page.locator("#target").click(options);
    const bounds = button.getBoundingClientRect();
    expect(point).toEqual({ x: bounds.x + 8 + 20, y: bounds.y + 8 + 10 });
  });

  it.each([false, true])(
    "scrolls an oversized target's requested point (nested: %s)",
    async (nested) => {
      document.body.innerHTML = `<div id="container" style="${nested ? "width:250px;height:200px;overflow:auto;" : ""}"><div id="target" style="margin-top:100px;width:${window.innerWidth * 3}px;height:${window.innerHeight * 3}px;border:8px solid black">Click</div></div>`;
      const button = document.querySelector<HTMLDivElement>("#target")!;
      const events: { x: number; y: number }[] = [];
      button.addEventListener("click", (event) =>
        events.push({ x: event.clientX, y: event.clientY })
      );
      const page = createPage();
      const click =
        owner === "Page"
          ? page.click.bind(page, "#target")
          : page.locator("#target").click.bind(page.locator("#target"));
      for (const position of [
        { x: 10, y: 10 },
        { x: window.innerWidth * 2, y: window.innerHeight * 2 },
      ]) {
        const before = events.length;
        await click({ position, trial: true, timeout: 1000 });
        expect(events).toHaveLength(before);
        await click({ position, timeout: 1000 });
        const bounds = button.getBoundingClientRect();
        expect(events.at(-1)).toEqual({
          x: bounds.x + 8 + position.x,
          y: bounds.y + 8 + position.y,
        });
        expect(events.at(-1)!.x).toBeGreaterThanOrEqual(0);
        expect(events.at(-1)!.x).toBeLessThan(window.innerWidth);
        expect(events.at(-1)!.y).toBeGreaterThanOrEqual(0);
        expect(events.at(-1)!.y).toBeLessThan(window.innerHeight);
      }
    }
  );
});

describe("A click beside an open popover", () => {
  const style = "position:fixed;inset:auto;margin:0;left:200px;top:200px";
  const popover = (id: string) => document.querySelector<HTMLElement>(id)!;
  const isOpen = (id: string) => popover(id).matches(":popover-open");

  it("closes it after mouseup and before the click", async () => {
    document.body.innerHTML = `<button id=out>out</button><div id=p popover style="${style}">p</div>`;
    popover("#p").showPopover();
    const log: string[] = [];
    const out = document.querySelector<HTMLElement>("#out")!;
    for (const type of ["pointerdown", "mousedown", "mouseup", "click"])
      out.addEventListener(type, (event) => {
        log.push(`${type} ${isOpen("#p")}`);
        // What the page does with the events does not matter.
        event.preventDefault();
        event.stopImmediatePropagation();
      });

    await createPage().locator("#out").click();

    expect(log).toEqual(["pointerdown true", "click false"]);
  });

  it("closes only the popovers opened from the one that is clicked", async () => {
    document.body.innerHTML =
      `<div id=q popover style="${style};top:300px">q</div>` +
      `<div id=p popover style="${style}"><p>text</p><button popovertarget=q>open</button></div>`;
    const page = createPage();
    popover("#p").showPopover();
    await page.locator("#p button").click();
    expect([isOpen("#p"), isOpen("#q")]).toEqual([true, true]);

    await page.locator("#q").click();
    expect([isOpen("#p"), isOpen("#q")]).toEqual([true, true]);
    await page.locator("#p p").click();
    expect([isOpen("#p"), isOpen("#q")]).toEqual([true, false]);
  });

  it("leaves the button that opens a popover to toggle it", async () => {
    document.body.innerHTML = `<button popovertarget=p>open</button><div id=p popover style="${style}">p</div>`;
    const page = createPage();

    await page.locator("button").click();
    expect(isOpen("#p")).toBe(true);
    await page.locator("button").click();
    expect(isOpen("#p")).toBe(false);
  });

  it("leaves a manual popover open, and any popover on a right click", async () => {
    document.body.innerHTML =
      `<button id=out>out</button><div id=m popover=manual style="${style}">m</div>` +
      `<div id=p popover style="${style};top:300px">p</div>`;
    const page = createPage();
    popover("#m").showPopover();
    popover("#p").showPopover();

    await page.locator("#out").click({ button: "right" });
    expect([isOpen("#m"), isOpen("#p")]).toEqual([true, true]);
    await page.locator("#out").click();
    expect([isOpen("#m"), isOpen("#p")]).toEqual([true, false]);
  });

  it.each([
    ["left", "right", "left", "right"],
    ["left", "right", "right", "left"],
    ["right", "left", "left", "right"],
    ["right", "left", "right", "left"],
  ] as const)(
    "leaves it open for overlapping buttons: %s and %s down, %s and %s up",
    async (down, down2, up, up2) => {
      document.body.innerHTML = `<div id=p popover style="${style}">p</div>`;
      popover("#p").showPopover();
      const { mouse } = createPage();
      await mouse.move(20, 20);

      await mouse.down({ button: down });
      await mouse.down({ button: down2 });
      await mouse.up({ button: up });
      await mouse.up({ button: up2 });
      const overlapped = isOpen("#p");
      await mouse.down();
      await mouse.up();

      expect([overlapped, isOpen("#p")]).toEqual([true, false]);
    }
  );
});

describe("A click on the backdrop of a modal dialog", () => {
  it.each([
    ["leaves it open", "", true, ["click"]],
    [
      "closes one with closedby=any, without a click",
      "closedby=any",
      false,
      [],
    ],
  ])("%s", async (_, attribute, open, clicks) => {
    document.body.innerHTML = `<dialog ${attribute}><input></dialog>`;
    const dialog = document.querySelector("dialog")!;
    const log: string[] = [];
    const record = () => log.push("click");
    document.addEventListener("click", record);
    dialog.showModal();
    try {
      const page = createPage();
      await page.locator("input").click();
      expect(dialog.open).toBe(true);
      log.length = 0;
      await page.mouse.click(3, 3);
    } finally {
      document.removeEventListener("click", record);
    }

    expect(dialog.open).toBe(open);
    expect(log).toEqual(clicks);
  });
});
