import { describe, expect, it } from "vitest";

import { createPage } from "../../src/index";

const notEnabled =
  'WebMCP is not enabled. Launch the browser with the "--enable-features=WebMCP" argument.';

async function rejection(promise: Promise<unknown>) {
  return (await promise.then(
    () => undefined,
    (error) => error
  )) as Error | undefined;
}

describe("WebMCP", () => {
  // The contract browser runs without `--enable-features=WebMCP`, so the
  // document has no WebMCP entry point.
  it("rejects with Playwright's not-enabled error when the document has no WebMCP entry point", async () => {
    const entry = document as { modelContext?: unknown };
    expect(
      entry.modelContext ??
        (navigator as { modelContext?: unknown }).modelContext
    ).toBeUndefined();
    const page = createPage();

    await expect(page.webmcp.tools()).rejects.toThrow(
      `webMCP.tools: ${notEnabled}`
    );
    await expect(page.webmcp.callTool("add", { a: 1 })).rejects.toThrow(
      `webMCP.callTool: ${notEnabled}`
    );
  });

  it("is the same object on page.mainFrame()", () => {
    const page = createPage();
    expect(page.mainFrame().webmcp).toBe(page.webmcp);
  });

  // Pinned client/webmcp.ts serializes the input before the call and the
  // protocol validates the name before the server checks for WebMCP.
  it("checks the input and the tool name before WebMCP support", async () => {
    const page = createPage();

    const unserializable = await rejection(
      page.webmcp.callTool("add", { f: () => 1 })
    );
    expect(unserializable?.message).toBe(
      'Attempting to serialize unexpected value at position "f": () => 1'
    );
    await expect(page.webmcp.callTool(42 as unknown as string)).rejects.toThrow(
      "webMCP.callTool: name: expected string, got number"
    );
  });
});
