import { describe, expect, it } from "vitest";

import { createPage } from "../../src/index";
import { report, restoreURL } from "./pageEvents";

restoreURL();

describe("Page.waitForEvent", () => {
  it("reports an automatically dismissed dialog to a lone closure listener", async () => {
    const page = createPage();
    const closed = page.waitForEvent("dialogclosed");
    expect(window.confirm("continue?")).toBe(false);
    const dialog = await closed;
    expect(dialog.message()).toBe("continue?");
    await expect(dialog.accept()).rejects.toThrow("already handled");
  });

  it("accepts an unknown event name silently", async () => {
    await expect(
      createPage().waitForEvent("unknown" as "load", { timeout: 5 })
    ).rejects.toThrow("Timeout 5ms exceeded");
  });

  it("resolves with the payload once the predicate accepts it", async () => {
    const page = createPage();
    const seen: string[] = [];
    const waiting = page.waitForEvent("pageerror", (error) => {
      seen.push(error.message);
      return error.message === "second";
    });
    report(new Error("first"));
    report(new Error("second"));
    await expect(waiting).resolves.toMatchObject({ message: "second" });
    expect(seen).toEqual(["first", "second"]);
  });

  it("rejects with a throwing predicate", async () => {
    const waiting = createPage().waitForEvent("pageerror", () => {
      throw new Error("predicate failed");
    });
    report(new Error("any"));
    await expect(waiting).rejects.toThrow("predicate failed");
  });

  it("resolves with the main frame once the predicate accepts a framenavigated payload", async () => {
    const page = createPage();
    const waiting = page.waitForEvent("framenavigated", {
      predicate: (frame) => frame.url().endsWith("#second"),
      timeout: 500,
    });

    history.pushState({}, "", "#first");
    await page.waitForEvent("framenavigated", { timeout: 500 });
    history.pushState({}, "", "#second");

    await expect(waiting).resolves.toBe(page.mainFrame());
  });
});
