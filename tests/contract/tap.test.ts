import { afterEach, describe, expect, it } from "vitest";

import { createPage } from "../../src/index";
import { emulateTouch } from "./touch";

let listeners = new AbortController();

afterEach(() => {
  listeners.abort();
  listeners = new AbortController();
  document.body.innerHTML = "";
});

/** Each of `types` the adapter fires on the document, as `type@id`, until the test ends. */
function record(types: string[]) {
  const log: string[] = [];
  for (const type of types)
    document.addEventListener(
      type,
      (event) => {
        if (!event.isTrusted)
          log.push(`${type}@${(event.target as Element).id}`);
      },
      { signal: listeners.signal }
    );
  return log;
}

describe("Locator.tap", () => {
  // Contract coverage: the pinned hasTouch test lives in
  // browsercontext-viewport.spec.ts, which the corpus cannot load.
  it("rejects without touch points, with Playwright's tap error", async () => {
    document.body.innerHTML = "<button id=a>a</button>";
    const page = createPage();
    const log = record(["pointerdown", "touchstart", "click"]);

    await expect(page.locator("#a").tap()).rejects.toThrow(
      "locator.tap: The page does not support tap. Use hasTouch context option to enable touch support."
    );
    expect(log).toEqual([]);
  });

  // Contract coverage: the pinned test that waits for a hidden element taps
  // an ElementHandle and never waits for enabled.
  // Pinned checks touch support in its server task before the first browser
  // round trip, so even a timeout that expires at once reports it.
  it("reports missing touch support before an out-of-range timeout", async () => {
    document.body.innerHTML = "<button id=a>a</button>";
    const page = createPage();

    await expect(page.locator("#a").tap({ timeout: -1 })).rejects.toThrow(
      "locator.tap: The page does not support tap. Use hasTouch context option to enable touch support."
    );
  });

  it("waits until the element is visible and enabled, then taps it", async () => {
    emulateTouch();
    document.body.innerHTML =
      '<button id=a disabled style="display: none">a</button>';
    const page = createPage();
    const button = document.querySelector("button")!;
    const log = record(["touchstart", "click"]);

    const tapping = page.locator("#a").tap();
    await new Promise((resolve) => setTimeout(resolve, 50));
    button.style.display = "block";
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(log).toEqual([]);
    button.disabled = false;
    await tapping;

    expect(log).toEqual(["touchstart@a", "click@a"]);
  });

  // Contract coverage: no pinned tap test covers the tap point.
  it("retries while another element receives the tap point, and taps through it with force", async () => {
    emulateTouch();
    document.body.innerHTML = `
      <button id=a style="position: absolute; left: 10px; top: 10px; width: 80px; height: 40px">a</button>
      <div id=cover style="position: absolute; left: 0; top: 0; width: 200px; height: 100px"></div>`;
    const page = createPage();
    const log = record(["touchstart", "click"]);

    await page.locator("#a").tap({ force: true });
    await expect(page.locator("#a").tap({ timeout: 300 })).rejects.toThrow(
      /Timeout 300ms exceeded.*<div id="cover"><\/div> intercepts pointer events/s
    );
    setTimeout(() => document.getElementById("cover")!.remove(), 50);
    await page.locator("#a").tap();

    expect(log).toEqual([
      "touchstart@cover",
      "click@cover",
      "touchstart@a",
      "click@a",
    ]);
  });

  // Contract coverage: no pinned tap test passes `position`.
  it("taps at `position` relative to the element", async () => {
    emulateTouch();
    document.body.innerHTML =
      '<div id=a style="position: absolute; left: 10px; top: 20px; width: 80px; height: 40px"></div>';
    const page = createPage();
    const points: string[] = [];
    document.addEventListener(
      "touchstart",
      (event) =>
        points.push(`${event.touches[0].clientX},${event.touches[0].clientY}`),
      { once: true }
    );

    await page.locator("#a").tap({ position: { x: 5, y: 7 } });

    expect(points).toEqual(["15,27"]);
  });

  it("reports no slider error of a mouse drag that timed out before it", async () => {
    emulateTouch();
    document.body.innerHTML = `
      <input type=range style="display: block; width: 200px; margin: 0">
      <button style="margin-left: 300px">a</button>`;
    const page = createPage();
    const button = page.locator("button");
    document.addEventListener(
      "pointerup",
      () => {
        const until = performance.now() + 600;
        while (performance.now() < until);
      },
      { once: true, signal: listeners.signal }
    );
    await expect(
      page.locator("input").dragTo(button, { timeout: 500 })
    ).rejects.toThrow("Timeout 500ms exceeded");

    await button.tap();
  });
});

describe("A tap beside an open popover", () => {
  it.each([
    ["closes it", "", false],
    ["leaves it open when touchstart is canceled", "touchstart", true],
  ])("%s", async (_, canceled, open) => {
    emulateTouch();
    document.body.innerHTML =
      "<button>out</button><div popover style='inset:auto;left:200px;top:200px'>p</div>";
    const popover = document.querySelector<HTMLElement>("[popover]")!;
    if (canceled)
      document
        .querySelector("button")!
        .addEventListener(canceled, (event) => event.preventDefault());
    popover.showPopover();

    await createPage().locator("button").tap();

    expect(popover.matches(":popover-open")).toBe(open);
  });
});

describe("Page.tap", () => {
  // Contract coverage: as for Locator.tap, under the Page's name.
  it("rejects without touch points, with Playwright's tap error", async () => {
    document.body.innerHTML = "<button id=a>a</button>";
    const page = createPage();

    await expect(page.tap("#a")).rejects.toThrow(
      "page.tap: The page does not support tap. Use hasTouch context option to enable touch support."
    );
  });
});
