import type { Page } from "@playwright/test";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createPage } from "../../src/index";

// Each page owns its highlights, so a test cleans up by closing its own pages.
const pages: Page[] = [];
function newPage() {
  const page = createPage();
  pages.push(page);
  return page;
}

afterEach(async () => {
  for (const page of pages.splice(0)) await page.close();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

/**
 * The connected highlight boxes, read through the overlay's closed shadow
 * root without changing its mode.
 */
function observeHighlights() {
  const roots: ShadowRoot[] = [];
  const attachShadow = Element.prototype.attachShadow;
  vi.spyOn(Element.prototype, "attachShadow").mockImplementation(function (
    this: Element,
    options: ShadowRootInit
  ) {
    const root = attachShadow.call(this, options);
    if (this.localName === "x-pw-glass") roots.push(root);
    return root;
  });
  return () =>
    roots.flatMap((root) =>
      Array.from(root.querySelectorAll<HTMLElement>("x-pw-highlight")).filter(
        (element) => element.isConnected
      )
    );
}

const lime = "rgb(0, 255, 0)";
const colors = (elements: HTMLElement[]) =>
  elements.map((element) => getComputedStyle(element).backgroundColor);

describe("Locator.hideHighlight", () => {
  it("removes only its own overlay, leaving others", async () => {
    const highlights = observeHighlights();
    document.body.innerHTML =
      '<button id="first">One</button><button id="second">Two</button>';
    const page = newPage();
    const first = page.locator("#first");
    const second = page.locator("#second");
    await first.highlight();
    await second.highlight();
    await expect.poll(() => highlights().length).toBe(2);

    await second.hideHighlight();

    await expect.poll(() => highlights().length).toBe(1);
  });

  it("leaves another page's highlight of the same selector", async () => {
    const highlights = observeHighlights();
    document.body.innerHTML = '<button id="a">A</button>';
    const mine = newPage();
    const other = newPage();
    await mine.locator("#a").highlight({ style: "background-color: red" });
    await other.locator("#a").highlight({ style: "background-color: lime" });
    await expect.poll(() => highlights().length).toBe(2);

    await mine.locator("#a").hideHighlight();

    await expect.poll(() => colors(highlights())).toEqual([lime]);
  });
});

describe("Page.hideHighlight", () => {
  it("removes every overlay on the page", async () => {
    const highlights = observeHighlights();
    document.body.innerHTML =
      '<button id="first">One</button><button id="second">Two</button>';
    const page = newPage();

    await page.locator("#first").highlight();
    await page.locator("#second").highlight();
    await expect.poll(() => highlights().length).toBe(2);

    await page.hideHighlight();

    await expect.poll(() => highlights().length).toBe(0);
  });

  it("leaves another page's highlights, including of the same selector", async () => {
    const highlights = observeHighlights();
    document.body.innerHTML =
      '<button id="first">One</button><button id="second">Two</button>';
    const mine = newPage();
    const other = newPage();
    const red = { style: "background-color: red" };
    const green = { style: "background-color: lime" };
    await mine.locator("#first").highlight(red);
    await mine.locator("#second").highlight(red);
    await other.locator("#first").highlight(green);
    await other.locator("#second").highlight(green);
    await expect.poll(() => highlights().length).toBe(4);

    await mine.hideHighlight();

    await expect.poll(() => colors(highlights())).toEqual([lime, lime]);
  });
});
