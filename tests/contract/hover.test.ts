import { describe, expect, it } from "vitest";

import { createPage } from "../../src/index";

describe("Locator.hover", () => {
  it("scrolls into view honoring modifiers and position", async () => {
    document.body.innerHTML =
      '<div style="height:120px;overflow:auto"><button style="margin-top:3000px">go</button></div>';
    const page = createPage();
    const container = document.querySelector("div")!;
    await page
      .locator("button")
      .hover({ modifiers: ["Shift"], position: { x: 4, y: 4 } });
    expect(container.scrollTop).toBeGreaterThan(0);
  });

  it("scrolls the target into view and emits hover events", async () => {
    document.body.innerHTML = `<div id=scrollport style="height:100px;overflow:auto"><button id=button style="margin-top:1500px">Hover</button></div>`;
    const page = createPage();
    const button = document.querySelector("#button") as HTMLButtonElement;
    const scrollport = document.querySelector("#scrollport")!;
    const events: string[] = [];
    button.addEventListener("pointerover", () => events.push("pointerover"));
    button.addEventListener("mouseover", () => events.push("mouseover"));

    await page.locator("#button").hover();

    expect(scrollport.scrollTop).toBeGreaterThan(0);
    expect(events).toEqual(["pointerover", "mouseover"]);
  });
});

describe("Page.hover", () => {
  it("delegates without re-entering a target the pointer already hovers", async () => {
    document.body.innerHTML = `
      <button id=button>Click</button>
      <input id=input />
    `;
    const page = createPage();
    const button = document.querySelector("#button")!;
    let hovers = 0;
    // Count adapter-dispatched events only: the browser fires its own
    // mouseover when the real cursor happens to rest over the new button.
    button.addEventListener("mouseover", (event) => {
      if (!event.isTrusted) hovers++;
    });

    await page.click("#button");
    await page.fill("#input", "a");
    await page.press("#input", "b");
    await page.type("#input", "cd");
    await page.focus("#input");
    await page.hover("#button");

    // Keyboard focus does not move the pointer or re-enter this button.
    expect(hovers).toBe(1);
  });
});

describe("Several pages of one document", () => {
  // Contract coverage: pinned tests drive a document with one Page. Two
  // Playwright clients connected to one Chromium page get the same events.
  it.each(["open", "closed"])(
    "leaves the element another page hovers, with that page %s",
    async (state) => {
      const box = (id: string, left: number) =>
        `<div id=${id} style="position:absolute;left:${left}px;top:10px;width:80px;height:80px"></div>`;
      document.body.innerHTML = box("menu", 10) + box("other", 150);
      const menu = document.querySelector("#menu")!;
      const log: string[] = [];
      for (const type of [
        "pointerenter",
        "pointerleave",
        "mouseenter",
        "mouseleave",
      ])
        menu.addEventListener(type, (event) => {
          if (!event.isTrusted) log.push(type);
        });
      const first = createPage();
      const second = createPage();

      await first.locator("#menu").hover();
      if (state === "closed") await first.close();
      await second.locator("#menu").hover();
      await second.locator("#other").click();

      expect(log).toEqual([
        "pointerenter",
        "mouseenter",
        "pointerleave",
        "mouseleave",
      ]);
    }
  );

  // Contract coverage: as above. Two clients keep the menu hovered too, and
  // leave it once a wheel scrolls it from under the mouse.
  it("keeps the element another page hovers until a wheel scrolls it away", async () => {
    document.body.innerHTML = `
      <div style="height:3000px"></div>
      <div id=menu style="position:absolute;left:10px;top:10px;width:80px;height:200px"></div>`;
    const log: string[] = [];
    for (const type of ["mouseenter", "mouseleave"])
      document.querySelector("#menu")!.addEventListener(type, (event) => {
        if (!event.isTrusted) log.push(type);
      });
    await createPage().locator("#menu").hover();
    const second = createPage();

    await second.mouse.wheel(0, 20);
    const small = [...log];
    await second.mouse.wheel(0, 400);
    window.scrollTo(0, 0);

    expect(small).toEqual(["mouseenter"]);
    expect(log).toEqual(["mouseenter", "mouseleave"]);
  });
});
