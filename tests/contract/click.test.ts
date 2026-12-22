/* eslint-disable @typescript-eslint/no-explicit-any -- intentional casts to test runtime validation */
import { describe, expect, it } from "vitest";
import { server } from "vitest/browser";

import { createPage } from "../../src/index";
import { closedShadow } from "./closedShadow";
import { withLocked } from "./lockedProperty";

describe("Locator.click", () => {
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
      await createPage().locator("button").click({ timeout: 1000 });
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
      await createPage().locator("button").click({ timeout: 500 });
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

    await expect(page.locator("#hidden").click()).rejects.toThrow(
      /Timeout 1000ms exceeded.*not visible/
    );
    await expect(page.locator("#disabled").click()).rejects.toThrow(
      /Timeout 1000ms exceeded.*not enabled/
    );
    expect(events).toEqual([]);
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
      page.locator("#disabled").click({ trial: true })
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
