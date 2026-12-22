import { defineConfig } from "vitest/config";

import base from "./vitest.config.ts";

// The contract tests of typing, form input, clicks, scrolling, evaluation and page
// events in the other browsers the package supports, which answer the same
// synthetic events differently, scroll differently and write an error's stack
// differently.
export default defineConfig({
  ...base,
  test: {
    ...base.test,
    browser: {
      ...base.test!.browser!,
      instances: [{ browser: "firefox" }, { browser: "webkit" }],
    },
    include: [
      "clear",
      "click",
      "dblclick",
      "evaluate",
      "fill",
      "js-handle",
      "keyboard",
      "on",
      "press",
      "pressSequentially",
      "scrollIntoViewIfNeeded",
      "type",
    ].map((member) => `tests/contract/${member}.test.ts`),
  },
});
