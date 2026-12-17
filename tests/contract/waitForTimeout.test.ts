import { describe, expect, it } from "vitest";

import { createPage } from "../../src/index";

describe("Page.waitForTimeout", () => {
  it("waits for a plain timeout", async () => {
    const page = createPage();
    await expect(page.waitForTimeout(0)).resolves.toBeUndefined();
  });

  it("waits for the given time", async () => {
    const page = createPage();
    const start = performance.now();
    await page.waitForTimeout(50);
    expect(performance.now() - start).toBeGreaterThanOrEqual(45);
  });

  // Pinned client/frame.ts sends `waitTimeout`, which the client checks as
  // a float.
  it.each([
    ["20", "string"],
    [null, "object"],
    [undefined, "undefined"],
    [true, "boolean"],
  ])("rejects %s as waitTimeout", async (timeout, type) => {
    const page = createPage();
    const error = await page
      .waitForTimeout(timeout as unknown as number)
      .catch((error: Error) => error);
    expect(error?.message).toBe(
      `page.waitForTimeout: waitTimeout: expected float, got ${type}`
    );
  });

  // Pinned server/frames.ts hands the value to Node's timer, which fires
  // after 1 ms for a delay outside [1, 2^31 - 1].
  it.each([-1, NaN, Infinity, 2 ** 32 + 500])(
    "waits 1 ms for %s",
    async (timeout) => {
      const page = createPage();
      const start = performance.now();
      await page.waitForTimeout(timeout);
      expect(performance.now() - start).toBeLessThan(200);
    }
  );
});
