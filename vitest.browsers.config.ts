import { defineConfig } from "vitest/config";

import base from "./vitest.config.ts";

// The typing, form input and click contract tests in the other browsers the
// package supports, whose editing engines handle the same synthetic events differently.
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
      "fill",
      "keyboard",
      "press",
      "pressSequentially",
      "type",
    ].map((member) => `tests/contract/${member}.test.ts`),
  },
});
