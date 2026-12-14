import { describe, expect, it } from "vitest";
import { createPage } from "../../src/index";

describe("Locator.ariaSnapshotJSON", () => {
  it("keeps AI references usable from the same document", async () => {
    document.body.innerHTML = "<main><button>Pick</button></main>";
    const page = createPage();
    const snapshot = await page
      .locator("main")
      .ariaSnapshotJSON({ mode: "ai" });
    const [main] = snapshot;
    const [button] = main.children;
    expect(button).toMatchObject({
      role: "button",
      name: "Pick",
      ref: expect.any(String),
    });
    expect(await page.getByRef(button.ref).textContent()).toBe("Pick");
  });
});

describe("Page.ariaSnapshotJSON", () => {
  it("leaves an iframe's document outside the snapshot", async () => {
    document.body.innerHTML = "<iframe></iframe>";
    document.querySelector("iframe")!.contentDocument!.body.innerHTML =
      "<button>Frame</button>";
    const snapshot = await createPage().ariaSnapshotJSON({ mode: "ai" });
    expect(JSON.stringify(snapshot)).toContain('"iframe"');
    expect(JSON.stringify(snapshot)).not.toContain("Frame");
  });
});
