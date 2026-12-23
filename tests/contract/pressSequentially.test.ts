import { describe, expect, it } from "vitest";

import { createPage } from "../../src/index";
import { closedShadow } from "./closedShadow";

describe("Locator.pressSequentially", () => {
  it("types sequentially after clearing", async () => {
    document.body.innerHTML = `<input id=input value=before />`;
    const page = createPage();
    const input = document.querySelector("#input") as HTMLInputElement;

    await page.locator("#input").clear();
    await page.locator("#input").pressSequentially("abc");

    expect(input.value).toBe("abc");
  });

  it("types literal spaces and arbitrary Unicode without relaxing press key validation", async () => {
    document.body.innerHTML = `<input id=input />`;
    const page = createPage();
    const input = document.querySelector("#input") as HTMLInputElement;

    await page.locator("#input").pressSequentially("hello world café 😀");

    expect(input.value).toBe("hello world café 😀");
    await expect(page.locator("#input").press("NotAKey")).rejects.toThrow(
      'Unknown key: "NotAKey"'
    );
  });

  it("uses one deadline for pressSequentially typing without a late character", async () => {
    document.body.innerHTML = `<input id=input />`;
    const page = createPage();
    const input = document.querySelector("#input") as HTMLInputElement;

    await expect(
      page
        .locator("#input")
        // Long enough for the first key in a slow browser.
        .pressSequentially("ab", { delay: 300, timeout: 150 })
    ).rejects.toThrow("Timeout 150ms exceeded");
    await page.waitForTimeout(320);

    expect(input.value).toBe("a");

    input.value = "";
    await page
      .locator("#input")
      .pressSequentially("ab", { delay: 5, timeout: 0 });
    expect(input.value).toBe("ab");
  });

  // Contract coverage: no corpus spec types a line break into rich text.
  it("starts a new line in a rich-text box and a new item in its lists", async () => {
    document.body.innerHTML =
      "<div id=box contenteditable></div><ul id=list contenteditable><li>.</li></ul>";
    const page = createPage();
    const inputTypes: string[] = [];
    for (const type of ["beforeinput", "input"])
      document.querySelector("#box")!.addEventListener(type, (event) => {
        const { inputType } = event as InputEvent;
        if (inputType !== "insertText") inputTypes.push(`${type}:${inputType}`);
      });

    await page.locator("#box").pressSequentially("a\nb");
    await page.locator("#list").pressSequentially("a\nb");

    expect((document.querySelector("#box") as HTMLElement).innerText).toBe(
      "a\nb"
    );
    expect(document.querySelector("#list")!.innerHTML).toBe(
      "<li>a</li><li>b.</li>"
    );
    expect(inputTypes).toEqual([
      "beforeinput:insertParagraph",
      "input:insertParagraph",
    ]);
  });

  it("types no line break past a textarea's maxlength", async () => {
    document.body.innerHTML = "<textarea id=short maxlength=1></textarea>";
    const page = createPage();

    await page.locator("#short").pressSequentially("a\n");

    expect(document.querySelector("textarea")!.value).toBe("a");
  });

  it("types into an element inside nested closed shadow roots", async () => {
    const { roots } = await closedShadow("<input id=field>", { depth: 2 });
    const page = createPage();

    await page.locator("closed=field").pressSequentially("ab");

    expect(roots[1].querySelector("input")!.value).toBe("ab");
  });
});
