import { afterEach, describe, expect, it } from "vitest";

import { createPage } from "../../src/index";

const notEnabled =
  'WebMCP is not enabled. Launch the browser with the "--enable-features=WebMCP" argument.';

/**
 * A stand-in for Chromium's `document.modelContext`, in the shape the pinned
 * WebMCPScript reads, with one tool whose listing waits for `listed`.
 */
function standInWebMCP(busyListingMs = 0) {
  let list!: () => void;
  const listed = new Promise<void>((resolve) => (list = resolve));
  const calls: unknown[] = [];
  (document as { modelContext?: unknown }).modelContext = {
    getTools: async () => {
      // Synchronous work in the document, before the listing settles.
      const end = Date.now() + busyListingMs;
      while (Date.now() < end);
      await listed;
      return [{ name: "echo", description: "", source: window }];
    },
    executeTool: async (_tool: unknown, input: unknown) => {
      calls.push(input);
      return input;
    },
  };
  return { list, calls };
}

async function rejection(promise: Promise<unknown>) {
  return (await promise.then(
    () => undefined,
    (error) => error
  )) as Error | undefined;
}

describe("WebMCP", () => {
  afterEach(() => {
    delete (document as { modelContext?: unknown }).modelContext;
  });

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

  // The pinned protocol validates the name before the server checks the
  // timeout, and the server task checks support before its timer can fire.
  it("checks the tool name before the timeout, and WebMCP support before it expires", async () => {
    const page = createPage();
    page.setDefaultTimeout("20" as unknown as number);

    await expect(page.webmcp.callTool(1 as unknown as string)).rejects.toThrow(
      "webMCP.callTool: name: expected string, got number"
    );
    await expect(createPage().webmcp.tools({ timeout: -1 })).rejects.toThrow(
      `webMCP.tools: ${notEnabled}`
    );
  });

  // Pinned client/webmcp.ts serializes the input when callTool is called.
  it("sends the input as it was when callTool was called", async () => {
    const { list, calls } = standInWebMCP();
    const page = createPage();
    const input = { text: "before" };

    const result = page.webmcp.callTool("echo", input);
    input.text = "after";
    list();

    await expect(result).resolves.toEqual({ text: "before" });
    expect(calls).toEqual([{ text: "before" }]);
  });

  // The pinned progress refuses to start an evaluation after its deadline.
  it("does not start the tool once the timeout has passed", async () => {
    const { list, calls } = standInWebMCP();
    const page = createPage();

    await expect(
      page.webmcp.callTool("echo", {}, { timeout: 10 })
    ).rejects.toThrow("webMCP.callTool: Timeout 10ms exceeded.");
    list();
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(calls).toEqual([]);
  });

  // In pinned Playwright the timer runs while the document works, so a
  // listing that outlasts the timeout never reaches the tool.
  it("does not start the tool when the listing's own work outlasts the timeout", async () => {
    const { list, calls } = standInWebMCP(30);
    list();
    const page = createPage();

    await expect(
      page.webmcp.callTool("echo", {}, { timeout: 10 })
    ).rejects.toThrow("webMCP.callTool: Timeout 10ms exceeded.");
    expect(calls).toEqual([]);
  });

  it("times out a listing whose own work outlasts the timeout", async () => {
    const { list } = standInWebMCP(30);
    list();
    const page = createPage();

    await expect(page.webmcp.tools({ timeout: 10 })).rejects.toThrow(
      "webMCP.tools: Timeout 10ms exceeded."
    );
  });
});
