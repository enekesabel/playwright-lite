import { afterEach, describe, expect, it } from "vitest";
import { server } from "vitest/browser";

import { createPage } from "../../src/index";

let listeners = new AbortController();

afterEach(() => {
  listeners.abort();
  listeners = new AbortController();
  document.body.innerHTML = "";
});

/** Absolutely placed boxes, so every drag below hits a known element. */
const box = (name: string, left: number, attributes = "") =>
  `<div id=${name} ${attributes} style="position: absolute; left: ${left}px; top: 10px; width: 80px; height: 80px"></div>`;

const DRAG_EVENTS = [
  "dragstart",
  "drag",
  "dragenter",
  "dragover",
  "dragleave",
  "drop",
  "dragend",
] as const;

/**
 * Each adapter-dispatched event of `types` on the document, as
 * `type@id`, followed by what `details` adds, until the test ends.
 */
function record(
  types: readonly string[],
  details: (event: DragEvent) => string = () => ""
) {
  const log: string[] = [];
  for (const type of types)
    document.addEventListener(
      type,
      (event) => {
        if (event.isTrusted) return;
        const detail = details(event as DragEvent);
        log.push(
          `${type}@${(event.target as Element).id}${detail ? ` ${detail}` : ""}`
        );
      },
      { capture: true, signal: listeners.signal }
    );
  return log;
}

/** Makes `id` accept a drop, running `onDragOver` in its `dragover`. */
function accept(id: string, onDragOver: (event: DragEvent) => void = () => {}) {
  const target = document.getElementById(id)!;
  target.addEventListener("dragover", (event) => {
    event.preventDefault();
    onDragOver(event);
  });
  target.addEventListener("drop", (event) => event.preventDefault());
}

const effects = (event: DragEvent) =>
  `${event.dataTransfer!.effectAllowed}/${event.dataTransfer!.dropEffect}`;

/** A slider with room to its right to drag to. */
const slider = (attributes = "") =>
  `<input type=range ${attributes} style="position: absolute; left: 10px; top: 10px; width: 200px; margin: 0">${box("end", 300)}`;

describe("Locator.dragTo", () => {
  it("throws for a slider the drag leaves where it was pressed, unless the page moves it", async () => {
    document.body.innerHTML = slider();
    const page = createPage();
    const input = page.locator("input");
    const end = page.locator("#end");
    await expect(input.dragTo(end)).rejects.toThrow(
      "locator.dragTo: The drag did not move the slider, because the browser moves it only for real mouse input. Set its value with fill() instead."
    );

    document.addEventListener(
      "pointermove",
      (event) => {
        if (event.buttons) document.querySelector("input")!.value = "80";
      },
      { signal: listeners.signal }
    );
    await input.dragTo(end);
    expect(await input.inputValue()).toBe("80");
  });

  it("throws for a slider that at most the press moved", async () => {
    document.body.innerHTML = slider("value=0");
    const page = createPage();

    // WebKit moves the slider for the press, the others not even for that.
    await expect(
      page.locator("input").dragTo(page.locator("#end"))
    ).rejects.toThrow(
      /^locator\.dragTo: The (?:press|drag) did not move the slider, /
    );
  });

  it.each<[string, string, (input: HTMLInputElement) => void]>([
    ["with one possible value", "min=5 max=5", () => {}],
    ["with a step larger than its range", "max=5 step=10", () => {}],
    [
      "the page replaces on the way",
      "",
      (input) => input.replaceWith(input.cloneNode()),
    ],
    ["the page disables on the way", "", (input) => (input.disabled = true)],
  ])("drags a slider %s", async (_, attributes, onMove) => {
    document.body.innerHTML = slider(attributes);
    const input = document.querySelector("input")!;
    document.addEventListener(
      "pointermove",
      (event) => {
        if (event.buttons && input.isConnected) onMove(input);
      },
      { signal: listeners.signal }
    );
    const page = createPage();

    await page.locator("input").dragTo(page.locator("#end"));
  });

  // A real drag there leaves the slider as it is, too.
  it.each([
    ["maximum", "value=100", "100"],
    ["minimum", "value=0 dir=rtl", "0"],
    ["last step, which misses its end,", "max=10 step=4 value=8", "8"],
  ])("drags a slider at its %s past the end", async (_, attributes, value) => {
    document.body.innerHTML = slider(attributes);
    const page = createPage();

    await page
      .locator("input")
      .dragTo(page.locator("#end"), { sourcePosition: { x: 198, y: 8 } });

    expect(await page.locator("input").inputValue()).toBe(value);
  });

  it("drags a slider less far than its next step", async () => {
    document.body.innerHTML = slider("min=1 max=5");
    const page = createPage();
    const input = page.locator("input");

    await input.dragTo(input, { targetPosition: { x: 120, y: 8 } });

    expect(await input.inputValue()).toBe("3");
  });

  // A real drag puts the thumb's middle where the mouse is, not where it would
  // be if the thumb kept its distance to the mouse.
  it.each([
    ["thin", "", { x: 107, y: 8 }, { x: 124, y: 8 }],
    ["thick", "height: 40px", { x: 107, y: 20 }, { x: 124, y: 20 }],
    ["thick", "height: 40px", { x: 109, y: 20 }, { x: 126, y: 20 }],
  ])(
    "throws for a %s slider dragged from beside its middle to the next step",
    async (_, style, sourcePosition, targetPosition) => {
      document.body.innerHTML = `<input type=range step=25 style="width: 200px; margin: 0; ${style}">`;
      const input = createPage().locator("input");

      await expect(
        input.dragTo(input, { sourcePosition, targetPosition })
      ).rejects.toThrow("did not move the slider");
    }
  );

  // Firefox and WebKit draw a thumb of 20 pixels on a thinner slider too, and
  // Chromium one of 16, so the same place can belong to another value.
  it("drags a thin slider close to its next step", async () => {
    document.body.innerHTML = `<input type=range step=25 value=75 style="width: 200px; height: 10px; margin: 0">`;
    const input = createPage().locator("input");
    const drag = input.dragTo(input, {
      sourcePosition: { x: 145, y: 5 },
      targetPosition: { x: 168, y: 5 },
    });

    if (server.browser === "chromium") {
      await drag;
      expect(await input.inputValue()).toBe("75");
    } else await expect(drag).rejects.toThrow("did not move the slider");
  });

  it.each([
    ["maximum", 100, 199, 190],
    ["minimum", 0, 1, 10],
  ])(
    "drags a thin slider at its %s to 10 pixels from its end",
    async (_, value, from, to) => {
      document.body.innerHTML = `<input type=range value=${value} style="width: 200px; height: 10px; margin: 0">`;
      const input = createPage().locator("input");

      const drag = input.dragTo(input, {
        sourcePosition: { x: from, y: 5 },
        targetPosition: { x: to, y: 5 },
      });

      // Chromium's narrower thumb stands closer to the end.
      if (server.browser === "chromium")
        await expect(drag).rejects.toThrow("did not move the slider");
      else {
        await drag;
        expect(await input.inputValue()).toBe(String(value));
      }
    }
  );

  // WebKit moves the slider for the press already.
  it("drags a slider by the edge of its thumb to where its middle stands", async () => {
    document.body.innerHTML = slider();
    const input = createPage().locator("input");
    const drag = input.dragTo(input, {
      sourcePosition: { x: 107, y: 8 },
      targetPosition: { x: 100, y: 8 },
    });

    if (server.browser === "chromium") {
      await drag;
      expect(await input.inputValue()).toBe("50");
    } else await expect(drag).rejects.toThrow("did not move the slider");
  });

  // The inner half of the thumb. Chromium takes hold of it for a real press and
  // leaves it alone for this one; the others move it to the press.
  it("drags a slider at its maximum past that end by any part of its thumb", async () => {
    document.body.innerHTML = slider("value=100");
    const page = createPage();
    const drag = page
      .locator("input")
      .dragTo(page.locator("#end"), { sourcePosition: { x: 186, y: 8 } });

    if (server.browser === "chromium") await drag;
    else await expect(drag).rejects.toThrow("did not move the slider");
  });

  it.each<[string, string, (page: ReturnType<typeof createPage>) => unknown]>([
    [
      "a right click",
      "",
      (page) => page.locator("#end").click({ button: "right" }),
    ],
    ["mouse.up()", "", (page) => page.mouse.up()],
    [
      "mouse.up() after a press beside its thumb",
      "value=0",
      (page) => page.mouse.up(),
    ],
  ])(
    "leaves no slider error behind for %s when it times out",
    async (_, attributes, later) => {
      document.body.innerHTML = slider(attributes);
      const page = createPage();
      document.addEventListener(
        "pointerup",
        () => {
          const until = performance.now() + 600;
          while (performance.now() < until);
        },
        { once: true, signal: listeners.signal }
      );
      await expect(
        page.locator("input").dragTo(page.locator("#end"), { timeout: 500 })
      ).rejects.toThrow("Timeout 500ms exceeded");

      await later(page);
    }
  );

  it("leaves the slider error to the mouse.up() that ends it when it times out before its release", async () => {
    document.body.innerHTML = slider();
    const page = createPage();
    await expect(
      page.locator("input").dragTo(page.locator("#none"), { timeout: 200 })
    ).rejects.toThrow("Timeout 200ms exceeded");
    await page.mouse.move(180, 18);

    await expect(page.mouse.up()).rejects.toThrow("did not move the slider");
  });

  // Contract coverage: the pinned drop-effect test sets dropEffect in every
  // dragover; these are the operations Chromium chooses when none is set.
  it.each([
    ["uninitialized", "copy"],
    ["copyMove", "move"],
    ["linkMove", "move"],
    ["copyLink", "copy"],
    ["none", "none"],
  ])(
    "reads the effects Chromium reports when the source allows %s and no dragover sets one",
    async (effectAllowed, operation) => {
      document.body.innerHTML =
        box("src", 10, "draggable=true") + box("t", 150);
      accept("t");
      document.getElementById("src")!.addEventListener("dragstart", (event) => {
        if (effectAllowed !== "uninitialized")
          event.dataTransfer!.effectAllowed = effectAllowed as "all";
      });
      const log = record(
        ["dragstart", "dragenter", "drop", "dragend"],
        effects
      );
      const page = createPage();

      await page.locator("#src").dragTo(page.locator("#t"));

      const target = effectAllowed === "uninitialized" ? "all" : effectAllowed;
      expect(log).toEqual([
        "dragstart@src uninitialized/none",
        `dragenter@t ${target}/${operation}`,
        ...(operation === "none" ? [] : [`drop@t ${target}/${operation}`]),
        `dragend@src ${effectAllowed}/${operation}`,
      ]);
    }
  );

  // Contract coverage: no pinned drag test captures the pointer. Playwright's
  // Chromium leaves the handle at 165px for the same drag.
  it("drags a non-draggable handle that captures the pointer, as a pointer drag on the mouse", async () => {
    document.body.innerHTML = box("h", 10) + box("t", 200);
    const handle = document.getElementById("h")!;
    let offset = 0;
    handle.addEventListener("pointerdown", (event) => {
      handle.setPointerCapture(event.pointerId);
      offset = event.clientX - handle.offsetLeft;
    });
    handle.addEventListener("pointermove", (event) => {
      if (handle.hasPointerCapture(event.pointerId))
        handle.style.left = `${event.clientX - offset}px`;
    });
    const page = createPage();

    await page
      .locator("#h")
      .dragTo(page.locator("#t"), { targetPosition: { x: 5, y: 5 } });

    expect(handle.style.left).toBe("165px");
    expect(handle.hasPointerCapture(1)).toBe(false);
  });

  // Contract coverage: no pinned test writes the effects outside the events
  // Chromium lets change them.
  it("keeps effectAllowed from dragstart and ignores a dropEffect Chromium does not know", async () => {
    document.body.innerHTML = box("src", 10, "draggable=true") + box("t", 150);
    const seen: string[] = [];
    accept("t", (event) => {
      event.dataTransfer!.effectAllowed = "link";
      event.dataTransfer!.dropEffect = "bogus" as "copy";
      seen.push(effects(event));
      event.dataTransfer!.dropEffect = "move";
    });
    document
      .getElementById("src")!
      .addEventListener(
        "dragstart",
        (event) => (event.dataTransfer!.effectAllowed = "move")
      );
    const log = record(["drop", "dragend"], effects);
    const page = createPage();

    await page.locator("#src").dragTo(page.locator("#t"));

    expect(seen).toEqual(["move/move"]);
    expect(log).toEqual(["drop@t move/move", "dragend@src move/move"]);
  });

  // Contract coverage: the pinned tests assert only whether a refused drop
  // happened, not the events that end it.
  it("ends a drop no dragover accepts with drag, dragleave and dragend", async () => {
    document.body.innerHTML = box("src", 10, "draggable=true") + box("t", 150);
    const log = record(DRAG_EVENTS, effects);
    const page = createPage();

    await page.locator("#src").dragTo(page.locator("#t"));

    expect(log).toEqual([
      "dragstart@src uninitialized/none",
      "drag@src uninitialized/none",
      "dragenter@t all/copy",
      "dragover@t all/copy",
      "drag@src uninitialized/none",
      "dragleave@t all/none",
      "dragend@src uninitialized/none",
    ]);
  });

  // Contract coverage: the pinned tweened-drag tests drag no draggable
  // element, and no pinned test drags across targets.
  it("fires drag on the source before each new target, and every other dragover over the same one", async () => {
    document.body.innerHTML =
      box("src", 10, "draggable=true") + box("a", 110) + box("b", 190);
    accept("b");
    const log = record(DRAG_EVENTS, (event) =>
      event.type === "dragenter" || event.type === "dragleave"
        ? `<${(event.relatedTarget as Element | null)?.id ?? ""} ${event.clientX}`
        : `${event.clientX}`
    );
    const page = createPage();

    await page.locator("#src").dragTo(page.locator("#b"), {
      sourcePosition: { x: 10, y: 10 },
      targetPosition: { x: 70, y: 10 },
      steps: 4,
    });

    expect(log).toEqual([
      "dragstart@src 20",
      "drag@src 80",
      "dragenter@src < 80",
      "drag@src 140",
      "dragenter@a <src 140",
      "dragleave@src <a 140",
      "drag@src 200",
      "dragenter@b <a 200",
      "dragleave@a <b 200",
      "dragover@b 260",
      "drag@src 260",
      "dragover@b 260",
      "drop@b 260",
      "dragend@src 260",
    ]);
  });

  // Contract coverage: a documented difference; Chromium protects the data
  // outside dragstart and drop.
  it("reads and writes the data in every drag event", async () => {
    document.body.innerHTML = box("src", 10, "draggable=true") + box("t", 150);
    accept("t", (event) =>
      event.dataTransfer!.setData("late", "set in dragover")
    );
    document
      .getElementById("src")!
      .addEventListener("dragstart", (event) =>
        event.dataTransfer!.setData("text/plain", "payload")
      );
    const log = record(
      ["dragenter", "dragover", "drop", "dragend"],
      (event) =>
        `${event.dataTransfer!.getData("text/plain")},${event.dataTransfer!.getData("late")}`
    );
    const page = createPage();

    await page.locator("#src").dragTo(page.locator("#t"));

    expect(log).toEqual([
      "dragenter@t payload,",
      "dragover@t payload,",
      "drop@t payload,set in dragover",
      "dragend@src payload,set in dragover",
    ]);
  });

  // Contract coverage: a documented difference; the browser's default drop
  // handling accepts a drop on an editable element and inserts the text.
  it("drops nothing on an editable element whose dragover is not canceled", async () => {
    document.body.innerHTML =
      box("src", 10, "draggable=true") +
      '<input id=field style="position: absolute; left: 150px; top: 10px; width: 80px">';
    document
      .getElementById("src")!
      .addEventListener("dragstart", (event) =>
        event.dataTransfer!.setData("text/plain", "payload")
      );
    const log = record(["drop", "dragleave"]);
    const page = createPage();

    await page.locator("#src").dragTo(page.locator("#field"));

    expect(log).toEqual(["dragleave@field"]);
    expect(document.querySelector("input")!.value).toBe("");
  });

  // Contract coverage: a documented difference; the browser adds a dragged
  // link's URL to the data.
  it("drags a link with no data unless dragstart sets it", async () => {
    document.body.innerHTML =
      '<a id=link href="#dragged" style="position: absolute; left: 10px; top: 10px; font-size: 40px">link</a>' +
      box("t", 150);
    accept("t");
    const log = record(["drop"], (event) =>
      JSON.stringify(Array.from(event.dataTransfer!.types))
    );
    const page = createPage();

    await page.locator("#link").dragTo(page.locator("#t"));

    expect(log).toEqual(["drop@t []"]);
  });

  // Contract coverage: no pinned drag test runs a trial.
  it("drags nothing in a trial run, whose press the page does not see", async () => {
    document.body.innerHTML = box("src", 10, "draggable=true") + box("t", 150);
    accept("t");
    const log = record([...DRAG_EVENTS, "mousedown", "mouseup"]);
    const page = createPage();

    await page.locator("#src").dragTo(page.locator("#t"), { trial: true });

    expect(log).toEqual([]);
  });

  // Contract coverage: no pinned drag test covers its target.
  it("retries while another element receives the drop point, and drops through it with force", async () => {
    document.body.innerHTML =
      box("src", 10, "draggable=true") +
      box("t", 150) +
      '<div id=cover style="position: absolute; left: 140px; top: 0; width: 120px; height: 120px"></div>';
    accept("cover");
    const log = record(["dragstart", "drop"]);
    const page = createPage();

    await page.locator("#src").dragTo(page.locator("#t"), {
      force: true,
      targetPosition: { x: 40, y: 40 },
    });
    await expect(
      page.locator("#src").dragTo(page.locator("#t"), { timeout: 300 })
    ).rejects.toThrow(
      /locator\.dragTo: Timeout 300ms exceeded\..*<div id="cover"><\/div> intercepts pointer events/s
    );

    expect(log).toEqual(["dragstart@src", "drop@cover"]);
  });

  // Contract coverage: no pinned drag test times out.
  it("logs the source's steps before the target's when it times out", async () => {
    document.body.innerHTML = box("src", 10);
    const page = createPage();

    const error: Error = await page
      .locator("#src")
      .dragTo(page.locator("#missing"), { timeout: 300 })
      .catch((error) => error);

    expect(error.message).toMatch(
      /^locator\.dragTo: Timeout 300ms exceeded\.[^]*\n {2}- waiting for locator\('#src'\)\n[^]*\n {4}- performing move and down action\n[^]*\n {2}- waiting for locator\('#missing'\)$/
    );
  });

  // Contract coverage: no pinned test uses the mouse after a failed drag. As
  // in Playwright, the button stays down.
  it("leaves the button down when it fails, and the next click still sends pointerdown", async () => {
    document.body.innerHTML = box("src", 10) + box("menu", 150);
    const log: string[] = [];
    const menu = document.getElementById("menu")!;
    for (const type of ["pointerdown", "pointerup", "click"] as const)
      menu.addEventListener(type, (event) =>
        log.push(`${type} ${event.buttons}`)
      );
    const page = createPage();

    await expect(
      page.locator("#src").dragTo(page.locator("#missing"), { timeout: 200 })
    ).rejects.toThrow();
    await page.locator("#menu").click();

    expect(log).toEqual(["pointerdown 1", "pointerup 0", "click 0"]);
  });

  // Contract coverage: this package's error for a target that is no locator.
  it("rejects a target that is not a locator", async () => {
    document.body.innerHTML = box("src", 10, "draggable=true");
    const page = createPage();

    await expect(page.locator("#src").dragTo("#t" as never)).rejects.toThrow(
      "locator.dragTo: target: expected an PlaywrightLite Locator, got string"
    );
  });
});
