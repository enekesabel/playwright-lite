import { describe, expect, it } from "vitest";

import { createPage } from "../../src/index";

describe("Page.setDefaultNavigationTimeout", () => {
  it("applies the runtime navigation default to same-document goto", async () => {
    const page = createPage({ navigationTimeout: 7 });
    page.setDefaultNavigationTimeout(11);

    await expect(
      page.goto("#runtime", { waitUntil: "networkidle" })
    ).rejects.toThrow("page.goto: Timeout 11ms exceeded.");
  });
});
