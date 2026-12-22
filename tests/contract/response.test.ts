import type { Page } from "@playwright/test";
import { afterEach, describe, expect, it } from "vitest";
import { cdp, server } from "vitest/browser";

import { createPage, type Response } from "../../src/index";
import { assetUrl, contractUrl, restoreFetch } from "./network";

describe("Response", () => {
  restoreFetch();

  it("headersArray() and headerValues() see a repeated header as one value", async () => {
    const page = createPage();
    const waiting = page.waitForResponse("**/__repeated-header", {
      timeout: 5_000,
    });
    void window.fetch(contractUrl("/__repeated-header"));
    const response = await waiting;

    const repeated = (await response.headersArray()).filter(
      ({ name }) => name === "x-repeated"
    );
    // Playwright reports two entries and ["one", "two"]; the document sees
    // only the value the browser joined.
    expect(repeated).toEqual([{ name: "x-repeated", value: "one, two" }]);
    expect(await response.headerValues("X-Repeated")).toEqual(["one, two"]);
    expect(await response.headerValues("absent")).toEqual([]);
  });

  it("headersArray() returns a new array on every call", async () => {
    const page = createPage();
    const waiting = page.waitForResponse("**/title.html*", { timeout: 5_000 });
    void window.fetch(assetUrl("?headers-array-copy"));
    const response = await waiting;

    const first = await response.headersArray();
    first.length = 0;
    expect((await response.headersArray()).length).toBeGreaterThan(0);
  });

  it("headerValue() and headerValues() read no header from the headers object's prototype", async () => {
    const page = createPage();
    const waiting = page.waitForResponse("**/title.html*", { timeout: 5_000 });
    void window.fetch(assetUrl("?prototype-names"));
    const response = await waiting;

    expect(await response.headerValue("constructor")).toBe(null);
    expect(await response.headerValue("__proto__")).toBe(null);
    expect(await response.headerValues("constructor")).toEqual([]);
    expect(await response.headerValues("__proto__")).toEqual([]);
  });

  // `fetch` is wrapped again only once no earlier page still listens, so each
  // page that observes a stand-in for `fetch` is closed.
  const pages: Page[] = [];
  const observe = () => {
    const page = createPage();
    pages.push(page);
    return page;
  };
  afterEach(async () => {
    for (const page of pages.splice(0)) await page.close();
  });

  /** Makes `fetch` answer with an endless body, and tells when it is stopped. */
  function endlessFetch() {
    const state = { stopped: false };
    window.fetch = async () =>
      new window.Response(
        new ReadableStream<Uint8Array>({
          async pull(controller) {
            await new Promise((resolve) => setTimeout(resolve, 5));
            controller.enqueue(new TextEncoder().encode("chunk "));
          },
          cancel() {
            state.stopped = true;
          },
        })
      );
    return state;
  }

  const read = async (body: ReadableStream<Uint8Array>) => {
    const reader = body.getReader();
    await reader.read();
    return reader;
  };

  it.each<[string, (response: globalThis.Response) => Promise<unknown>]>([
    ["body.cancel()", (response) => response.body!.cancel()],
    [
      "reader.cancel()",
      async (response) => (await read(response.body!)).cancel(),
    ],
    [
      "both clones",
      async (response) => {
        const copy = response.clone();
        await Promise.all([response.body!.cancel(), copy.body!.cancel()]);
      },
    ],
  ])("stops the download when the page cancels it with %s", async (_, stop) => {
    const state = endlessFetch();
    const page = observe();
    let observed: Response | undefined;
    page.on("response", (response) => {
      observed = response as unknown as Response;
    });
    const failed = page.waitForEvent("requestfailed", { timeout: 5_000 });
    await stop(await window.fetch("/endless"));

    const request = await failed;
    expect(state.stopped).toBe(true);
    expect(request.failure()!.errorText).toBe(
      "AbortError: The page canceled the response body."
    );
    await expect(observed!.text()).rejects.toThrow(
      "The page canceled the response body."
    );
  });

  it("keeps downloading while the page still reads a clone", async () => {
    const state = endlessFetch();
    const page = observe();
    const failures: unknown[] = [];
    page.on("requestfailed", (request) => failures.push(request));
    const response = await window.fetch("/endless");
    const copy = response.clone();
    const reader = await read(response.body!);
    // Settles only once the clone is canceled too.
    const canceled = reader.cancel();
    const rest = await read(copy.body!);
    for (let index = 0; index < 5; index++)
      expect((await rest.read()).done).toBe(false);
    expect([state.stopped, failures.length]).toEqual([false, 0]);
    await Promise.all([rest.cancel(), canceled]);
    expect(state.stopped).toBe(true);
  });

  it("gives the page the whole body, whichever way it reads", async () => {
    const text = "0123456789".repeat(20_000);
    window.fetch = async () => new window.Response(text);
    const page = observe();
    const bodies: Promise<string>[] = [];
    page.on("response", (response) => bodies.push(response.text()));

    const streamed = await window.fetch("/a");
    expect(streamed.body).toBe(streamed.body);
    expect(await new window.Response(streamed.body).text()).toBe(text);
    expect(streamed.bodyUsed).toBe(true);
    await expect(streamed.text()).rejects.toThrow(TypeError);

    const checked = await window.fetch("/b");
    expect(checked.body).toBeInstanceOf(ReadableStream);
    const copy = checked.clone();
    expect(await checked.text()).toBe(text);
    expect(await copy.text()).toBe(text);

    expect(await Promise.all(bodies)).toEqual([text, text]);
  });

  // As in the WebKit builds of Safari 26.0.
  it("gives the page its body in a browser without byte streams", async () => {
    const { ReadableStream } = window;
    window.fetch = async () => new window.Response("hello");
    observe().on("response", () => {});
    window.ReadableStream = class<R> extends ReadableStream<R> {
      constructor(source?: UnderlyingSource, strategy?: QueuingStrategy) {
        if (source?.type) throw new TypeError("not implemented");
        super(source, strategy);
      }
    } as typeof window.ReadableStream;
    try {
      const response = await window.fetch("/a");
      const chunks: string[] = [];
      const reader = response
        .body!.pipeThrough(new TextDecoderStream())
        .getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
      }
      expect(chunks.join("")).toBe("hello");
    } finally {
      window.ReadableStream = ReadableStream;
    }
  });

  it("keeps the body of a page that cancels it while text() reads it", async () => {
    window.fetch = async () =>
      new window.Response(
        new ReadableStream({
          async start(controller) {
            controller.enqueue(new Uint8Array());
            await new Promise((resolve) => setTimeout(resolve, 20));
            controller.enqueue(new TextEncoder().encode("whole"));
            controller.close();
          },
        })
      );
    const page = observe();
    const finished = page.waitForEvent("requestfinished", { timeout: 5_000 });
    const response = await window.fetch("/text");
    const text = response.text();
    await expect(response.body!.cancel()).rejects.toThrow(TypeError);
    expect(await text).toBe("whole");
    const observed = await (await finished).response();
    expect(await observed!.text()).toBe("whole");

    const streamed = await window.fetch("/empty-chunk");
    expect(await new window.Response(streamed.body).text()).toBe("whole");
  });

  it("leaves a response without a body alone", async () => {
    window.fetch = async () => new window.Response(null, { status: 204 });
    const page = observe();
    const finished = page.waitForEvent("requestfinished", { timeout: 5_000 });
    expect((await window.fetch("/none")).body).toBe(null);
    const response = await (await finished).response();
    expect(await response!.text()).toBe("");
  });

  it("drops the oldest bodies past 20 MB in total", async () => {
    const megabytes = (count: number) => new Uint8Array(count * 1024 * 1024);
    window.fetch = async () => new window.Response(megabytes(8));
    const page = observe();
    const responses: Response[] = [];
    page.on("response", (response) => {
      responses.push(response as unknown as Response);
    });
    const load = async () => {
      const finished = page.waitForEvent("requestfinished", {
        timeout: 5_000,
      });
      await window.fetch("/large");
      await finished;
    };
    for (let index = 0; index < 3; index++) await load();
    await expect(responses[0].body()).rejects.toThrow(
      "Response body is not available: only the newest 20 MB of response bodies are kept, and this one was dropped."
    );
    expect(await responses[0].finished()).toBe(null);
    expect((await responses[1].body()).length).toBe(8 * 1024 * 1024);
  });

  // Compared by length, because Vitest crashes on a failure that reports 8 MB.
  const length = async (response: Pick<Response, "body">) =>
    (await response.body()).length;

  it("drops the oldest bodies past 20 MB once nobody waits for them", async () => {
    const url = URL.createObjectURL(new Blob(["a".repeat(8 * 1024 * 1024)]));
    const page = observe();
    const responses: Response[] = [];
    const awaited: Promise<Uint8Array>[] = [];
    page.on("response", (response) => {
      responses.push(response as unknown as Response);
      awaited.push(response.body());
    });
    // Synchronous, so all three have finished before any `body()` gets its bytes.
    for (let index = 0; index < 3; index++) {
      const xhr = new XMLHttpRequest();
      xhr.open("GET", url, false);
      xhr.send();
    }
    URL.revokeObjectURL(url);

    expect((await Promise.all(awaited)).map((body) => body.length)).toEqual(
      Array(3).fill(8 * 1024 * 1024)
    );
    await expect(length(responses[0])).rejects.toThrow("this one was dropped");
    for (const response of responses.slice(1))
      expect(await length(response)).toBe(8 * 1024 * 1024);
  });

  it("never drops an empty body, which takes no room", async () => {
    let size = 0;
    window.fetch = async () =>
      new window.Response(new Uint8Array(size * 1024 * 1024));
    const page = observe();
    const load = async () => {
      const finished = page.waitForEvent("requestfinished", {
        timeout: 5_000,
      });
      await window.fetch("/size");
      return (await (await finished).response())!;
    };
    const empty = await load();
    size = 8;
    const oldest = await load();
    for (let index = 0; index < 2; index++) await load();

    await expect(length(oldest)).rejects.toThrow("this one was dropped");
    expect(await length(empty)).toBe(0);
  });

  it("drops a single body past 20 MB and none of the others", async () => {
    let size = 2;
    window.fetch = async () =>
      new window.Response(new Uint8Array(size * 1024 * 1024));
    const page = observe();
    const load = async (megabytes: number, awaited = false) => {
      size = megabytes;
      const finished = page.waitForEvent("requestfinished", {
        timeout: 5_000,
      });
      let body: Promise<Uint8Array> | undefined;
      if (awaited)
        page.once("response", (response) => (body = response.body()));
      await window.fetch("/large");
      const response = await (await finished).response();
      return { response: response!, body };
    };
    const older = await load(2);
    const large = await load(21);
    const awaited = await load(21, true);
    const newer = await load(2);

    await expect(large.response.body()).rejects.toThrow("this one was dropped");
    // Kept only for the caller that was already waiting.
    expect((await awaited.body!).length).toBe(21 * 1024 * 1024);
    await expect(awaited.response.body()).rejects.toThrow(
      "this one was dropped"
    );
    for (const { response } of [older, newer])
      expect((await response.body()).length).toBe(2 * 1024 * 1024);
  });

  // Only Chromium's protocol can collect garbage and measure what stays.
  it.runIf(server.browser === "chromium")(
    "keeps no body once every page is closed but that of a Response still held",
    async () => {
      const megabytes = (count: number) => count * 1024 * 1024;
      const kept = async () => {
        await cdp().send("HeapProfiler.collectGarbage");
        return (await cdp().send("Runtime.getHeapUsage")).backingStorageSize;
      };
      window.fetch = async () =>
        new window.Response(new Uint8Array(megabytes(3)));
      const before = await kept();
      // Both stay referenced to the end, as a script's own variables do.
      const pages = [observe(), observe()];
      let held: Response | undefined;
      for (const page of pages) page.on("response", () => {});
      for (let index = 0; index < 5; index++) {
        const finished = pages[0].waitForEvent("requestfinished", {
          timeout: 5_000,
        });
        await window.fetch("/kept");
        held = (await (await finished).response()) as unknown as Response;
      }
      expect((await kept()) - before).toBeGreaterThan(megabytes(14));

      for (const page of pages) await page.close();
      expect((await kept()) - before).toBeLessThan(megabytes(4));
      expect((await held!.body()).length).toBe(megabytes(3));
      expect(pages.every((page) => page.isClosed())).toBe(true);
    }
  );
});
