import { defineConfig } from "vitest/config";

import base from "./vitest.config.ts";

const files = (members: string[]) =>
  members.map((member) => `tests/contract/${member}.test.ts`);

// Every contract test file runs in the other browsers the package supports,
// except these, which fail there, always or now and then, for the reason given.
// To add one, fix its tests and delete it here.
const notYet = files([
  // Pretend the page has a touch screen, and then create a `Touch`, which the
  // desktop builds of both browsers do not let a page do.
  "element-handle",
  // Also expects `overflow-clip-margin`, which WebKit does not have. An open
  // bug comes from the same gap: in a hidden WebKit tab, `toBeInViewport()`
  // throws below an ancestor with `overflow: clip`.
  "rules/hidden-tab",
  "rules/option-validation",
  "rules/strictness",
  "rules/timeouts",
  "tap",
  "touchscreen",
  // Expects Chromium's text for an invalid XPath.
  "isVisible",
  // Finds two bugs that are still open, clicks the options of a list box, which
  // WebKit reports as covered by their `<select>`, and uses `moveBefore()`,
  // which WebKit does not have.
  "mouse",
  // Allows 20 ms for a message that takes longer on a busy machine.
  "selectOption",
]);

export default defineConfig({
  ...base,
  test: {
    ...base.test,
    include: ["tests/contract/**/*.test.ts"],
    browser: {
      ...base.test!.browser!,
      instances: [
        { browser: "firefox", exclude: notYet },
        {
          browser: "webkit",
          exclude: [
            ...notYet,
            ...files([
              // Going back from a nested frame leaves the test page itself
              // here, which ends the whole run.
              "goBack",
              // Uses up the 100 history changes WebKit allows a page every 10
              // seconds.
              "rules/cancellation",
              // Give a highlight one second to change, and WebKit can go longer
              // without drawing a frame.
              "close",
              "hideHighlight",
              "highlight",
              "selectors",
            ]),
          ],
        },
      ],
    },
  },
});
