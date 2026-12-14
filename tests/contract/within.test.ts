import { describe, expect, it } from "vitest";
import { createPage } from "../../src/index";

describe("Locator.within", () => {
  it("rejects a scope from another page wrapper", () => {
    const button = createPage().locator("button");
    expect(() => button.within(createPage().locator("main"))).toThrow(
      "Locators must belong to the same frame"
    );
  });
});
