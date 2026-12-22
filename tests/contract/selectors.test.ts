import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { Locator } from "@playwright/test";

import { createPage, expect as pageExpect, selectors } from "../../src/index";

// The registry is shared by every page of the document, as Playwright's is
// shared by every context, so each test registers names of its own.
const tagEngineSource = `({
  query(root, selector) { return root.querySelector(selector); },
  queryAll(root, selector) { return Array.from(root.querySelectorAll(selector)); },
})`;

/** Snapshots a button, runs `change`, then clicks the button by its ref. */
async function clickRefAfter(change: () => void | Promise<void>) {
  document.body.innerHTML = "<button>Save</button><p>Text</p>";
  let clicks = 0;
  document.querySelector("button")!.onclick = () => clicks++;
  const page = createPage();
  const snapshot = await page.ariaSnapshot({ mode: "ai" });
  const ref = /button "Save" \[ref=(\w+)\]/.exec(snapshot)![1];
  await change();
  await page.locator(`aria-ref=${ref}`).click();
  return clicks;
}

describe("Selectors.setTestIdAttribute", () => {
  afterEach(() => selectors.setTestIdAttribute("data-testid"));

  it("keeps the refs of a snapshot taken before", async () => {
    expect(
      await clickRefAfter(() => selectors.setTestIdAttribute("data-qa"))
    ).toBe(1);
  });

  it("applies to getByTestId on every page, including pages created before", async () => {
    document.body.innerHTML =
      '<section data-qa="panel"><button data-qa="save">Save</button></section>';
    const before = createPage();
    const panel = before.locator("section");

    selectors.setTestIdAttribute("data-qa");

    expect(await before.getByTestId("save").textContent()).toBe("Save");
    expect(await panel.getByTestId("save").textContent()).toBe("Save");
    expect(await createPage().getByTestId("panel").count()).toBe(1);
    await pageExpect(before.getByTestId("save")).toHaveText("Save");
  });

  it("leaves locators already created on the previous attribute", async () => {
    document.body.innerHTML =
      '<button data-testid="save">Default</button><button data-qa="save">Custom</button>';
    const page = createPage();
    const existing = page.getByTestId("save");

    selectors.setTestIdAttribute("data-qa");

    expect(await existing.textContent()).toBe("Default");
    expect(await page.getByTestId("save").textContent()).toBe("Custom");
  });

  it("replaces a createPage testIdAttribute until a later page sets its own", async () => {
    document.body.innerHTML =
      '<button data-a="save">A</button><button data-b="save">B</button><button data-c="save">C</button>';
    const first = createPage({ testIdAttribute: "data-a" });

    selectors.setTestIdAttribute("data-b");
    const second = createPage({ testIdAttribute: "data-c" });

    expect(await first.getByTestId("save").textContent()).toBe("B");
    expect(await second.getByTestId("save").textContent()).toBe("C");
    expect(await createPage().getByTestId("save").textContent()).toBe("B");
  });

  // Pinned tests/library/selector-generator.spec.ts "should use data-testid
  // in strict errors", which also needs a second browser context.
  it("names strict-mode matches by the new attribute", async () => {
    document.body.innerHTML =
      "<div class='foo bar:0' data-custom-id='One'></div><div class='foo bar:1' data-custom-id='Two'></div>";
    const page = createPage();

    selectors.setTestIdAttribute("data-custom-id");

    const error = await page
      .locator(".foo")
      .hover()
      .catch((error: Error) => error);
    expect((error as Error).message).toContain("strict mode violation");
    expect((error as Error).message).toContain("aka getByTestId('One')");
    expect((error as Error).message).toContain("aka getByTestId('Two')");
  });

  describe("with a highlight drawn before the change", () => {
    // The overlay's shadow root is closed and drawn once per InjectedScript,
    // so the roots are collected for the whole block.
    const roots: ShadowRoot[] = [];
    const attachShadow = Element.prototype.attachShadow;
    beforeAll(() => {
      vi.spyOn(Element.prototype, "attachShadow").mockImplementation(function (
        this: Element,
        options: ShadowRootInit
      ) {
        const root = attachShadow.call(this, options);
        if (this.localName === "x-pw-glass") roots.push(root);
        return root;
      });
    });
    afterAll(() => vi.restoreAllMocks());
    const highlights = () =>
      roots.flatMap((root) =>
        Array.from(root.querySelectorAll("x-pw-highlight")).filter(
          (element) => element.isConnected
        )
      );

    it.each([
      [
        "locator.hideHighlight()",
        (locator: Locator) => locator.hideHighlight(),
      ],
      [
        "page.hideHighlight()",
        (locator: Locator) => locator.page().hideHighlight(),
      ],
      [
        "the highlight's dispose()",
        (_locator: Locator, disposable: { dispose(): Promise<void> }) =>
          disposable.dispose(),
      ],
    ] as const)("removes it with %s", async (_name, hide) => {
      document.body.innerHTML = "<button>Save</button>";
      const locator = createPage().locator("button");
      const disposable = await locator.highlight();
      await expect.poll(() => highlights().length).toBe(1);

      selectors.setTestIdAttribute("data-qa");
      await hide(locator, disposable);

      await expect.poll(() => highlights().length).toBe(0);
    });
  });

  it("generates normalized test ID selectors with the new attribute", async () => {
    document.body.innerHTML = '<div class="card" data-qa="save">Save</div>';
    const page = createPage();

    selectors.setTestIdAttribute("data-qa");

    expect((await page.locator("div.card").normalize()).toString()).toBe(
      "getByTestId('save')"
    );
  });
});

describe("Selectors.register", () => {
  it("keeps the refs of a snapshot taken before", async () => {
    expect(
      await clickRefAfter(() =>
        selectors.register("after-snapshot", tagEngineSource)
      )
    ).toBe(1);
  });

  it("resolves locators, $, $$ and expect through the engine", async () => {
    document.body.innerHTML =
      "<div><span>A</span></div><div><span>B</span></div>";
    await selectors.register("tag", tagEngineSource);
    const page = createPage();

    expect(await page.$eval("tag=span", (e) => e.textContent)).toBe("A");
    expect(await page.$$("tag=div")).toHaveLength(2);
    expect(await page.locator("css=div >> tag=span").allTextContents()).toEqual(
      ["A", "B"]
    );
    expect(await page.locator("tag=div").getByText("B").count()).toBe(1);
    await pageExpect(page.locator("tag=span")).toHaveCount(2);
  });

  it("evaluates a function, a source string and { content } like Playwright", async () => {
    document.body.innerHTML = "<p>function</p>";
    const page = createPage();
    await selectors.register("fromFunction", () => ({
      query: (root: Element, selector: string) => root.querySelector(selector),
      queryAll: (root: Element, selector: string) =>
        Array.from(root.querySelectorAll(selector)),
    }));
    await selectors.register("fromString", tagEngineSource);
    await selectors.register("fromContent", { content: tagEngineSource });

    for (const name of ["fromFunction", "fromString", "fromContent"])
      expect(await page.locator(`${name}=p`).textContent()).toBe("function");
  });

  it("calls a function engine as it is, never evaluating its source", async () => {
    document.body.innerHTML = "<p>closed over</p><p>other</p>";
    const page = createPage();
    const closedOver = document.querySelector("p")!;
    const evaluated = vi.spyOn(window, "eval");
    try {
      // Evaluated from its source, the engine would not find `closedOver`.
      await selectors.register("closedOver", () => ({
        query: () => closedOver,
        queryAll: () => [closedOver],
      }));
      expect(await page.locator("closedOver=any").textContent()).toBe(
        "closed over"
      );
      for (const [source] of evaluated.mock.calls)
        expect(String(source)).not.toContain("closedOver");
    } finally {
      evaluated.mockRestore();
    }
  });

  it("installs engines in registration order, whatever their form", async () => {
    document.body.innerHTML = "<p>ordered</p>";
    const page = createPage();
    // The source engine reads, as it is evaluated, what the function engine
    // set up before it.
    await selectors.register("setsUp", () => {
      (window as { __setUp?: string }).__setUp = "p";
      return { query: () => null, queryAll: () => [] };
    });
    await selectors.register(
      "readsSetUp",
      "(() => { const tag = window.__setUp; return { query: (root) => root.querySelector(tag), queryAll: (root) => [...root.querySelectorAll(tag)] }; })()"
    );
    try {
      expect(await page.locator("readsSetUp=any").count()).toBe(1);
    } finally {
      delete (window as { __setUp?: string }).__setUp;
    }
  });

  it("installs an engine registered while another is made", async () => {
    document.body.innerHTML = "<p>nested</p>";
    const page = createPage();
    // The factory runs again on every later build, so it registers once.
    let registered = false;
    await selectors.register("registersInner", () => {
      if (!registered) {
        registered = true;
        void selectors.register("inner", tagEngineSource);
      }
      return { query: () => null, queryAll: () => [] };
    });
    expect(await page.locator("inner=p").count()).toBe(1);
  });

  it("registers a function engine without reading its source", async () => {
    document.body.innerHTML = "<p>unread</p>";
    const page = createPage();
    const engine = () => ({
      query: (root: Element) => root.querySelector("p"),
      queryAll: (root: Element) => [...root.querySelectorAll("p")],
    });
    engine.toString = () => {
      throw new Error("source read");
    };
    await selectors.register("unreadSource", engine);
    expect(await page.locator("unreadSource=any").textContent()).toBe("unread");
  });

  it("reaches pages that resolved selectors before the registration", async () => {
    document.body.innerHTML = "<section>late</section>";
    const page = createPage();
    const locator = page.locator("lateTag=section");
    expect(await page.locator("section").count()).toBe(1);

    await selectors.register("lateTag", tagEngineSource);

    expect(await locator.textContent()).toBe("late");
    expect(await createPage().locator("lateTag=section").count()).toBe(1);
  });

  it("runs a contentScript engine in the page's own JavaScript world", async () => {
    document.body.innerHTML = "<span>answer</span>";
    (window as unknown as { __answer?: Element }).__answer =
      document.querySelector("span")!;
    const answerEngine = `({
      query() { return window.__answer; },
      queryAll() { return window.__answer ? [window.__answer] : []; },
    })`;
    await selectors.register("isolatedAnswer", answerEngine, {
      contentScript: true,
    });

    expect(
      await createPage().locator("isolatedAnswer=ignored").textContent()
    ).toBe("answer");
  });

  it("keeps engine names case-sensitive", async () => {
    document.body.innerHTML = "<div></div>";
    await selectors.register("dummy", tagEngineSource);
    await selectors.register("duMMy", tagEngineSource);

    const error = await createPage()
      .$("tAG=div")
      .catch((error: Error) => error);
    expect((error as Error).message).toContain(
      'Unknown engine "tAG" while parsing selector tAG=div'
    );
  });

  it("rejects invalid, predefined and duplicate names with Playwright's errors", async () => {
    await expect(selectors.register("$", tagEngineSource)).rejects.toThrow(
      "selectors.register: Selector engine name may only contain [a-zA-Z0-9_] characters"
    );
    await expect(selectors.register("css", tagEngineSource)).rejects.toThrow(
      'selectors.register: "css" is a predefined selector engine'
    );
    await expect(selectors.register("zs", tagEngineSource)).rejects.toThrow(
      'selectors.register: "zs" is a predefined selector engine'
    );
    await selectors.register("registeredOnce", tagEngineSource);
    await expect(
      selectors.register("registeredOnce", tagEngineSource)
    ).rejects.toThrow(
      'selectors.register: "registeredOnce" selector engine has been already registered'
    );
    await expect(
      selectors.register(42 as unknown as string, tagEngineSource)
    ).rejects.toThrow(
      "selectors.register: selectorEngine.name: expected string, got number"
    );
  });

  it("rejects scripts and options the pinned client and protocol reject", async () => {
    await expect(selectors.register("noContent", {})).rejects.toThrow(
      "Either path or content property must be present"
    );
    await expect(
      selectors.register("badContent", { content: 1 as unknown as string })
    ).rejects.toThrow(
      "selectors.register: selectorEngine.source: expected string, got number"
    );
    await expect(
      selectors.register("badOption", tagEngineSource, {
        contentScript: "yes" as unknown as boolean,
      })
    ).rejects.toThrow(
      "selectors.register: selectorEngine.contentScript: expected boolean, got string"
    );
  });

  it("rejects a path, which the document cannot read", async () => {
    await expect(
      selectors.register("fromPath", { path: "engine.js" })
    ).rejects.toThrow(
      "selectors.register: the `path` property is not supported; pass `content`."
    );
    await selectors.register("pathAndContent", {
      path: "engine.js",
      content: tagEngineSource,
    });
  });

  // The pinned `removeHighlight` installs an (empty) glass pane of its own, so
  // what must not survive is a pane still drawing a highlight.
  it("leaves no highlight overlay behind across a registration", async () => {
    const roots: ShadowRoot[] = [];
    const attachShadow = Element.prototype.attachShadow;
    const spy = vi
      .spyOn(Element.prototype, "attachShadow")
      .mockImplementation(function (this: Element, options: ShadowRootInit) {
        const root = attachShadow.call(this, options);
        if (this.localName === "x-pw-glass") roots.push(root);
        return root;
      });
    const highlights = () =>
      roots.flatMap((root) =>
        Array.from(root.querySelectorAll("x-pw-highlight")).filter(
          (element) => element.isConnected
        )
      );
    try {
      document.body.innerHTML = "<button>Save</button>";
      const button = createPage().locator("button");
      await button.highlight();
      await expect.poll(() => highlights().length).toBe(1);

      await selectors.register("afterHighlight", tagEngineSource);
      await button.hideHighlight();

      await expect.poll(() => highlights().length).toBe(0);
      expect(
        Array.from(document.querySelectorAll("x-pw-glass")).filter(
          (glass) => glass.isConnected
        )
      ).toHaveLength(1);
    } finally {
      spy.mockRestore();
    }
  });

  // Last: as in Playwright, a source that throws breaks every later selector.
  it("registers a source that throws, which then fails the page's next selector and leaves nothing behind", async () => {
    document.body.innerHTML = "<div></div>";
    const page = createPage();
    expect(await page.locator("div").count()).toBe(1);

    await selectors.register(
      "broken",
      "(() => { throw new Error('boom'); })()"
    );

    // The failed call builds no InjectedScript, so it installs none of the
    // listeners one installs on the window.
    const added = vi.spyOn(window, "addEventListener");
    try {
      await expect(page.locator("div").count()).rejects.toThrow("boom");
      await expect(page.locator("div").count()).rejects.toThrow("boom");
      expect(added).not.toHaveBeenCalled();
    } finally {
      added.mockRestore();
    }
  });
});
