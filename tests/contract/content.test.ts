import { afterEach, describe, expect, it } from "vitest";

import { createPage } from "../../src/index";
import { PageImpl } from "../../src/page";

describe("Page.content", () => {
  let iframe: HTMLIFrameElement;

  function setupDedicatedPage(html: string) {
    iframe = document.createElement("iframe");
    document.body.appendChild(iframe);
    const win = iframe.contentWindow! as Window & typeof globalThis;
    win.document.open();
    win.document.write(html);
    win.document.close();
    return new PageImpl(win);
  }

  afterEach(() => {
    iframe?.remove();
  });

  it("includes nested open roots on request and keeps closed roots private", async () => {
    document.body.innerHTML = "<div><span>light</span></div><div></div>";
    const [host, closed] = document.body.children;
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = "<section></section><slot></slot>";
    root.querySelector("section")!.attachShadow({ mode: "open" }).innerHTML =
      "<b>nested</b>";
    closed.attachShadow({ mode: "closed" }).innerHTML = "<i>private</i>";

    const page = createPage();
    expect(await page.content()).toContain(
      "<div><span>light</span></div><div></div>"
    );
    expect(await page.content({ includeShadow: true })).toContain(
      '<div><template shadowrootmode="open"><section><template shadowrootmode="open"><b>nested</b></template></section><slot></slot></template><span>light</span></div><div></div>'
    );
  });

  it("serializes content from native fixture setup", async () => {
    const page = setupDedicatedPage("<!DOCTYPE html><div>hello</div>");
    expect(await page.content()).toBe(
      "<!DOCTYPE html><html><head></head><body><div>hello</div></body></html>"
    );
  });
});
