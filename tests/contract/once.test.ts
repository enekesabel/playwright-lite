import type { Dialog } from "@playwright/test";
import { describe, expect, it } from "vitest";

import { createPage } from "../../src/index";
import { report } from "./pageEvents";

describe("Page.once", () => {
  it("fires one time and returns the page", () => {
    const page = createPage();
    const calls: string[] = [];
    expect(page.once("pageerror", () => calls.push("once"))).toBe(page);
    page.on("pageerror", () => calls.push("on"));
    report(new Error("1"));
    report(new Error("2"));
    expect(calls).toEqual(["once", "on", "on"]);
  });

  it("fires for the first of two dialogs when a listener opens the second", () => {
    const page = createPage();
    const calls: string[] = [];
    const open = (dialog: Dialog) => {
      if (dialog.message() === "first") window.alert("second");
    };
    page.on("dialog", open);
    page.once("dialog", (dialog) => calls.push(dialog.message()));
    try {
      window.alert("first");
    } finally {
      page.off("dialog", open);
    }
    expect(calls).toEqual(["first"]);
  });
});
