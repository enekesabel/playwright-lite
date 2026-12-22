import {
  InjectedScript,
  parseAriaSnapshot,
} from "virtual:playwright-lite-injected";
import {
  Error,
  Map,
  Object,
  Promise,
  Symbol,
  WeakMap,
} from "virtual:playwright-lite-globals";

import { layoutViewportRatio } from "./layoutViewportRatio";
import { timersFor } from "./timers";

export const DEFAULT_TEST_ID_ATTRIBUTE = "data-testid";

/**
 * Engines `selectors.register()` accepted, in registration order. Pinned
 * server/dom.ts hands the same list to every InjectedScript it creates, each
 * source wrapped in parentheses so an object literal evaluates as one. A
 * function engine is kept as the function: it already lives in the page's
 * JavaScript world, the only one there is, so it is called rather than
 * evaluated from its source, and a Content Security Policy that forbids
 * `eval` does not stop it.
 */
type CustomEngine =
  { name: string; source: string } | { name: string; create: () => unknown };
const customEngines: CustomEngine[] = [];

// Page wrappers share an InjectedScript's overlay, which shows the union of
// their highlights, each page owning its own as in pinned HighlightController.
type Highlight = Parameters<InjectedScript["setHighlights"]>[0][number];
const highlights = new WeakMap<
  InjectedScript,
  Map<object, Map<string, Highlight>>
>();

/** Sets or, without `entry`, removes `owner`'s highlight of `selector`. */
export function setHighlight(
  injected: InjectedScript,
  owner: object,
  selector: string,
  entry?: Highlight
) {
  let owners = highlights.get(injected);
  if (!owners) highlights.set(injected, (owners = new Map()));
  let entries = owners.get(owner);
  if (!entries) owners.set(owner, (entries = new Map()));
  if (entry) entries.set(selector, entry);
  else entries.delete(selector);
  injected.setHighlights(shownHighlights(owners));
}

/**
 * Removes `owner`'s highlights, taking the overlay down once none are left,
 * as pinned `hideHighlights` does.
 */
export function clearHighlights(injected: InjectedScript, owner: object) {
  const owners = highlights.get(injected);
  owners?.delete(owner);
  const shown = owners ? shownHighlights(owners) : [];
  if (shown.length) injected.setHighlights(shown);
  else injected.hideHighlight();
}

function shownHighlights(owners: Map<object, Map<string, Highlight>>) {
  return [...owners.values()].flatMap((entries) => [...entries.values()]);
}

/**
 * Copies of this package loaded separately in one window, as when an app and
 * an embedded assistant each bundle it, each have the pinned ARIA snapshot's
 * own ref counter but store refs on the same elements, so their refs would
 * collide. Pinned Playwright keeps its runtimes apart with an isolated world
 * per client and an `f<seq>` ref prefix per frame; a page has no isolated
 * world, so each copy after the first takes the next frame number from a
 * counter on the window and the pinned snapshot prefixes its refs with it.
 * Their other page-wide hooks still interfere, so one copy per document is
 * the supported setup and a later copy warns once.
 */
const WINDOW_COPIES = Symbol.for("playwright-lite:runtimeCopies");
const copySeqs = new WeakMap<Window, number>();

export function copySeq(browserWindow: Window & typeof globalThis) {
  let seq = copySeqs.get(browserWindow);
  if (seq === undefined) {
    const counter = browserWindow as unknown as Record<symbol, unknown>;
    const taken = counter[WINDOW_COPIES];
    seq = typeof taken === "number" && taken > 0 ? taken : 0;
    counter[WINDOW_COPIES] = seq + 1;
    copySeqs.set(browserWindow, seq);
    if (seq > 0)
      browserWindow.console.warn(
        "playwright-lite is loaded more than once in this document; one copy per document is supported. See https://github.com/enekesabel/playwright-lite#limits"
      );
  }
  return seq;
}

/** Per window, one InjectedScript per test ID attribute. */
const injectedScripts = new WeakMap<
  Window,
  Map<string, { engineCount: number; injectedScript: InjectedScript }>
>();

/**
 * The last ARIA snapshot of each window's document, where `aria-ref` selectors
 * look their refs up. Pinned Playwright has one InjectedScript per document and
 * keeps the snapshot on it; here a document can have several, which share it.
 */
const lastSnapshots = new WeakMap<Window, unknown>();

/**
 * The InjectedScript for the window and test ID attribute, created again once
 * an engine was registered after it, so it always carries the current
 * `customEngines`.
 */
export function injectedScriptFor(
  root: Document | Element,
  testIdAttributeName = DEFAULT_TEST_ID_ATTRIBUTE
) {
  const browserWindow = (root.ownerDocument ?? root).defaultView;
  if (!browserWindow)
    throw new Error("Cannot capture ARIA state without a browser Window.");
  let byTestId = injectedScripts.get(browserWindow);
  if (!byTestId) {
    byTestId = new Map();
    injectedScripts.set(browserWindow, byTestId);
  }
  let entry = byTestId.get(testIdAttributeName);
  if (!entry || entry.engineCount !== customEngines.length) {
    // Each engine is made in registration order before the script, as the
    // constructor makes the evaluated ones before it installs its listeners
    // and observers: a source is evaluated as the constructor would, a
    // function is called as it is, and one that throws leaves nothing behind.
    // One registered while another is made is reached too, as the loop
    // visits what the list gains.
    const engines: (readonly [string, unknown])[] = [];
    for (const engine of customEngines)
      engines.push([
        engine.name,
        "source" in engine
          ? browserWindow.eval(engine.source)
          : engine.create(),
      ]);
    const injectedScript = new InjectedScript(browserWindow, {
      browserName: "chromium",
      customEngines: [],
      frameSeq: copySeq(browserWindow),
      isUnderTest: false,
      isUtilityWorld: false,
      sdkLanguage: "javascript",
      shouldPrependErrorPrefix: false,
      stableRafCount: 0,
      testIdAttributeName,
    });
    for (const [name, engine] of engines)
      injectedScript._engines.set(name, engine);
    Object.defineProperty(injectedScript, "_lastAriaSnapshotForQuery", {
      get: () => lastSnapshots.get(browserWindow),
      set: (snapshot) => lastSnapshots.set(browserWindow, snapshot),
    });
    keepPaceWhileHidden(injectedScript, browserWindow);
    // The replaced InjectedScript owns the highlight overlay it drew, which
    // the new one cannot remove, so it takes the overlay down first.
    if (entry) {
      highlights.delete(entry.injectedScript);
      entry.injectedScript.hideHighlight();
    }
    entry = { engineCount: customEngines.length, injectedScript };
    byTestId.set(testIdAttributeName, entry);
  }
  return entry.injectedScript;
}

/**
 * Lets the pinned InjectedScript keep its pace in a hidden document, where the
 * browser stops animation frames: its stability check, highlight and
 * `viewportRatio` read their frames from `utils.builtins`, which pinned
 * `UtilityScript` binds to the window's own functions. While the document is
 * visible, the replacements call the window's functions as `timersFor` bound
 * them.
 */
function keepPaceWhileHidden(
  injectedScript: InjectedScript,
  browserWindow: Window & typeof globalThis
) {
  const timers = timersFor(browserWindow);
  // A new object, since pinned `UtilityScript` can hand out one it shares.
  injectedScript.utils.builtins = {
    ...injectedScript.utils.builtins,
    requestAnimationFrame: timers.requestAnimationFrame,
    cancelAnimationFrame: timers.cancelAnimationFrame,
  };
  // Pinned `viewportRatio` waits for an IntersectionObserver report, which
  // only comes with a rendering update. A hidden document gets none, so the
  // ratio is read from layout there, also when the document is hidden while
  // the report is pending.
  const observedRatio = injectedScript.viewportRatio.bind(injectedScript);
  injectedScript.viewportRatio = (element) => {
    if (browserWindow.document.visibilityState === "hidden")
      return Promise.resolve(layoutViewportRatio(element));
    return new Promise((resolve, reject) => {
      const stop = timers.onHidden(() => resolve(layoutViewportRatio(element)));
      observedRatio(element).then(resolve, reject).finally(stop);
    });
  };
}

/**
 * Adds a selector engine for every InjectedScript created from now on; the
 * next `injectedScriptFor()` call creates one. Like Playwright, a source is
 * first evaluated there, and a function first called, so one that throws
 * fails that call.
 */
export function registerSelectorEngine(
  name: string,
  script: string | (() => unknown)
): void {
  customEngines.push(
    typeof script === "function"
      ? { name, create: script }
      : { name, source: `(${script})` }
  );
}

export function parseAriaExpectation(value: string): unknown {
  return parseAriaSnapshot(value);
}
