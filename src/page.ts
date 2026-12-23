import { inputShadowRoot, learnClosedRoots } from "./closedShadowRoots";
import { isWebKit } from "./caret";
import { Evaluation } from "./evaluation";
import type { EvaluationFunction, EvaluationOptions } from "./evaluation";
import {
  AdapterJSHandle,
  assertEvaluationOptions,
  assertMaxArguments,
} from "./jsHandle";
import { flatTreeParent } from "./layoutViewportRatio";
import { asLocatorDescription } from "./locatorFormatting";
import {
  clearHighlights,
  setHighlight,
  injectedScriptFor,
  parseAriaExpectation,
} from "./injected";
import { AdapterTimeoutError, isAdapterTimeoutError } from "./errors";
import { compressCallLog } from "./callLog";
import {
  PageLifetime,
  TargetClosedError,
  guardLifetimeCalls,
  isTargetClosedError,
  prefixApiError,
  type LifetimeCalls,
} from "./lifetime";
import {
  rejectUnsupportedOptions,
  validateBoolean,
  validateDelay,
  validateCallFloat,
  validateForce,
  validateInteger,
  validateNoWaitAfter,
  validateSignal,
  validateString,
  ValidationError,
  withValidationPrefix,
} from "./protocolValidation";
import {
  deadlineDelay,
  deadlineExpiry,
  expiresAtOnce,
  nodeTimerDelay,
} from "./deadline";
import { AdapterElementHandle } from "./elementHandle";
import { bindingsFor, type Binding, type BindingOwner } from "./bindings";
import {
  NETWORK_EVENTS,
  logLineFor,
  networkObservationFor,
  networkPredicate,
  recordRequest,
  type NetworkEventName,
  type NetworkMatch,
  type Request as NetworkRequest,
  type Response as NetworkResponse,
} from "./network";
import { dialogObservationFor, Dialog, type DialogReport } from "./dialog";
import {
  FileChooser,
  fileChooserObservationFor,
  type FileChooserReport,
} from "./fileChooser";
import {
  CONSOLE_EVENT,
  CONSOLE_MESSAGE_LIMIT,
  buildConsoleMessage,
  consoleObservationFor,
  type ConsoleCall,
  type ConsoleMessage,
} from "./console";
import { inputFilePayloads, type InputFiles } from "./inputFiles";
import { keyboardLayout, type KeyboardKeyDescription } from "./keyboardLayout";
import { BrowserMouse, Pointer } from "./mouse";
import { TopLayer } from "./topLayer";
import { BrowserTouchscreen, supportsTouch } from "./touchscreen";
import { PageWebMCP } from "./webmcp";
import { inputTaskFor } from "./inputTask";
import { timersFor } from "./timers";
import type { Disposable, Keyboard, Locator, Page } from "@playwright/test";
import type { ByRoleOptions, LocatorOptions } from "./locator";
import { LOCATOR_BRAND, LocatorImpl } from "./locator";
import type { LocatorBrandPayload } from "./locator";
import { LocatorHandlers, type LocatorHandler } from "./locatorHandlers";
import { asLocator } from "virtual:playwright-lite-injected";
import {
  getByAltTextSelector,
  getByLabelSelector,
  getByPlaceholderSelector,
  getByRoleSelector,
  getByTestIdSelector,
  getByTextSelector,
  getByTitleSelector,
  currentTestIdAttribute,
} from "./selectors";
import {
  capture,
  ELEMENT_SCREENSHOT_OPTIONS,
  enclosingIntRect,
  PAGE_SCREENSHOT_OPTIONS,
  pageRegion,
  pageScreenshotEncoding,
  type ElementScreenshotOptions,
  type PageScreenshotOptions,
} from "./screenshot";
import {
  Element,
  HTMLElement,
  ShadowRoot,
  Event,
  Map,
  Set,
  Promise,
  Symbol,
  Error,
  TypeError,
  RegExp,
  Array,
  Object,
  URL,
  Date,
  JSON,
  Math,
} from "virtual:playwright-lite-globals";

type InjectedExpectation = {
  matches: boolean;
  received?: { value?: unknown; ariaSnapshot?: string };
};

export type LocatorExpectationResult = {
  matches: boolean;
  received?: { value?: unknown; ariaSnapshot?: string };
  timedOut?: boolean;
  errorMessage?: string;
  log?: string[];
};

export type LocatorExpectationOptions = Record<string, unknown> & {
  isNot?: boolean;
  signal?: AbortSignal;
  timeout?: number;
};

type LocatorExpectationAttempt = {
  matches: boolean;
  received?: { value?: unknown; ariaSnapshot?: string };
  /** What the call log names as `locator resolved to …`. */
  resolvedTo?: string;
  missing: boolean;
  /** Takes the ARIA snapshot a failure reports for this check. */
  ariaSnapshot?: () => string | undefined;
};

const DEFAULT_EXPECT_TIMEOUT = 5_000;
const EXPECT_RETRY_BACKOFF = [20, 50, 100, 100, 500];
/**
 * Pinned client/timeoutSettings.ts: every call that takes a timeout, except an
 * assertion, has this default. `page.evaluate()` takes none and has no limit.
 */
const DEFAULT_PLAYWRIGHT_TIMEOUT = 30_000;
const ACTION_RETRY_DELAY = 50;
/** The most lines a browser inserts without a pause a user would notice. */
const LONG_TEXT_LINES = 100;
const QUERY_RETRY_DELAY = 50;
const CURRENT_DOCUMENT_WAIT_POLL_DELAY = 20;

/** Cross-realm brand symbol used to identify this package's Page instances. */
export const PAGE_BRAND = Symbol.for("playwright-lite:page");
const PAGE_BRAND_TOKEN = Object.freeze({});

type ActionPoint = { x: number; y: number };
export type ActionDeadline = {
  timeout: number;
  expiresAt: number;
  signal?: AbortSignal;
  /** The timeout check's error, held for `attachActionSignal`. */
  refused?: { error: unknown };
};
type ActionTarget = { element: Element; point: ActionPoint };

export type SelectorQueryOptions = {
  signal?: AbortSignal;
  strict?: boolean;
  timeout?: number;
};

export type LocatorQueryOptions = Omit<SelectorQueryOptions, "strict">;

/** Visibility reads are one-shot: no `signal`, and `timeout` is ignored. */
export type SelectorVisibilityOptions = { strict?: boolean; timeout?: number };

export type LocatorVisibilityOptions = Omit<
  SelectorVisibilityOptions,
  "strict"
>;

export type WaitForSelectorOptions = {
  signal?: AbortSignal;
  state?: "attached" | "detached" | "visible" | "hidden";
  strict?: boolean;
  timeout?: number;
};

type PageActionOptions = { signal?: AbortSignal; timeout?: number };
type PageActionWithNoWaitAfterOptions = PageActionOptions & {
  noWaitAfter?: boolean;
};
type PageStrictActionOptions = PageActionOptions & { strict?: boolean };
type PageStrictActionWithNoWaitAfterOptions = PageStrictActionOptions &
  PageActionWithNoWaitAfterOptions;
/** Shared by `fill` and `selectOption`, which take `force` in the protocol. */
type PageForcibleActionOptions = PageStrictActionWithNoWaitAfterOptions & {
  force?: boolean;
};
/** Shared by `press` and `type`, which take the same options. */
type PageKeyboardInputOptions = PageStrictActionWithNoWaitAfterOptions & {
  delay?: number;
};
type PageSetInputFilesOptions = PageActionWithNoWaitAfterOptions & {
  strict?: boolean;
};
/**
 * `steps` is `int?` in the pinned click and dblclick protocol parameters. The
 * public types declare it on the `Locator` and `ElementHandle` forms only, so
 * the shared option type carries it for every form of those two members.
 */
type SteppedPointerOptions = { steps?: number };
type AddTagOptions = NonNullable<Parameters<Page["addStyleTag"]>[0]>;
type AddScriptTagOptions = NonNullable<Parameters<Page["addScriptTag"]>[0]>;
export type DropPayload = Parameters<Locator["drop"]>[0];
type DropOptions = NonNullable<Parameters<Locator["drop"]>[1]>;
export type PointerActionOptions = NonNullable<Parameters<Page["click"]>[1]> &
  SteppedPointerOptions;
type HoverActionOptions = NonNullable<Parameters<Page["hover"]>[1]>;
type TapActionOptions = NonNullable<Parameters<Page["tap"]>[1]>;
type DragAndDropOptions = NonNullable<Parameters<Page["dragAndDrop"]>[2]>;
/** The two actions of a drag, as pinned frames.ts `dragAndDrop` names them. */
type PointerActionName =
  "click" | "dblclick" | "hover" | "tap" | "move and down" | "move and up";
type DoubleClickActionOptions = NonNullable<Parameters<Page["dblclick"]>[1]> &
  SteppedPointerOptions;
type CheckedActionOptions = NonNullable<Parameters<Page["check"]>[1]>;

type WaitForFunctionOptions = {
  polling?: number | "raf";
  signal?: AbortSignal;
  timeout?: number;
};

type CurrentDocumentWaitOptions = {
  signal?: AbortSignal;
  timeout?: number;
  waitUntil?: string;
};

type URLMatch = Parameters<Page["waitForURL"]>[0];

type Listener = (...args: unknown[]) => unknown;
type ListenerEntry = { listener: Listener; once: boolean };
type PendingListener = {
  settled: Promise<unknown>;
  onError: (error: unknown) => void;
};
type RemoveAllListenersOptions = {
  behavior?: "wait" | "ignoreErrors" | "default";
};
type EventPredicate = (payload: unknown) => boolean | Promise<boolean>;
type WaitForEventOptions =
  | EventPredicate
  | { predicate?: EventPredicate; signal?: AbortSignal; timeout?: number };

type NetworkWaitOptions = { signal?: AbortSignal; timeout?: number };

type PageExpectationExpression = "to.have.title" | "to.have.url";

type PageExpectationOptions = {
  expected: string | RegExp | URLMatch;
  ignoreCase?: boolean;
  isNot?: boolean;
  signal?: AbortSignal;
  timeout?: number;
  /** The pinned expect step title heading the call log. */
  title?: string;
};

/** What `Page._expect` reports to the page matchers. */
export type PageExpectationResult = {
  matches: boolean;
  received?: { value?: string; ariaSnapshot?: string };
  timedOut?: boolean;
  errorMessage?: string;
  log?: string[];
};

type CurrentDocumentObservation =
  | { completed: true }
  | { timedOut: true }
  | { aborted: Error }
  | { error: unknown };

type SnapshotMethod = "ariaSnapshot" | "ariaSnapshotJSON";

export type AriaSnapshotOptions = {
  boxes?: boolean;
  depth?: number;
  mode?: "ai" | "default";
  signal?: AbortSignal;
  timeout?: number;
};

type QueryState = "enabled" | "disabled" | "editable" | "checked";

type QueryStateResult =
  | { matches: boolean; received: string; isRadio?: boolean }
  | { matches: false; received: "error:notconnected" };

export type SelectOptionValue = {
  index?: number;
  label?: string;
  value?: string;
};

/** Pinned elementHandle.ts:241 also accepts handles to the option elements. */
export type SelectOptionValues =
  | string
  | SelectOptionValue
  | AdapterElementHandle
  | (string | SelectOptionValue | AdapterElementHandle)[]
  | null;

type QueryCapableInjectedScript = {
  elementState(
    element: Element,
    state: QueryState | "non-inert"
  ): QueryStateResult;
  retarget(
    element: Element,
    behavior: "follow-label" | "button-link"
  ): Element | null;
};

// The document is the root frame. Only descent through iframe elements can clear this flag.
const frameVisible = true;

type ExpectCapableInjectedScript = {
  expect(
    element: Element | undefined,
    options: { expression: string } & Record<string, unknown>,
    elements: Element[],
    frameVisible: boolean
  ): Promise<InjectedExpectation>;
  ariaSnapshotForExpectFailure(
    element: Element,
    options: { mode: "default" }
  ): string;
  _ariaSnapshotForExpect(
    element: Element,
    options: { expression: string } & Record<string, unknown>,
    frameVisible: boolean
  ): string | undefined;
};

type ActionState = "visible" | "enabled" | "editable" | "stable" | "non-inert";

type ActionableInjectedScript = {
  checkElementStates(
    element: Element,
    states: ActionState[],
    frameVisible: boolean
  ): Promise<"error:notconnected" | { missingState: ActionState } | undefined>;
  expectHitTarget(
    point: { x: number; y: number },
    element: Element
  ): "done" | { hitTargetDescription: string };
  setupHitTargetInterceptor(
    element: Element,
    action: "hover" | "mouse" | "tap" | "drag",
    point: ActionPoint,
    trial: boolean
  ): string | { stop(): "done" | { hitTargetDescription: string } };
  fill(
    element: Element,
    value: string
  ): "error:notconnected" | "needsinput" | "done";
  focusNode(
    element: Element,
    resetSelectionIfNotFocused?: boolean
  ): "error:notconnected" | "done";
  blurNode(element: Element): "error:notconnected" | "done";
  selectOptions(
    element: Element,
    options: (Node | { valueOrLabel: string } | SelectOptionValue)[]
  ):
    | "error:notconnected"
    | "error:optionsnotfound"
    | "error:optionnotenabled"
    | string[];
  selectText(element: Element): "error:notconnected" | "done";
  dispatchEvent(node: Node, type: string, eventInitObj: object): void;
};

/**
 * One page's use of a host source. `start` subscribes this page and returns
 * the release; the feed holds a subscription while a listener wants the
 * source, and another for good once `retain` is called. For a host observation,
 * `start` always subscribes the page's one stable reporter, which the
 * observation counts once per call, so holding both never reports a call twice.
 */
class PageFeed {
  private stopListening: (() => void) | undefined;
  private stopRetained: (() => void) | undefined;
  private released = false;

  constructor(private readonly start: () => () => void) {}

  /** Starts or stops the listened subscription to match `wanted`. */
  listen(wanted: boolean): void {
    if (this.released) return;
    if (wanted === (this.stopListening !== undefined)) return;
    if (wanted) {
      this.stopListening = this.start();
      return;
    }
    this.stopListening!();
    this.stopListening = undefined;
  }

  /**
   * Holds a subscription that is never released, as the pinned dispatcher
   * keeps the subscription a log read adds: a log nobody observes cannot be
   * filled later. Only closing the page releases it.
   */
  retain(): void {
    if (this.released || this.stopRetained) return;
    this.stopRetained = this.start();
  }

  /**
   * Ends both subscriptions for good when the page closes. The shared host
   * observation restores its wrappers only once no other page subscribes.
   */
  release(): void {
    this.released = true;
    this.stopListening?.();
    this.stopRetained?.();
    this.stopListening = this.stopRetained = undefined;
  }
}

/**
 * Every async `Page` member, refused once the page has closed; see
 * `guardLifetimeCalls`. `close` is the one exception: closing again resolves.
 */
const PAGE_LIFETIME_CALLS: Record<
  Exclude<LifetimeCalls<PageImpl, Page>, "close">,
  true
> = {
  $: true,
  $$: true,
  $$eval: true,
  $eval: true,
  addLocatorHandler: true,
  addScriptTag: true,
  addStyleTag: true,
  ariaSnapshot: true,
  ariaSnapshotJSON: true,
  check: true,
  clearConsoleMessages: true,
  clearPageErrors: true,
  click: true,
  consoleMessages: true,
  content: true,
  dblclick: true,
  dispatchEvent: true,
  dragAndDrop: true,
  evaluate: true,
  evaluateHandle: true,
  exposeBinding: true,
  exposeFunction: true,
  fill: true,
  focus: true,
  getAttribute: true,
  goBack: true,
  goForward: true,
  goto: true,
  hideHighlight: true,
  hover: true,
  innerHTML: true,
  innerText: true,
  inputValue: true,
  isChecked: true,
  isDisabled: true,
  isEditable: true,
  isEnabled: true,
  isHidden: true,
  isVisible: true,
  pageErrors: true,
  press: true,
  reload: true,
  removeLocatorHandler: true,
  requests: true,
  screenshot: true,
  selectOption: true,
  setChecked: true,
  setInputFiles: true,
  tap: true,
  textContent: true,
  title: true,
  type: true,
  uncheck: true,
  waitForEvent: true,
  waitForFunction: true,
  waitForLoadState: true,
  waitForNavigation: true,
  waitForRequest: true,
  waitForResponse: true,
  waitForSelector: true,
  waitForTimeout: true,
  waitForURL: true,
};

export class PageImpl {
  static {
    guardLifetimeCalls(
      PageImpl.prototype,
      PAGE_LIFETIME_CALLS,
      "page",
      (page) => page.lifetime
    );
  }

  readonly [PAGE_BRAND] = PAGE_BRAND_TOKEN;
  /** Ended by `close()`; see `PageLifetime`. */
  readonly lifetime = new PageLifetime();
  readonly document: Document;
  readonly window: Window & typeof globalThis;
  readonly keyboard: BrowserKeyboard;
  readonly mouse: BrowserMouse;
  readonly touchscreen: BrowserTouchscreen;
  /** The pointer `mouse`, `touchscreen` and the pointer actions share. */
  private readonly pointer: Pointer;
  readonly topLayer: TopLayer;
  readonly evaluation: Evaluation;
  readonly localStorage: PageWebStorage;
  readonly sessionStorage: PageWebStorage;
  /** The main frame's, which is this page's: `mainFrame()` returns the page. */
  readonly webmcp: PageWebMCP;
  private defaultTimeout: unknown;
  private defaultNavigationTimeout: unknown;
  private readonly listeners = new Map<string, ListenerEntry[]>();
  private readonly pendingListeners = new Map<string, Set<PendingListener>>();
  private readonly network: ReturnType<typeof networkObservationFor>;
  private readonly dialogs: ReturnType<typeof dialogObservationFor>;
  /** Pinned server/page.ts `_pageBindings`, shared per window like `network`. */
  readonly bindings: ReturnType<typeof bindingsFor>;
  /** This page's identity and by-value round trip for its own bindings. */
  readonly bindingOwner: BindingOwner = {
    source: { page: this, frame: this },
    toByValue: (value) => this.evaluation.bindingValue(value),
  };
  /** Pinned server/page.ts keeps the recent requests per page, not per realm. */
  private readonly requestLog: NetworkRequest[] = [];
  private readonly documentObservers = new Set<() => void>();
  private unobserveDocument: (() => void) | undefined;
  private readonly pageErrorsBuffer: Error[] = [];
  private readonly consoleObservation: ReturnType<typeof consoleObservationFor>;
  private readonly consoleMessagesBuffer: ConsoleMessage[] = [];
  /**
   * This page's feed from each host source, started while a listener wants
   * it and, for the ones with a log, for good once the log has been read.
   */
  private readonly navigationFeed: PageFeed;
  private readonly networkFeed: PageFeed;
  private readonly dialogFeed: PageFeed;
  private readonly fileChooserFeed: PageFeed;
  private readonly consoleFeed: PageFeed;
  /** Pinned client/page.ts and server/page.ts `_locatorHandlers`, as one. */
  private readonly locatorHandlers: LocatorHandlers;

  /**
   * The `testIdAttribute` this page was created with, which holds until the
   * next `selectors.setTestIdAttribute()`.
   */
  private readonly ownTestIdAttribute:
    { readonly name: string; readonly setting: number } | undefined;

  constructor(
    browserWindow: Window & typeof globalThis,
    testIdAttribute?: string,
    /** The defaults pinned client/timeoutSettings.ts reads from the page's context. */
    private readonly contextTimeouts: {
      timeout?: number;
      navigationTimeout?: number;
    } = {}
  ) {
    this.ownTestIdAttribute =
      testIdAttribute === undefined
        ? undefined
        : { name: testIdAttribute, setting: currentTestIdAttribute().setting };
    this.window = browserWindow;
    this.document = browserWindow.document;
    this.keyboard = new BrowserKeyboard(this);
    inputTaskFor(browserWindow);
    this.topLayer = new TopLayer({
      window: browserWindow,
      query: (selector) => this.resolveAll(selector),
      deepActiveElement: () => this.deepActiveElement(),
    });
    this.pointer = new Pointer({
      window: browserWindow,
      modifiers: () => this.keyboard.modifierState(),
      deepActiveElement: () => this.deepActiveElement(),
      topLayer: this.topLayer,
      assertDeadline: (deadline) => this.assertInputDeadline(deadline),
      wait: (durationMs, deadline) =>
        this.waitWithinActionDeadline(durationMs, deadline),
    });
    this.mouse = new BrowserMouse(this.pointer, this.lifetime);
    this.touchscreen = new BrowserTouchscreen(
      this.pointer,
      this.lifetime,
      browserWindow
    );
    this.evaluation = new Evaluation(this);
    this.localStorage = new PageWebStorage(this, "local");
    this.sessionStorage = new PageWebStorage(this, "session");
    this.webmcp = new PageWebMCP(this, (timeout) =>
      this.resolveTimeout(timeout)
    );
    this.network = networkObservationFor(browserWindow);
    this.dialogs = dialogObservationFor(browserWindow);
    this.bindings = bindingsFor(browserWindow);
    this.consoleObservation = consoleObservationFor(browserWindow);
    this.navigationFeed = new PageFeed(() => this.observeNavigation());
    // One reporter per feed, built here: listening and retaining subscribe
    // the same reporter, and the observation counts subscriptions per
    // reporter, so each call is logged and emitted once on this page.
    // The observation is shared by every `Page` of this window, so a call is
    // intercepted once; the recent-request log stays per page.
    const reportNetwork = (event: NetworkEventName, payload: unknown) => {
      if (event === "request")
        recordRequest(this.requestLog, payload as NetworkRequest);
      this.emit(event, payload);
    };
    this.networkFeed = new PageFeed(() =>
      this.network.subscribe(reportNetwork)
    );
    const reportDialog: DialogReport = (type, message, defaultValue, box) => {
      const dialog = new Dialog(
        type,
        message,
        defaultValue,
        box,
        () => this as unknown as Page
      );
      box.closed.push(() => this.emit("dialogclosed", dialog));
      this.emit("dialog", dialog);
    };
    this.dialogFeed = new PageFeed(() => this.dialogs.subscribe(reportDialog));
    // Pinned server/page.ts `_onFileChooserOpened`: `isMultiple` is the
    // input's `multiple` at activation, and one chooser reaches every listener.
    const reportFileChooser: FileChooserReport = (input) => {
      this.emit(
        "filechooser",
        new FileChooser(
          this as unknown as Page,
          this.lifetime,
          this.elementHandleFor(input)!,
          !!input.multiple
        )
      );
    };
    const fileChoosers = fileChooserObservationFor(browserWindow);
    this.fileChooserFeed = new PageFeed(() =>
      fileChoosers.subscribe(reportFileChooser)
    );
    const reportConsole = (call: ConsoleCall) => {
      const message = buildConsoleMessage(
        this as unknown as Page,
        call.type,
        call.args.map((arg) => this.evaluation.handleFor(arg)),
        call.text,
        call.location,
        call.timestamp
      );
      this.consoleMessagesBuffer.push(message);
      ensureArrayLimit(this.consoleMessagesBuffer, CONSOLE_MESSAGE_LIMIT);
      this.emit(CONSOLE_EVENT, message);
    };
    this.consoleFeed = new PageFeed(() =>
      this.consoleObservation.subscribe(reportConsole)
    );
    this.locatorHandlers = new LocatorHandlers(this);
    this.startPageErrorCollection();
  }

  /**
   * The InjectedScripts that drew this page's highlights. A test ID
   * attribute change gives the page another one, and the earlier one still
   * owns what it drew, which the page must keep able to remove.
   */
  private readonly highlighters = new Set<
    ReturnType<typeof injectedScriptFor>
  >();

  private get injected() {
    return injectedScriptFor(this.document, this.testIdAttribute);
  }

  /** The attribute `getByTestId` matches: the latest one set. */
  get testIdAttribute(): string {
    const shared = currentTestIdAttribute();
    const own = this.ownTestIdAttribute;
    return own && own.setting >= shared.setting ? own.name : shared.name;
  }

  static fromWindow(
    browserWindow: Window & typeof globalThis = window,
    testIdAttribute?: string,
    contextTimeouts?: { timeout?: number; navigationTimeout?: number }
  ) {
    return new PageImpl(browserWindow, testIdAttribute, contextTimeouts);
  }

  // ── Resolution ──────────────────────────────────────────────────

  /** Pinned protocol validation of every `selector: tString` parameter. */
  private parseSelector(selector: string) {
    return this.injected.parseSelector(validateString(selector, "selector"));
  }

  resolveAll(selector: string): Element[] {
    try {
      const parsed = this.parseSelector(selector);
      return this.injected.querySelectorAll(parsed, this.document);
    } catch (error) {
      throw presentOriginalXPath(error, selector);
    }
  }

  /**
   * Mirrors pinned Frame.resolveSelector: the first match now, neither
   * waited for nor strict, regenerated by the InjectedScript's own selector
   * generator. The single document has no parent frame to prefix.
   */
  resolveSelector(selector: string): string {
    let element: Element | undefined;
    try {
      const parsed = this.parseSelector(selector);
      element = this.injected.querySelector(parsed, this.document, false);
    } catch (error) {
      throw presentOriginalXPath(error, selector);
    }
    if (!element) throw new Error(`No element matching ${selector}`);
    const generated = this.injected.generateSelectorSimple(element);
    if (!generated)
      throw new Error(`Unable to generate locator for ${selector}`);
    return generated;
  }

  resolveWithinElement(
    root: Element,
    selector: string,
    strict: boolean
  ): Element | undefined {
    try {
      const parsed = this.parseSelector(selector);
      return this.injected.querySelector(parsed, root, strict);
    } catch (error) {
      throw presentOriginalXPath(error, selector);
    }
  }

  resolveAllWithinElement(root: Element, selector: string): Element[] {
    try {
      const parsed = this.parseSelector(selector);
      return this.injected.querySelectorAll(parsed, root);
    } catch (error) {
      throw presentOriginalXPath(error, selector);
    }
  }

  elementHandleFor(element: Element | undefined): AdapterElementHandle | null {
    return element ? new AdapterElementHandle(this, element) : null;
  }

  previewNode(node: Node): string {
    return this.injected.previewNode(node);
  }

  // ── State ───────────────────────────────────────────────────────

  elementState(element: Element, state: "visible" | "hidden") {
    return this.injected.elementState(element, state, frameVisible);
  }

  async addHighlight(selector: string, style?: string): Promise<void> {
    if (style !== undefined) style = validateString(style, "style");
    try {
      const injected = this.injected;
      this.highlighters.add(injected);
      setHighlight(injected, this, selector, {
        selector: this.parseSelector(selector),
        cssStyle: style,
      });
    } catch (error) {
      throw presentOriginalXPath(error, selector);
    }
  }

  async removeHighlight(selector: string): Promise<void> {
    for (const injected of this.highlighters)
      setHighlight(injected, this, selector);
  }

  async hideHighlight(): Promise<void> {
    this.dropHighlights();
  }

  private dropHighlights() {
    for (const injected of this.highlighters) clearHighlights(injected, this);
    this.highlighters.clear();
  }

  // ── Selector query operations ──────────────────────────────────

  async getAttribute(
    selector: string,
    name: string,
    options?: SelectorQueryOptions
  ): Promise<string | null> {
    return withAbortPrefix("page.getAttribute", () =>
      this.query(
        selector,
        `page.getAttribute(${JSON.stringify(selector)}, ${JSON.stringify(name)})`,
        options,
        false,
        (element) => element.getAttribute(name)
      )
    );
  }

  async textContent(
    selector: string,
    options?: SelectorQueryOptions
  ): Promise<string | null> {
    return withAbortPrefix("page.textContent", () =>
      this.query(
        selector,
        `page.textContent(${JSON.stringify(selector)})`,
        options,
        false,
        (element) => element.textContent
      )
    );
  }

  async inputValue(
    selector: string,
    options?: SelectorQueryOptions
  ): Promise<string> {
    return withAbortPrefix("page.inputValue", () =>
      this.query(
        selector,
        `page.inputValue(${JSON.stringify(selector)})`,
        options,
        false,
        (element) => this.inputValueForElement(element)
      )
    );
  }

  async isEnabled(
    selector: string,
    options?: SelectorQueryOptions
  ): Promise<boolean> {
    return withAbortPrefix("page.isEnabled", () =>
      this.queryState(selector, "enabled", options, false)
    );
  }

  async isDisabled(
    selector: string,
    options?: SelectorQueryOptions
  ): Promise<boolean> {
    return withAbortPrefix("page.isDisabled", () =>
      this.queryState(selector, "disabled", options, false)
    );
  }

  async isChecked(
    selector: string,
    options?: SelectorQueryOptions
  ): Promise<boolean> {
    return withAbortPrefix("page.isChecked", () =>
      this.queryState(selector, "checked", options, false)
    );
  }

  async $(
    selector: string,
    options: Pick<SelectorQueryOptions, "strict"> = {}
  ): Promise<AdapterElementHandle | null> {
    assertDollarOptions(options);
    return withValidationPrefix("page.$", () =>
      this.elementHandleFor(
        this.resolveLocatorElement(selector, options.strict === true)
      )
    );
  }

  async $$(selector: string): Promise<AdapterElementHandle[]> {
    return withValidationPrefix("page.$$", () =>
      this.resolveAll(selector).map((element) =>
        this.elementHandleFor(element)!
      )
    );
  }

  async waitForSelector(
    selector: string,
    options: WaitForSelectorOptions = {}
  ): Promise<AdapterElementHandle | null> {
    return await withAbortPrefix("page.waitForSelector", () =>
      withValidationPrefix("page.waitForSelector", () =>
        this.waitForSelectorInRoot(
          this.document,
          selector,
          withoutLegacyWaitForSelectorOptions(options)
        )
      )
    );
  }

  async locatorElementHandle(selector: string, options: LocatorQueryOptions) {
    return this.waitForSelectorInRoot(
      this.document,
      selector,
      {
        strict: true,
        state: "attached",
        signal: options.signal,
        timeout: options.timeout,
      },
      "locator.elementHandle"
    );
  }

  async waitForSelectorWithinElement(
    root: Element,
    selector: string,
    options: WaitForSelectorOptions = {}
  ): Promise<AdapterElementHandle | null> {
    return await withAbortPrefix("elementHandle.waitForSelector", () =>
      withValidationPrefix("elementHandle.waitForSelector", () =>
        this.waitForSelectorInRoot(
          root,
          selector,
          options,
          "elementHandle.waitForSelector"
        )
      )
    );
  }

  /**
   * Adapts the client Locator._expect protocol to InjectedScript.expect.
   *
   * Pinned `Frame.expect` performs one check and then retries with
   * bounded backoff. InjectedScript remains responsible for each matcher
   * evaluation. This method only supplies the client/server orchestration that
   * is feasible within the controlled document.
   *
   * `title` is the pinned expect step title that heads the call log: the
   * custom expect message, or `Expect "<not ><matcher>"`. A page assertion
   * passes no selector: as in pinned `Frame.expect`, it logs no `waiting for`
   * line and checks `body`, the only such assertion being `to.match.aria`.
   */
  async expect(
    selector: string | undefined,
    expression: string,
    options: Record<string, unknown>,
    title = `Expect "${expression}"`
  ): Promise<LocatorExpectationResult> {
    const effectiveSelector = selector ?? "body";
    const expectOptions = options as LocatorExpectationOptions;
    const isNot = !!expectOptions.isNot;
    const timeout = expectationTimeout(expectOptions.timeout);
    const signal = this.lifetime.bind(expectOptions.signal);
    // Raw pinned progress lines; `compressCallLog` renders them on failure.
    const subtitle = selector && asLocatorDescription(selector);
    if (subtitle) title += " " + subtitle.replaceAll("\n", "\\n");
    const log = [expectationTitleLine(title, timeout ?? 0)];
    const waitingFor = selector
      ? [`waiting for ${asLocator("javascript", selector)}`]
      : [];
    if (signal.aborted)
      return isTargetClosedError(signal.reason)
        ? unmatchedExpectation("aborted", isNot, signal, [
            ...log,
            ...waitingFor,
          ])
        : alreadyAbortedExpectationResult(isNot, signal);
    if (timeout === undefined) return { matches: isNot, log: [] };

    let lastAttempt: LocatorExpectationAttempt | undefined;
    const unmatched = (ending: UnmatchedEnding): LocatorExpectationResult =>
      unmatchedExpectation(
        ending,
        isNot,
        signal,
        log,
        lastAttempt && {
          received: withAriaSnapshot(lastAttempt),
          errorMessage: lastAttempt.missing
            ? "Error: element(s) not found"
            : undefined,
        }
      );

    let injectedOptions: LocatorExpectationOptions;
    try {
      injectedOptions = injectedExpectationOptions(expression, options);
    } catch (error) {
      return unmatched({ error });
    }
    log.push(...waitingFor);
    const deadline = deadlineExpiry(timeout);

    // Pinned `Frame._expectInternal` logs every check that does not settle the
    // assertion, the one-shot check included.
    const check = async (): Promise<LocatorExpectationAttempt> => {
      const attempt = await this.expectOnce(
        effectiveSelector,
        expression,
        injectedOptions
      );
      if (attempt.matches === isNot)
        log.push(...attemptLog(expression, attempt));
      return attempt;
    };

    // Pinned Frame.expect runs the locator handlers before its first check
    // and before every retry, within the assertion's timeout. Their pinned
    // call log lines are nested under `waiting for`.
    const preChecks = async (): Promise<"done" | "timedOut" | "aborted"> => {
      if (!this.locatorHandlers.size) return "done";
      try {
        await this.locatorHandlers.checkpoint(
          { timeout, expiresAt: deadline, signal },
          (line) => log.push(`  ${line}`),
          () => new AdapterTimeoutError(`Timeout ${timeout}ms exceeded.`)
        );
        return "done";
      } catch (error) {
        if (error instanceof AdapterTimeoutError) return "timedOut";
        if (signal?.aborted) return "aborted";
        throw error;
      }
    };

    if (this.locatorHandlers.size) {
      const firstPreCheck = await preChecks();
      if (firstPreCheck !== "done") return unmatched(firstPreCheck);
    }

    // The pinned server performs an immediate check before entering its retry
    // loop. It lets already-matching assertions succeed even with tiny timeouts.
    try {
      lastAttempt = await check();
    } catch (error) {
      return unmatched({ error });
    }
    if (lastAttempt.matches !== isNot) return { matches: !isNot };

    // `_expect` below logs its document reads on this same schedule.
    let retryIndex = 0;

    while (Date.now() < deadline) {
      const backoff = expectationBackoff(timeout, retryIndex++);
      const delay = Math.min(backoff, Math.max(0, deadline - Date.now()));
      if (
        delay > 0 &&
        !(await waitForExpectationRetry(this.window, delay, signal))
      )
        return unmatched("aborted");

      if (signal.aborted) return unmatched("aborted");

      if (this.locatorHandlers.size) {
        const preCheck = await preChecks();
        if (preCheck !== "done") return unmatched(preCheck);
      }

      // Pinned `_expectInternal` runs each check under `progress.race`, so a
      // check the browser never answers still ends at the deadline.
      const expired = new AdapterTimeoutError("");
      try {
        lastAttempt = await this.waitForActionDeadline(
          check(),
          { expiresAt: deadline, signal },
          () => expired
        );
      } catch (error) {
        if (error === expired) return unmatched("timedOut");
        if (signal.aborted) return unmatched("aborted");
        return unmatched({ error });
      }
      if (lastAttempt.matches !== isNot) return { matches: !isNot };
    }

    return unmatched("timedOut");
  }

  /**
   * Page-owned expectation seam for the public page matchers. The matcher
   * wrapper supplies only the expression and expected value; this method owns
   * current-document observation, retry timing, cancellation, and the last
   * received value just like the locator expectation seam above.
   */
  async _expect(
    expression: "to.match.aria",
    options: LocatorExpectationOptions & { title?: string }
  ): Promise<LocatorExpectationResult>;
  async _expect(
    expression: PageExpectationExpression,
    options: PageExpectationOptions
  ): Promise<PageExpectationResult>;
  async _expect(
    expression: PageExpectationExpression | "to.match.aria",
    pageOptions: PageExpectationOptions | LocatorExpectationOptions
  ): Promise<PageExpectationResult | LocatorExpectationResult> {
    // Pinned `toMatchAriaSnapshot` asserts a page through its main
    // frame's `_expect` with no selector.
    if (expression === "to.match.aria") {
      const { title, ...rest } = pageOptions as LocatorExpectationOptions & {
        title?: string;
      };
      return this.expect(undefined, expression, rest, title);
    }
    const options = pageOptions as PageExpectationOptions;
    const isNot = !!options.isNot;
    const predicate = isURLPredicateExpectation(options.expected);
    const timeout = predicate
      ? this.urlPredicateTimeout(options.timeout)
      : expectationTimeout(options.timeout);
    validateSignal(expression, options.signal);
    const signal = this.lifetime.bind(options.signal);
    const title =
      options.title ??
      `Expect "${isNot ? "not " : ""}${expression === "to.have.title" ? "toHaveTitle" : "toHaveURL"}"`;

    const read = (): { matches: boolean; received: string } => {
      const received =
        expression === "to.have.title"
          ? this.document.title
          : this.window.location.href;
      const matches =
        expression === "to.have.title"
          ? titleMatches(received, options.expected, options.ignoreCase)
          : expectedURLMatches(
              received,
              options.expected as URLMatch,
              options.ignoreCase
            );
      return { matches, received };
    };

    // Pinned `Frame.expect` checks the document element (`:root`) when no
    // locator is given, so the page log names it as the resolved locator.
    // Raw pinned progress lines; `compressCallLog` renders them on failure.
    const log = [expectationTitleLine(title, timeout ?? 0)];
    if (signal.aborted)
      return isTargetClosedError(signal.reason)
        ? unmatchedExpectation("aborted", isNot, signal, log)
        : alreadyAbortedExpectationResult(isNot, signal);
    if (timeout === undefined) return { matches: isNot, log: [] };

    // The document is read on every observation, every 20 ms at least. The
    // log records a failing read on the retry schedule of `expect` above, as
    // the pinned server logs each of its retries, so the counts stay
    // comparable and a long wait stays readable.
    let retryIndex = 0;
    let nextLogAt = 0;
    const check = () => {
      const last = read();
      if (last.matches === isNot && Date.now() >= nextLogAt) {
        log.push(
          `  locator resolved to ${this.previewNode(this.document.documentElement)}`,
          `  unexpected value "${last.received}"`
        );
        nextLogAt = Date.now() + expectationBackoff(timeout, retryIndex++);
      }
      return last;
    };
    const unmatched = (
      ending: UnmatchedEnding,
      last?: { received: string }
    ): PageExpectationResult =>
      // A URL predicate or pattern waits through pinned `waitForURL`, whose
      // abort reaches the matcher as the assertion error. That matcher shows
      // no call log or ARIA snapshot.
      predicate && ending === "aborted" && !isTargetClosedError(signal.reason)
        ? {
            matches: isNot,
            received: last && { value: last.received },
            errorMessage: `Error: ${assertionAbortedMessage(signal.reason)}`,
          }
        : unmatchedExpectation(
            ending,
            isNot,
            signal,
            log,
            last && {
              // Pinned `InjectedScript._ariaSnapshotForExpect` snapshots the
              // page for a failing title or URL check.
              received: {
                value: last.received,
                ariaSnapshot: predicate ? undefined : this.bodyAriaSnapshot(),
              },
            }
          );

    // Pinned Frame.expect runs the locator handlers before its first check
    // and before every retry, on the assertion's one deadline. A retry here is
    // a document observation, so one due while observing runs first and the
    // check waits for the next observation. Their pinned call log lines are
    // nested under the step title.
    const handlerDeadline = {
      timeout,
      expiresAt: deadlineExpiry(timeout),
      signal,
    };
    const logHandler = (line: string) => log.push(`  ${line}`);
    const handlerTimeout = () =>
      new AdapterTimeoutError(`Timeout ${timeout}ms exceeded.`);
    if (this.locatorHandlers.size) {
      try {
        await this.locatorHandlers.checkpoint(
          handlerDeadline,
          logHandler,
          handlerTimeout
        );
      } catch (error) {
        if (error instanceof AdapterTimeoutError) return unmatched("timedOut");
        if (signal?.aborted) return unmatched("aborted");
        throw error;
      }
    }

    let last = check();
    if (last.matches !== isNot)
      return { matches: !isNot, received: { value: last.received } };
    // Pinned `Frame.expect` finishes its one-shot check even past the
    // deadline and retries no further. A URL predicate waits through the
    // client's `waitForURL`, whose own timer still runs.
    if (!predicate && Date.now() >= handlerDeadline.expiresAt)
      return unmatched("timedOut", last);

    let result: PageExpectationResult | undefined;
    let checkpoint: Promise<unknown> | undefined;
    let checkpointError: { error: unknown } | undefined;
    const observation = await this.observeCurrentDocument(
      () => {
        if (checkpointError) throw checkpointError.error;
        if (checkpoint) return false;
        if (this.locatorHandlers.size && this.locatorHandlers.due()) {
          checkpoint = this.locatorHandlers
            .checkpoint(handlerDeadline, logHandler, handlerTimeout)
            .then(
              () => (checkpoint = undefined),
              (error: unknown) => {
                // A timed-out or aborted checkpoint leaves the observation to
                // report its own timeout or abort.
                if (!(error instanceof AdapterTimeoutError) && !signal?.aborted)
                  checkpointError = { error };
              }
            );
          return false;
        }
        last = check();
        if (last.matches !== isNot) {
          result = { matches: !isNot, received: { value: last.received } };
          return true;
        }
        return false;
      },
      // One deadline for the whole assertion, as in the pinned Frame.expect:
      // the observation gets what the first checkpoint left of the timeout.
      deadlineDelay(timeout)
        ? Math.max(1, handlerDeadline.expiresAt - Date.now())
        : 0,
      signal
    );
    if (result) return result;
    if ("aborted" in observation) return unmatched("aborted", last);
    if ("error" in observation)
      return unmatched({ error: observation.error }, last);
    // A completed observation always settled `result`.
    return unmatched("timedOut", last);
  }

  /**
   * One pinned `Frame._expectInternal` check. `options` are the
   * InjectedScript expectation options `injectedExpectationOptions` built.
   */
  private async expectOnce(
    selector: string,
    expression: string,
    options: LocatorExpectationOptions
  ): Promise<LocatorExpectationAttempt> {
    const isArray =
      expression === "to.have.count" || expression.endsWith(".array");
    const elements = this.resolveAll(selector);

    if (!elements.length) {
      const attempt = missingExpectationAttempt(expression, options);
      // Pinned `_expectInternal` attaches a page-wide ARIA snapshot to a
      // failing check that found no element, unless the value is a list.
      if (attempt.matches === !!options.isNot && !isArray) {
        attempt.ariaSnapshot = () => this.bodyAriaSnapshot();
      }
      return attempt;
    }

    // Pinned Frame._expectInternal resolves non-array assertions strictly, so
    // `callMatchedElements` lets the InjectedScript build the violation with
    // its generated locators.
    if (!isArray && elements.length > 1)
      throw presentOriginalXPath(
        this.injected.strictModeViolationError(
          this.injected.parseSelector(selector),
          elements
        ),
        selector
      );

    // The pinned script takes an ARIA snapshot for every failing check. On a
    // large page that freezes the app under automation at each retry, so the
    // checks run without it and the assertion's failure takes the last one.
    const pinned = this.injected as typeof this.injected &
      ExpectCapableInjectedScript;
    const injected: typeof pinned = Object.create(pinned, {
      _ariaSnapshotForExpect: { value: () => undefined },
    });
    const expectation = { expression, ...options };
    const result = await injected.expect(
      elements[0],
      expectation,
      elements,
      frameVisible
    );
    return {
      ariaSnapshot: () =>
        pinned._ariaSnapshotForExpect(elements[0], expectation, frameVisible),
      matches: result.matches,
      received: result.received,
      resolvedTo: isArray
        ? elementCount(elements.length)
        : this.previewNode(elements[0]),
      missing: false,
    };
  }

  /**
   * The page-wide ARIA snapshot pinned `Frame._expectInternal` and
   * `InjectedScript._ariaSnapshotForExpect` attach to a failure that has no
   * element of its own to show.
   */
  private bodyAriaSnapshot(): string | undefined {
    if (!this.document.body) return undefined;
    return (
      this.injected as typeof this.injected & ExpectCapableInjectedScript
    ).ariaSnapshotForExpectFailure(this.document.body, { mode: "default" });
  }

  // ── Terminal actions ────────────────────────────────────────────

  async clickSelector(
    selector: string | Element,
    label: string,
    timeout?: number,
    deadline = this.createActionDeadline(timeout),
    options: PointerActionOptions = {}
  ): Promise<void> {
    options = assertPointerActionOptions("click", options);
    await this.performPointerAction(
      selector,
      label,
      "click",
      options,
      deadline
    );
  }

  async dblclickSelector(
    selector: string | Element,
    label: string,
    options: DoubleClickActionOptions = {},
    deadline = this.createActionDeadline(options.timeout)
  ): Promise<void> {
    options = assertPointerActionOptions("dblclick", options);
    await this.performPointerAction(
      selector,
      label,
      "dblclick",
      options,
      deadline
    );
  }

  /**
   * Pinned frames.ts `Frame.tap`: the page must support touch, where pinned
   * checks the context's `hasTouch`; then a pointer action whose input is a
   * tap at the action point.
   */
  async tapSelector(
    selector: string | Element,
    label: string,
    options: TapActionOptions = {},
    deadline = this.createActionDeadline(options.timeout)
  ): Promise<void> {
    options = assertPointerActionOptions("tap", options);
    await this.performPointerAction(selector, label, "tap", options, deadline);
  }

  /**
   * Pinned frames.ts `Frame.dragAndDrop`: a "move and down" pointer action
   * on the source at `sourcePosition`, then a "move and up" one on the
   * target at `targetPosition` that moves in `steps` and checks only that
   * the target receives the drop point, not the events. Each is performed
   * also in a trial run, whose press the interceptor blocks, as pinned.
   * `labels` name the source and the target in errors.
   */
  async dragAndDropSelectors(
    source: string,
    target: string,
    labels: { source: string; target: string },
    options: DragAndDropOptions = {},
    apiMethod?: "dragTo"
  ): Promise<void> {
    const method = apiMethod ?? "dragAndDrop";
    const { sourcePosition, targetPosition, steps, ...shared } =
      assertPointerActionOptions(method, options) as DragAndDropOptions;
    const deadline = this.createActionDeadline(options.timeout);
    const log: string[] = [];
    await this.performPointerAction(
      source,
      labels.source,
      "move and down",
      { ...shared, position: sourcePosition },
      deadline,
      undefined,
      apiMethod,
      log
    );
    try {
      await this.performPointerAction(
        target,
        labels.target,
        "move and up",
        { ...shared, position: targetPosition, steps },
        deadline,
        undefined,
        apiMethod,
        log
      );
    } finally {
      this.pointer.forgetReleasedControl();
    }
  }

  /** Pinned dom.ts owns the ordering: actionability, scroll, hit interception,
   * temporary modifiers, input, interception cleanup. Only input is synthetic.
   * `log` carries the call log of an earlier action in the same call, as
   * pinned dragAndDrop's two actions share one. A timeout at any step reports
   * the call log, as pinned progress does.
   */
  private async performPointerAction(
    selector: string | Element,
    label: string,
    action: PointerActionName,
    options: PointerActionOptions,
    deadline: ActionDeadline,
    checked?: boolean,
    apiMethod:
      | PointerActionName
      | "check"
      | "uncheck"
      | "setChecked"
      | "dragTo" = action,
    log: string[] = []
  ): Promise<void> {
    try {
      this.attachActionSignal(deadline, options.signal);
      if (action === "tap" && !supportsTouch(this.window))
        throw new Error(
          "The page does not support tap. Use hasTouch context option to enable touch support."
        );
      while (true) {
        this.assertActionDeadline(deadline);
        try {
          if (checked !== undefined) {
            // Pinned frames.ts runs the locator handlers before it reads the
            // checked state, so an already checked box still runs them.
            if (!options.force && this.locatorHandlers.size)
              await this.locatorHandlers.checkpoint(
                deadline,
                () => {},
                () =>
                  new AdapterTimeoutError(
                    `Timeout ${deadline.timeout}ms exceeded.`
                  )
              );
            const candidate = this.resolvePointerElement(
              selector,
              label,
              options.strict ?? true
            );
            if (this.hasCheckedState(candidate, checked)) return;
          }
          const target = await this.retryActionability(
            selector,
            label,
            action,
            // Pinned dom.ts waits for enabled only before a click or a tap.
            action === "hover" ||
              action === "move and down" ||
              action === "move and up"
              ? ["visible", "stable"]
              : ["visible", "enabled", "stable", "non-inert"],
            true,
            deadline,
            options.position,
            options,
            undefined,
            undefined,
            log
          );
          // A Locator may have resolved a replacement while waiting. Never
          // toggle it when its checked state already satisfies the request.
          if (
            checked !== undefined &&
            this.hasCheckedState(target.element, checked)
          )
            return;
          let interceptor:
            { stop(): "done" | { hitTargetDescription: string } } | undefined;
          if (!options.force) {
            const result = this.actionableInjected.setupHitTargetInterceptor(
              target.element,
              action === "hover" || action === "tap"
                ? action
                : action === "move and up"
                  ? "drag"
                  : "mouse",
              target.point,
              !!options.trial
            );
            if (typeof result === "string")
              throw new Error(
                result === "error:notconnected"
                  ? "Element is not connected"
                  : `Element does not receive pointer events: ${result}`
              );
            interceptor = result;
          }
          const previousModifiers = this.keyboard.modifierState();
          let interception: "done" | { hitTargetDescription: string } = "done";
          try {
            if (options.modifiers)
              await this.keyboard.ensureModifiers(options.modifiers, deadline);
            this.assertActionDeadline(deadline);
            log.push(`  performing ${action} action`);
            // Pinned dom.ts performs a tap and each half of a drag also in a
            // trial run, whose events the interceptor then blocks; a tap
            // leaves the mouse where it is.
            if (action === "tap")
              await this.pointer.tap(target.point, { deadline, action });
            else if (
              !options.trial &&
              (action === "click" || action === "dblclick")
            )
              await this.pointer.click(
                target.point,
                options.button ?? "left",
                action === "dblclick" ? 2 : (options.clickCount ?? 1),
                options.delay,
                { deadline, action },
                options.steps
              );
            else
              await this.pointer.moveTo(
                target.point,
                { deadline, action },
                options.steps
              );
            if (action === "move and down")
              await this.pointer.press("left", 1, { deadline, action });
            else if (action === "move and up")
              await this.pointer.release("left", 1, { deadline, action });
          } finally {
            interception = interceptor?.stop() ?? "done";
            // Cleanup is not input activation and must also run after timeout.
            if (options.modifiers)
              await this.keyboard.ensureModifiers(previousModifiers);
          }
          // Input under way reaches the page whole, as pinned crInput.ts sends
          // it, so the deadline can pass while it runs. Pinned progress then
          // times out the action after the input has landed.
          this.assertActionDeadline(deadline);
          if (interception !== "done")
            throw new Error(
              `Element does not receive pointer events: ${interception.hitTargetDescription}`
            );
          if (action === "move and up") this.pointer.assertControlChanged();
          if (
            !options.trial &&
            checked !== undefined &&
            !this.hasCheckedState(target.element, checked)
          )
            throw new Error("Clicking the checkbox did not change its state");
          // Pinned dom.ts logs these once the input is done.
          log.push(
            `  ${options.trial ? "trial " : ""}${action} action done`,
            "  waiting for scheduled navigations to finish",
            "  navigations have finished"
          );
          return;
        } catch (error) {
          // Pinned progress times out whatever the input did to the handle.
          if (isAdapterTimeoutError(error)) throw error;
          if (typeof selector !== "string" && !selector.isConnected)
            throw new Error("Element is not attached to the DOM", {
              cause: error,
            });
          // The preflight loop handles state/geometry. Only retry a target
          // replacement or interception discovered between preflight and input.
          const message = asError(error).message;
          if (!(
            message === "Element is not connected" ||
            message.startsWith("Element does not receive pointer events") ||
            message.startsWith("No elements found for locator")
          ))
            throw error;
          await this.waitWithinActionDeadline(ACTION_RETRY_DELAY, deadline);
        }
      }
    } catch (error) {
      const result = asError(error);
      const method = label.match(
        /^(page|elementHandle)\.(click|dblclick|hover|check|uncheck|setChecked|tap|dragAndDrop)(?:\(|$)/
      );
      const prefix = method
        ? `${method[1]}.${method[2]}`
        : `locator.${apiMethod}`;
      // guardLifetimeCalls names a timeout from its reason, once.
      if (!isAdapterTimeoutError(result))
        result.message = `${prefix}: ${result.message.replace(new RegExp(`^${action}: `), "")}`;
      // The actionability retries render the log they time out with; a
      // timeout after them, during or after the input, adds it here.
      if (
        isAdapterTimeoutError(result) &&
        log.length &&
        !result.message.includes("\nCall log:\n")
      )
        result.message += `\nCall log:\n${compressCallLog(log).join("\n")}`;
      throw result;
    }
  }

  private resolvePointerElement(
    subject: string | Element,
    label: string,
    strict: boolean
  ): Element {
    if (typeof subject === "string")
      return this.queryElement(subject, label, strict);
    if (!subject.isConnected)
      throw new Error("Element is not attached to the DOM");
    return subject;
  }

  private hasCheckedState(element: Element, checked: boolean): boolean {
    const state = (
      this.injected as typeof this.injected & QueryCapableInjectedScript
    ).elementState(element, "checked");
    if (state.received === "error:notconnected")
      throw new Error("Element is not connected");
    if (state.matches === checked) return true;
    if (!checked && "isRadio" in state && state.isRadio)
      throw new Error(
        "Cannot uncheck radio button. Radio buttons can only be unchecked by selecting another radio button in the same group."
      );
    return state.matches === checked;
  }

  async fillSelector(
    selector: string | Element,
    value: string,
    label: string,
    timeout?: number,
    deadline = this.createActionDeadline(timeout),
    strict = true,
    signal?: AbortSignal,
    apiMethod: "fill" | "clear" = "fill",
    force = false
  ) {
    value = validateString(value, "value");
    this.attachActionSignal(deadline, signal);
    const { element } = await this.retryActionability(
      selector,
      label,
      "fill",
      ["visible", "enabled", "editable", "non-inert"],
      false,
      deadline,
      undefined,
      undefined,
      strict,
      force
    );

    // Pinned InjectedScript validates input types, normalizes settable values,
    // selects the current text, and performs the direct set-value path. It
    // deliberately returns `needsinput` for ordinary text entry; Playwright's
    // server then uses the browser keyboard. We provide that final local input
    // effect below, without reimplementing InjectedScript's validation.
    this.assertActionDeadline(deadline);
    const injected = this.injected as typeof this.injected &
      QueryCapableInjectedScript;
    let result;
    try {
      result = withNativeValueAssignment(
        injected.retarget(element, "follow-label"),
        this.window,
        () => this.actionableInjected.fill(element, value)
      );
    } catch (error) {
      throw injectedFillError(
        asError(error),
        selector,
        label,
        apiMethod,
        force
      );
    }
    if (result === "error:notconnected")
      throw new Error(`Element is not connected for locator ${label}`);
    if (result === "done") return;
    if (result !== "needsinput")
      throw new Error(`Unexpected fill result for locator ${label}: ${result}`);

    // InjectedScript.fill follows labels before selecting text. Apply the
    // browser-local keyboard effect to that same control, not the label.
    const inputTarget = injected.retarget(element, "follow-label");
    if (!inputTarget)
      throw new Error(`Element is not connected for locator ${label}`);
    this.insertFilledText(inputTarget, value, deadline);
  }

  async pressSelector(
    selector: string | Element,
    key: string,
    label: string,
    timeout?: number,
    deadline = this.createActionDeadline(timeout),
    strict = true,
    signal?: AbortSignal,
    delay?: number
  ) {
    this.attachActionSignal(deadline, signal);
    const element =
      typeof selector === "string"
        ? await this.query(
            selector,
            label,
            { signal, timeout },
            strict,
            (candidate) => candidate,
            deadline,
            true
          )
        : this.resolvePointerElement(selector, label, strict);
    this.assertActionDeadline(deadline);
    this.focusElement(element);
    await this.keyboard.press(key, { delay }, deadline);
  }

  async focusSelector(
    selector: string | Element,
    label: string,
    options?: LocatorQueryOptions,
    strict = true
  ): Promise<void> {
    await this.query(
      selector,
      label,
      options,
      strict,
      (element) => {
        const result = this.actionableInjected.focusNode(
          learnClosedRoots(element)
        );
        if (result === "error:notconnected")
          throw new Error(`Element is not connected for locator ${label}`);
      },
      undefined,
      true
    );
  }

  async blurSelector(
    selector: string,
    label: string,
    options?: LocatorQueryOptions
  ): Promise<void> {
    await this.query(
      selector,
      label,
      options,
      true,
      (element) => {
        const result = this.actionableInjected.blurNode(element);
        if (result === "error:notconnected")
          throw new Error(`Element is not connected for locator ${label}`);
      },
      undefined,
      true
    );
  }

  async hoverSelector(
    selector: string | Element,
    label: string,
    timeout?: number,
    deadline = this.createActionDeadline(timeout),
    options: HoverActionOptions = {}
  ): Promise<void> {
    options = assertPointerActionOptions("hover", options);
    await this.performPointerAction(
      selector,
      label,
      "hover",
      options,
      deadline
    );
  }

  async setCheckedSelector(
    selector: string | Element,
    checked: boolean,
    label: string,
    options: CheckedActionOptions = {},
    deadline = this.createActionDeadline(options.timeout),
    apiMethod: "check" | "uncheck" | "setChecked" = "setChecked"
  ): Promise<void> {
    options = assertPointerActionOptions(apiMethod, options);
    if (typeof checked !== "boolean")
      throw new TypeError("checked must be a boolean");
    await this.performPointerAction(
      selector,
      label,
      "click",
      options,
      deadline,
      checked,
      apiMethod
    );
  }

  async selectOptionSelector(
    selector: string | Element,
    values: SelectOptionValues,
    label: string,
    timeout?: number,
    deadline = this.createActionDeadline(timeout),
    strict = true,
    signal?: AbortSignal,
    force = false
  ): Promise<string[]> {
    const options = selectOptionValues(values, this.evaluation);
    this.attachActionSignal(deadline, signal);
    let lastError: Error | undefined;

    while (true) {
      if (Date.now() >= deadline.expiresAt)
        throw new AdapterTimeoutError(
          `Timeout ${deadline.timeout}ms exceeded.${lastError ? ` ${lastError.message}` : ""}`,
          { cause: lastError }
        );
      const { element } = await this.retryActionability(
        selector,
        label,
        "select option",
        ["visible", "enabled", "non-inert"],
        false,
        deadline,
        undefined,
        undefined,
        strict,
        force
      );
      this.assertActionDeadline(deadline);
      const result = this.actionableInjected.selectOptions(element, options);
      if (Array.isArray(result)) return result;

      lastError =
        result === "error:optionnotenabled"
          ? new Error("option being selected is not enabled")
          : result === "error:notconnected"
            ? new Error(`Element is not connected for locator ${label}`)
            : new Error("Options not found");
      const remaining = deadline.expiresAt - Date.now();
      if (remaining <= 0)
        throw new AdapterTimeoutError(
          `Timeout ${deadline.timeout}ms exceeded. ${lastError.message}`,
          { cause: lastError }
        );
      try {
        await this.waitWithinActionDeadline(
          Math.min(ACTION_RETRY_DELAY, remaining),
          deadline
        );
      } catch (error) {
        if (error instanceof AdapterTimeoutError)
          throw new AdapterTimeoutError(
            `Timeout ${deadline.timeout}ms exceeded. ${lastError.message}`,
            { cause: lastError }
          );
        throw error;
      }
    }
  }

  async selectText(
    selector: string | Element,
    label: string,
    timeout?: number,
    deadline = this.createActionDeadline(timeout),
    signal?: AbortSignal,
    force = false
  ): Promise<void> {
    this.attachActionSignal(deadline, signal);
    try {
      const { element } = await this.retryActionability(
        selector,
        label,
        "select text",
        ["visible"],
        false,
        deadline,
        undefined,
        undefined,
        undefined,
        force
      );
      this.assertActionDeadline(deadline);
      const result = this.actionableInjected.selectText(element);
      if (result === "error:notconnected")
        throw new Error(
          typeof selector === "string"
            ? `Element is not connected for locator ${label}`
            : "Element is not attached to the DOM"
        );
    } catch (error) {
      const result = asError(error);
      // The caller's withAbortPrefix names an abort.
      if (result.name === "AbortError") throw result;
      // Page has no selectText: a selector subject is a Locator's.
      const apiName =
        typeof selector === "string"
          ? "locator.selectText"
          : "elementHandle.selectText";
      // guardLifetimeCalls names a timeout from its reason, once.
      if (!isAdapterTimeoutError(result))
        result.message = `${apiName}: ${result.message.replace(/^select text: /, "")}`;
      throw result;
    }
  }

  async scrollLocatorIntoView(
    selector: string | Element,
    label: string,
    timeout?: number,
    deadline = this.createActionDeadline(timeout),
    signal?: AbortSignal
  ): Promise<void> {
    this.attachActionSignal(deadline, signal);
    const { element } = await this.retryActionability(
      selector,
      label,
      "scroll into view",
      ["stable"],
      false,
      deadline,
      undefined,
      // Pinned dom.ts retries this action with a call log. Default options
      // select that cadence and log without changing what is scrolled.
      {}
    );
    this.assertActionDeadline(deadline);
    this.scrollIntoViewIfNeeded(element);
  }

  async waitForState(
    selector: string,
    options: {
      signal?: AbortSignal;
      state: "attached" | "detached" | "visible" | "hidden";
      timeout?: number;
    },
    label: string
  ) {
    await this.waitForSelectorInRoot(
      this.document,
      selector,
      {
        state: options.state,
        signal: options.signal,
        strict: true,
        timeout: options.timeout,
      },
      undefined,
      (timeout, handlerLog) =>
        new AdapterTimeoutError(
          `Timeout ${timeout}ms exceeded.\nCall log:\n  - waiting for ${formatLocator(selector)} to be ${options.state}${handlerLog.map((line) => `\n  - ${line}`).join("")}\n  - Timed out waiting for ${label} to become ${options.state}.`
        )
    );
  }

  async setInputFilesSelector(
    selector: string | Element,
    files: InputFiles,
    options: PageSetInputFilesOptions = {},
    // `method` names the member in validation and timeout messages.
    { strict = false, method = "setInputFiles" } = {}
  ): Promise<void> {
    assertPageActionOptions(method, options, ["noWaitAfter", "strict"]);
    if (options.strict !== undefined && typeof options.strict !== "boolean")
      throw new TypeError(`${method} strict must be a boolean`);
    const payloads = await inputFilePayloads(files, method);
    const deadline = this.createActionDeadline(options.timeout);
    this.attachActionSignal(deadline, options.signal);
    // Mirrors pinned server/dom.ts _setInputFiles: label retargeting and
    // input/multiple/directory validation, without visibility/enabled checks.
    const assign = (element: Element) => {
      this.assertActionDeadline(deadline);
      const input = (
        this.injected as typeof this.injected & QueryCapableInjectedScript
      ).retarget(element, "follow-label");
      if (!input) throw new Error("Element is not connected");
      if (!(input instanceof this.window.HTMLInputElement))
        throw new Error("Node is not an HTMLInputElement");
      if (payloads.length > 1 && !input.multiple && !input.webkitdirectory)
        throw new Error("Non-multiple file input can only accept single file");
      if (input.webkitdirectory)
        throw new Error(
          "[webkitdirectory] input requires passing a path to a directory; directory uploads are not supported."
        );
      const error = this.injected.setInputFiles(input, payloads);
      if (error) throw new Error(error);
    };
    // A handle's node is assigned once, attached or not: the pinned
    // ElementHandle.setInputFiles neither waits nor requires the node to be
    // in the document, so an input a page created and clicked without
    // inserting it still takes the files a file chooser sets.
    if (typeof selector !== "string") return assign(selector);
    await this.query(
      selector,
      selector,
      { signal: options.signal, timeout: options.timeout },
      strict || options.strict === true,
      assign,
      deadline,
      true
    );
  }

  /**
   * Simulates an external drag-and-drop onto the resolved element.
   *
   * Mirrors pinned `server/dom.ts` ElementHandle._drop: the element is
   * awaited visible and stable (never enabled), then one synthetic
   * `DataTransfer` carries the payload through `dragenter`, `dragover` and
   * `drop` at the action point. A `dragover` handler that does not call
   * `preventDefault()` rejects the drop, which ends with `dragleave`.
   */
  async dropSelector(
    selector: string | Element,
    label: string,
    payload: DropPayload,
    options: DropOptions = {},
    strict = true
  ): Promise<void> {
    assertPageActionOptions("drop", options, ["position"]);
    const files =
      payload?.files === undefined
        ? []
        : await inputFilePayloads(payload.files, "drop");
    const data = Object.entries(payload?.data ?? {});
    if (files.length === 0 && data.length === 0)
      throw new Error('At least one of "files" or "data" must be provided.');
    const deadline = this.createActionDeadline(options.timeout);
    this.attachActionSignal(deadline, options.signal);
    const { element, point } = await this.retryActionability(
      selector,
      label,
      "drop",
      ["visible", "stable"],
      true,
      deadline,
      options.position,
      { ...options, strict }
    );
    this.assertActionDeadline(deadline);
    this.dispatchDrop(element, point, files, data);
  }

  /** The page function of pinned `server/dom.ts` ElementHandle._drop. */
  private dispatchDrop(
    element: Element,
    point: ActionPoint,
    files: readonly { name: string; mimeType: string; buffer: string }[],
    data: readonly [string, string][]
  ): void {
    const transfer = new this.window.DataTransfer();
    for (const file of files) {
      const bytes = Uint8Array.from(
        this.window.atob(file.buffer),
        (character) => character.charCodeAt(0)
      );
      transfer.items.add(
        new this.window.File([bytes], file.name, { type: file.mimeType })
      );
    }
    for (const [mimeType, value] of data) transfer.setData(mimeType, value);
    const dragEvent = (type: string) =>
      new this.window.DragEvent(type, {
        bubbles: true,
        cancelable: true,
        composed: true,
        clientX: point.x,
        clientY: point.y,
        dataTransfer: transfer,
      });
    element.dispatchEvent(dragEvent("dragenter"));
    const over = dragEvent("dragover");
    element.dispatchEvent(over);
    if (!over.defaultPrevented) {
      element.dispatchEvent(dragEvent("dragleave"));
      throw new Error(
        "Drop target did not accept the drop — its dragover handler did not call preventDefault()"
      );
    }
    element.dispatchEvent(dragEvent("drop"));
  }

  // ── Setup operations ─────────────────────────────────────────────

  /**
   * Adds a `<script>` tag to the controlled document.
   *
   * Mirrors pinned `server/frames.ts` Frame._addScriptTag and its
   * `addScriptUrl`/`addScriptContent` page functions: a `url` script resolves
   * on its load event and fails naming the source, while `content` is injected
   * as `text/javascript` unless `type` says otherwise.
   */
  async addScriptTag(
    options: AddScriptTagOptions = {}
  ): Promise<AdapterElementHandle> {
    const {
      url = null,
      content = null,
      type = "",
    } = assertAddTagOptions("addScriptTag", options);
    return await this.raceWithCSPError(async () => {
      const script = this.document.createElement("script");
      if (url !== null) {
        script.src = url;
        if (type) script.type = type;
        await this.appendLoadedTag(
          script,
          () => `Failed to load script at ${script.src}`
        );
        return this.elementHandleFor(script)!;
      }
      script.type = type || "text/javascript";
      script.text = content!;
      let error: unknown = null;
      script.onerror = (event) => (error = event);
      this.document.head.appendChild(script);
      if (error) throw error;
      // The pinned code sees a Content Security Policy violation as a console
      // message, which arrives while `appendChild` runs. In the document the
      // browser reports the same violation as a queued event, so let that task
      // run before reporting success, like the pinned asynchronous-CSP path.
      await new Promise<void>((resolve) => this.timers.setTimeout(resolve));
      return this.elementHandleFor(script)!;
    });
  }

  /**
   * Adds a `<link rel="stylesheet">` or `<style type="text/css">` tag to the
   * controlled document.
   *
   * Mirrors pinned `server/frames.ts` Frame._addStyleTag and its
   * `addStyleUrl`/`addStyleContent` page functions, which resolve on the load
   * event of the inserted tag. The pinned page functions reject with the raw
   * error event; this names the stylesheet instead, as the pinned script tag
   * does.
   */
  async addStyleTag(
    options: AddTagOptions = {}
  ): Promise<AdapterElementHandle> {
    const { url = null, content = null } = assertAddTagOptions(
      "addStyleTag",
      options
    );
    return await this.raceWithCSPError(async () => {
      if (url !== null) {
        const link = this.document.createElement("link");
        link.rel = "stylesheet";
        link.href = url;
        await this.appendLoadedTag(
          link,
          () => `Failed to load style at ${link.href}`
        );
        return this.elementHandleFor(link)!;
      }
      const style = this.document.createElement("style");
      style.type = "text/css";
      style.appendChild(this.document.createTextNode(content!));
      await this.appendLoadedTag(
        style,
        () => "Failed to apply the injected style content"
      );
      return this.elementHandleFor(style)!;
    });
  }

  /** Appends a tag to the document head and settles on its load event. */
  private appendLoadedTag(
    tag: HTMLLinkElement | HTMLScriptElement | HTMLStyleElement,
    failure: () => string
  ): Promise<void> {
    const loaded = new Promise<void>((resolve, reject) => {
      tag.onload = () => resolve();
      tag.onerror = () => reject(new Error(failure()));
    });
    this.document.head.appendChild(tag);
    return loaded;
  }

  /**
   * Fails a tag insertion the document's Content Security Policy blocked.
   *
   * Mirrors pinned `server/frames.ts` Frame._raceWithCSPError, which
   * races the insertion against the browser's CSP report. That report reaches
   * the pinned code as a console message; inside the document the browser
   * reports the same violation as a `securitypolicyviolation` event.
   */
  private async raceWithCSPError<T>(action: () => Promise<T>): Promise<T> {
    let violation: SecurityPolicyViolationEvent | undefined;
    let onViolation: (event: Event) => void = () => {};
    const violated = new Promise<void>((resolve) => {
      onViolation = (event) => {
        violation = event as SecurityPolicyViolationEvent;
        resolve();
      };
    });
    this.document.addEventListener("securitypolicyviolation", onViolation);
    let result: T | undefined;
    let error: unknown;
    const completed = action().then(
      (value) => void (result = value),
      (reason: unknown) => void (error = reason)
    );
    try {
      // A tag still loading when the page closes is left to finish.
      await this.lifetime.race(Promise.race([completed, violated]));
    } finally {
      this.document.removeEventListener("securitypolicyviolation", onViolation);
    }
    if (violation)
      throw new Error(
        `Content Security Policy directive "${violation.violatedDirective}" blocked ${violation.blockedURI || "an inline resource"}`
      );
    if (error) throw error;
    return result as T;
  }

  async content(options: { includeShadow?: boolean } = {}): Promise<string> {
    return this.injected.documentContent(
      validateBoolean(options.includeShadow, "includeShadow") ?? false
    );
  }

  /**
   * The browser runtime controls exactly one document, so that document is
   * also its main frame. Child-frame traversal remains unsupported.
   */
  mainFrame() {
    return this;
  }

  // ── Events ──────────────────────────────────────────────────────

  /**
   * Pinned client/eventEmitter.ts is a Node EventEmitter: any event name is
   * accepted, `once` unsubscribes before it fires, and `removeListener` drops
   * the most recently added copy of a listener.
   */
  on(event: string, listener: Listener): this {
    return this.addListener(event, listener);
  }

  addListener(event: string, listener: Listener): this {
    return this.subscribe(event, { listener, once: false }, false);
  }

  prependListener(event: string, listener: Listener): this {
    return this.subscribe(event, { listener, once: false }, true);
  }

  once(event: string, listener: Listener): this {
    return this.subscribe(event, { listener, once: true }, false);
  }

  off(event: string, listener: Listener): this {
    return this.removeListener(event, listener);
  }

  removeListener(event: string, listener: Listener): this {
    const entry = this.listeners
      .get(event)
      ?.findLast((entry) => entry.listener === listener);
    if (entry) this.unsubscribe(event, entry);
    return this;
  }

  // Scope error handling to pending listeners so future subscriptions keep reporting failures.
  removeAllListeners(
    event?: string,
    options?: RemoveAllListenersOptions
  ): this | Promise<void> {
    if (event === undefined) this.listeners.clear();
    else this.listeners.delete(event);
    this.observeHost();
    if (!options) return this;
    const pending =
      event === undefined
        ? [...this.pendingListeners.values()].flatMap((set) => [...set])
        : [...(this.pendingListeners.get(event) ?? [])];
    return this.settlePendingListeners(pending, options);
  }

  private async settlePendingListeners(
    pending: PendingListener[],
    options: RemoveAllListenersOptions
  ): Promise<void> {
    rejectUnsupportedOptions("removeAllListeners", options, ["behavior"]);
    const behavior = options.behavior ?? "default";
    if (!["wait", "ignoreErrors", "default"].includes(behavior))
      throw new TypeError(
        "behavior: expected one of (wait|ignoreErrors|default)"
      );
    if (behavior === "default") return;
    const errors: unknown[] = [];
    for (const listener of pending)
      listener.onError =
        behavior === "wait" ? (error) => errors.push(error) : () => {};
    if (behavior !== "wait") return;
    await Promise.all(pending.map((listener) => listener.settled));
    if (errors.length) throw errors[0];
  }

  /**
   * Pinned client/page.ts `_waitForEvent`: a predicate or options argument,
   * the action timeout, and the listener removed however the wait ends.
   * `close()` rejects it unless it waits for `close`; there is no browser
   * process here, so no crash does.
   */
  async waitForEvent(
    event: string,
    optionsOrPredicate: WaitForEventOptions = {}
  ): Promise<unknown> {
    const options =
      typeof optionsOrPredicate === "function"
        ? { predicate: optionsOrPredicate }
        : optionsOrPredicate;
    rejectUnsupportedOptions("waitForEvent", options, [
      "predicate",
      "signal",
      "timeout",
    ]);
    return await this.waitForPageEvent(
      event,
      options,
      "page.waitForEvent",
      `waiting for event "${event}"`
    );
  }

  /**
   * Pinned client/page.ts `waitForRequest`: a string or `RegExp` is matched
   * with the same `urlMatches` `waitForURL` uses, and a function is awaited as
   * a predicate on the `Request` itself.
   */
  async waitForRequest(
    urlOrPredicate: NetworkMatch<NetworkRequest>,
    options: NetworkWaitOptions = {}
  ): Promise<NetworkRequest> {
    rejectUnsupportedOptions("waitForRequest", options, ["signal", "timeout"]);
    return (await this.waitForPageEvent(
      "request",
      { ...options, predicate: networkPredicate(urlOrPredicate, urlMatches) },
      "page.waitForRequest",
      logLineFor("request", urlOrPredicate)
    )) as NetworkRequest;
  }

  /** Pinned client/page.ts `waitForResponse`, matched like `waitForRequest`. */
  async waitForResponse(
    urlOrPredicate: NetworkMatch<NetworkResponse>,
    options: NetworkWaitOptions = {}
  ): Promise<NetworkResponse> {
    rejectUnsupportedOptions("waitForResponse", options, ["signal", "timeout"]);
    return (await this.waitForPageEvent(
      "response",
      { ...options, predicate: networkPredicate(urlOrPredicate, urlMatches) },
      "page.waitForResponse",
      logLineFor("response", urlOrPredicate)
    )) as NetworkResponse;
  }

  /**
   * Pinned client/page.ts `requests`, which also starts the `request`
   * subscription so the log keeps filling once it has been read.
   */
  async requests(): Promise<NetworkRequest[]> {
    this.networkFeed.retain();
    return [...this.requestLog];
  }

  private async waitForPageEvent(
    event: string,
    options: {
      predicate?: EventPredicate;
      signal?: AbortSignal;
      timeout?: number;
    },
    apiName: string,
    logLine: string
  ): Promise<unknown> {
    // Pinned `Waiter` arms this deadline in the client, so the timeout never
    // meets the protocol validator.
    const timeout = this.clientTimeout(options.timeout);
    const delay = deadlineDelay(timeout);
    const { predicate } = options;
    // The pinned wait rejects on `close` unless `close` is the event awaited;
    // closing emits `close` before it aborts, so that wait resolves first.
    const signal = this.lifetime.bind(options.signal);
    return withAbortPrefix(
      apiName,
      () =>
        new Promise((resolve, reject) => {
          if (signal.aborted) throw actionAborted(signal, false);
          let timer: number | undefined;
          const finish = (done: () => void) => {
            this.removeListener(event, listener);
            signal.removeEventListener("abort", onAbort);
            this.timers.clearTimeout(timer);
            done();
          };
          const listener = async (payload: unknown) => {
            try {
              if (predicate && !(await predicate(payload))) return;
              finish(() => resolve(payload));
            } catch (error) {
              finish(() => reject(error));
            }
          };
          const onAbort = () =>
            finish(() => reject(actionAborted(signal, true)));
          this.addListener(event, listener);
          signal.addEventListener("abort", onAbort, { once: true });
          if (delay)
            timer = this.timers.setTimeout(
              () =>
                finish(() =>
                  reject(
                    new AdapterTimeoutError(
                      `Timeout ${timeout}ms exceeded while ${logLine}`
                    )
                  )
                ),
              delay
            );
        })
    );
  }

  private subscribe(
    event: string,
    entry: ListenerEntry,
    prepend: boolean
  ): this {
    let entries = this.listeners.get(event);
    if (!entries) this.listeners.set(event, (entries = []));
    if (prepend) entries.unshift(entry);
    else entries.push(entry);
    try {
      this.observeHost();
    } catch (error) {
      this.unsubscribe(event, entry);
      throw error;
    }
    return this;
  }

  private unsubscribe(event: string, entry: ListenerEntry) {
    const entries = this.listeners.get(event);
    const index = entries?.indexOf(entry) ?? -1;
    if (index !== -1) entries!.splice(index, 1);
    this.observeHost();
  }

  /**
   * Playwright raises a throwing or rejecting listener as an unhandled
   * exception in Node. Here the listener runs inside the page, where escaping
   * would report it as another page error, so it is logged instead. Listeners
   * are not awaited, as in the pinned emitter; a returned thenable stays
   * pending for `removeAllListeners` to settle.
   */
  private emit(event: string, payload: unknown) {
    const log = (error: unknown) =>
      this.window.console.error(`page.on("${event}"): listener failed`, error);
    const entries = [...(this.listeners.get(event) ?? [])];
    // Before any listener runs, because one can raise the event again, and a
    // `once` listener would then run for that one too.
    for (const entry of entries) if (entry.once) this.unsubscribe(event, entry);
    for (const entry of entries) {
      try {
        const result = entry.listener(payload);
        if (typeof (result as { then?: unknown })?.then === "function")
          this.trackPendingListener(event, Promise.resolve(result), log);
      } catch (error) {
        log(error);
      }
    }
  }

  private trackPendingListener(
    event: string,
    promise: Promise<unknown>,
    onError: (error: unknown) => void
  ) {
    let set = this.pendingListeners.get(event);
    if (!set) this.pendingListeners.set(event, (set = new Set()));
    const pending: PendingListener = { settled: promise, onError };
    pending.settled = promise
      .catch((error) => pending.onError(error))
      .finally(() => set.delete(pending));
    set.add(pending);
  }

  /**
   * `framenavigated` is observed on the host only while a listener for it
   * exists, so the page leaves no trace once it is unsubscribed. Page errors
   * are collected from page creation regardless of `pageerror` subscribers;
   * see `startPageErrorCollection`.
   */
  private observeHost() {
    this.navigationFeed.listen(this.isListened("framenavigated"));
    this.networkFeed.listen(this.isListened(...NETWORK_EVENTS));
    this.dialogFeed.listen(this.isListened("dialog", "dialogclosed"));
    this.fileChooserFeed.listen(this.isListened("filechooser"));
    this.consoleFeed.listen(this.isListened(CONSOLE_EVENT));
  }

  private isListened(...events: readonly string[]): boolean {
    return events.some((event) => (this.listeners.get(event)?.length ?? 0) > 0);
  }

  /**
   * Playwright receives same-document navigations as a browser push
   * (`Page.navigatedWithinDocument`); here they come from the current-document
   * observation `waitForURL` uses. Ceiling: the event can arrive up to one
   * poll tick late, and URL changes within one tick collapse into one event
   * (none when the URL is back at its previous value).
   */
  private observeNavigation(): () => void {
    let url = this.window.location.href;
    return this.observeDocument(() => {
      if (this.window.location.href === url) return;
      url = this.window.location.href;
      this.emit("framenavigated", this);
    });
  }

  /**
   * Pinned server/page.ts registers its `error`/`unhandledrejection`
   * listeners for the page's whole lifetime, not only while a `pageerror`
   * consumer is subscribed: `pageErrors()` must see errors raised before any
   * listener existed. These are page-scoped `window` listeners, not a patch
   * of a host global, so the last-resort rule for patching globals does not
   * apply. They are removed when the page closes.
   */
  private startPageErrorCollection(): void {
    const onError = (event: ErrorEvent) =>
      this.addPageError(pageError(event.error));
    const onRejection = (event: PromiseRejectionEvent) =>
      this.addPageError(pageError(event.reason));
    const { signal } = this.lifetime;
    this.window.addEventListener("error", onError, { signal });
    this.window.addEventListener("unhandledrejection", onRejection, {
      signal,
    });
  }

  /**
   * Pinned server/page.ts `addPageError`: push, then trim to the pinned
   * limit, then emit. `emit` is a no-op without `pageerror` subscribers.
   */
  private addPageError(error: Error): void {
    this.pageErrorsBuffer.push(error);
    ensureArrayLimit(this.pageErrorsBuffer, 200);
    this.emit("pageerror", error);
  }

  // ── Lifetime ────────────────────────────────────────────────────

  /**
   * Pinned client/page.ts `close`, disposing this instance rather than the
   * document, which stays open: nothing is unloaded, so a truthy
   * `runBeforeUnload` is rejected. The host subscriptions this page holds are
   * released, each shared wrapper only once no other page needs it; `close`
   * fires; then every pending call rejects with the closed error, carrying
   * `reason` when one is given, and every later call rejects with it.
   * Closing again resolves.
   */
  async close(
    options: { reason?: string; runBeforeUnload?: boolean } = {}
  ): Promise<void> {
    rejectUnsupportedOptions("close", options, ["reason", "runBeforeUnload"]);
    // Pinned `close` treats a falsy `runBeforeUnload` as the ordinary close.
    if (options.runBeforeUnload)
      throw new Error(
        "close(): unsupported Playwright option(s): runBeforeUnload."
      );
    const reason =
      options.reason === undefined
        ? undefined
        : validateString(options.reason, "reason");
    this.lifetime.close(reason, () => {
      for (const feed of [
        this.navigationFeed,
        this.networkFeed,
        this.dialogFeed,
        this.fileChooserFeed,
        this.consoleFeed,
      ])
        feed.release();
      this.bindings.release(this.bindingOwner);
      this.pointer.dispose();
      // Pinned close discards the page's document and its highlights with it.
      this.dropHighlights();
      this.emit("close", this);
      // Its responses hold their bodies, and a script can keep a closed page.
      this.requestLog.length = 0;
    });
  }

  isClosed(): boolean {
    return this.lifetime.closed;
  }

  /** Pinned client/page.ts: `await using page = createPage()` closes it. */
  async [Symbol.asyncDispose](): Promise<void> {
    await this.close();
  }

  // ── Page compatibility façade ────────────────────────────────────

  /** Mirrors pinned Page.title by reading the controlled document title. */
  async title(): Promise<string> {
    return this.document.title;
  }

  /**
   * Pinned Page.pageErrors: up to the last 200 uncaught errors, wrapped the
   * same way as the `pageerror` event payload. Pinned server/page.ts marks
   * the buffer at the last cross-document navigation and, without `filter:
   * "all"`, returns only errors after that mark; this single-document
   * adapter never crosses documents within one page's lifetime (a `goto` to
   * another document replaces it), so no mark is ever set and both `filter`
   * values return the same errors, in order, since the page was created.
   */
  async pageErrors(options?: {
    filter?: "all" | "since-navigation";
  }): Promise<Error[]> {
    rejectUnsupportedOptions("pageErrors", options, ["filter"]);
    validateHistoryFilter(options?.filter);
    return this.pageErrorsBuffer.slice();
  }

  /** Pinned Page.clearPageErrors: empties the buffer `pageErrors()` reads. */
  async clearPageErrors(): Promise<void> {
    this.pageErrorsBuffer.length = 0;
  }

  /**
   * Pinned Page.consoleMessages: up to the last 200 `console.*` calls,
   * wrapped the same way as the `console` event payload. Starts the
   * `console` subscription so the buffer keeps filling once it has been
   * read, like `requests()`. Reads the same `since-navigation` equivalence
   * as `pageErrors`: this single-document adapter never crosses documents
   * within one page's lifetime, so both `filter` values return the same
   * messages, in order, since the subscription began.
   */
  async consoleMessages(options?: {
    filter?: "all" | "since-navigation";
  }): Promise<ConsoleMessage[]> {
    rejectUnsupportedOptions("consoleMessages", options, ["filter"]);
    validateHistoryFilter(options?.filter);
    this.consoleFeed.retain();
    return this.consoleMessagesBuffer.slice();
  }

  /** Pinned Page.clearConsoleMessages: empties the buffer `consoleMessages()` reads. */
  async clearConsoleMessages(): Promise<void> {
    this.consoleMessagesBuffer.length = 0;
  }

  /**
   * Pinned client/timeoutSettings.ts stores either default as given, without
   * a check: a value that is not a number fails each later call through the
   * protocol validator (`resolveTimeout`), and `undefined` unsets it.
   */
  setDefaultTimeout(timeout: number): void {
    this.defaultTimeout = timeout;
  }

  setDefaultNavigationTimeout(timeout: number): void {
    this.defaultNavigationTimeout = timeout;
  }

  async innerText(
    selector: string,
    options?: SelectorQueryOptions
  ): Promise<string> {
    return withAbortPrefix("page.innerText", () =>
      this.query(
        selector,
        `page.innerText(${JSON.stringify(selector)})`,
        options,
        false,
        (element) => {
          if (element.namespaceURI !== "http://www.w3.org/1999/xhtml")
            throw new Error("Node is not an HTMLElement");
          return (element as HTMLElement).innerText;
        }
      )
    );
  }

  async innerHTML(
    selector: string,
    options?: SelectorQueryOptions
  ): Promise<string> {
    return withAbortPrefix("page.innerHTML", () =>
      this.query(
        selector,
        `page.innerHTML(${JSON.stringify(selector)})`,
        options,
        false,
        (element) => element.innerHTML
      )
    );
  }

  async isEditable(
    selector: string,
    options?: SelectorQueryOptions
  ): Promise<boolean> {
    return withAbortPrefix("page.isEditable", () =>
      this.queryState(selector, "editable", options, false)
    );
  }

  async isVisible(
    selector: string,
    options?: SelectorVisibilityOptions
  ): Promise<boolean> {
    return this.selectorIsVisible("isVisible", selector, options);
  }

  async isHidden(
    selector: string,
    options?: SelectorVisibilityOptions
  ): Promise<boolean> {
    return !this.selectorIsVisible("isHidden", selector, options);
  }

  private selectorIsVisible(
    method: string,
    selector: string,
    options: SelectorVisibilityOptions | undefined
  ): boolean {
    assertQueryOptions(options, ["strict", "timeout"]);
    if (options?.strict !== undefined && typeof options.strict !== "boolean")
      throw new TypeError(`${method} strict must be a boolean`);

    const element = options?.strict
      ? this.resolveLocatorElement(selector, true)
      : this.resolveAll(selector)[0];
    if (!element) return false;
    return this.elementState(element, "visible").matches;
  }

  async click(selector: string, options?: PointerActionOptions): Promise<void> {
    assertPointerActionOptions("click", options);
    await this.clickSelector(
      selector,
      `page.click(${JSON.stringify(selector)})`,
      options?.timeout,
      undefined,
      { ...options, strict: options?.strict ?? false }
    );
  }

  async fill(
    selector: string,
    value: string,
    options?: PageForcibleActionOptions
  ): Promise<void> {
    assertPageActionOptions("fill", options, [
      "force",
      "noWaitAfter",
      "strict",
    ]);
    const force = validateForce("fill", options?.force);
    await withAbortPrefix("page.fill", () =>
      this.fillSelector(
        selector,
        value,
        `page.fill(${JSON.stringify(selector)})`,
        options?.timeout,
        undefined,
        options?.strict === true,
        options?.signal,
        "fill",
        force
      )
    );
  }

  async setInputFiles(
    selector: string,
    files: InputFiles,
    options?: PageSetInputFilesOptions
  ): Promise<void> {
    await withAbortPrefix("page.setInputFiles", () =>
      this.setInputFilesSelector(selector, files, options)
    );
  }

  async press(
    selector: string,
    key: string,
    options?: PageKeyboardInputOptions
  ): Promise<void> {
    const delay = assertPageActionOptions("press", options, [
      "delay",
      "noWaitAfter",
      "strict",
    ]);
    await withAbortPrefix("page.press", () =>
      this.pressSelector(
        selector,
        key,
        `page.press(${JSON.stringify(selector)})`,
        options?.timeout,
        undefined,
        options?.strict === true,
        options?.signal,
        delay
      )
    );
  }

  async type(
    selector: string,
    text: string,
    options?: PageKeyboardInputOptions
  ): Promise<void> {
    await withAbortPrefix("page.type", () =>
      this.typeSelector(
        selector,
        text,
        options,
        `page.type(${JSON.stringify(selector)})`,
        options?.strict === true
      )
    );
  }

  async typeSelector(
    selector: string | Element,
    text: string,
    options: PageKeyboardInputOptions | undefined,
    label: string,
    strict: boolean
  ): Promise<void> {
    const delay = assertPageActionOptions("type", options, [
      "delay",
      "noWaitAfter",
      "strict",
    ]);
    const deadline = this.createActionDeadline(options?.timeout);
    this.attachActionSignal(deadline, options?.signal);
    await this.query(
      selector,
      label,
      { signal: options?.signal, timeout: options?.timeout },
      strict,
      (element) => {
        const result = this.actionableInjected.focusNode(
          learnClosedRoots(element),
          true
        );
        if (result === "error:notconnected")
          throw new Error("Element is not connected");
      },
      deadline,
      true
    );
    await this.keyboard.type(text, { delay }, deadline);
  }

  async focus(
    selector: string,
    options?: PageStrictActionOptions
  ): Promise<void> {
    assertPageActionOptions("focus", options, ["strict"]);
    await withAbortPrefix("page.focus", () =>
      this.focusSelector(
        selector,
        `page.focus(${JSON.stringify(selector)})`,
        { signal: options?.signal, timeout: options?.timeout },
        options?.strict === true
      )
    );
  }

  async tap(selector: string, options?: TapActionOptions): Promise<void> {
    await this.tapSelector(selector, `page.tap(${JSON.stringify(selector)})`, {
      ...options,
      strict: options?.strict ?? false,
    });
  }

  async dragAndDrop(
    source: string,
    target: string,
    options?: DragAndDropOptions
  ): Promise<void> {
    await this.dragAndDropSelectors(
      source,
      target,
      {
        source: `page.dragAndDrop(${JSON.stringify(source)})`,
        target: `page.dragAndDrop(${JSON.stringify(target)})`,
      },
      { ...options, strict: options?.strict ?? false }
    );
  }

  /** Pinned crInput.ts: an Escape keydown cancels a drag instead. */
  cancelDrag(): Promise<boolean> {
    return this.pointer.cancelDrag();
  }

  /** Whether an HTML drag is in progress, during which Chromium delivers no keys. */
  get dragging(): boolean {
    return this.pointer.dragging;
  }

  async hover(selector: string, options?: HoverActionOptions): Promise<void> {
    await this.hoverSelector(
      selector,
      `page.hover(${JSON.stringify(selector)})`,
      options?.timeout,
      undefined,
      { ...options, strict: options?.strict ?? false }
    );
  }

  async selectOption(
    selector: string,
    values: SelectOptionValues,
    options?: PageForcibleActionOptions
  ): Promise<string[]> {
    assertPageActionOptions("selectOption", options, [
      "force",
      "noWaitAfter",
      "strict",
    ]);
    const force = validateForce("selectOption", options?.force);
    return withAbortPrefix("page.selectOption", () =>
      this.selectOptionSelector(
        selector,
        values,
        `page.selectOption(${JSON.stringify(selector)})`,
        options?.timeout,
        undefined,
        options?.strict === true,
        options?.signal,
        force
      )
    );
  }

  async check(selector: string, options?: CheckedActionOptions): Promise<void> {
    await this.setCheckedSelector(
      selector,
      true,
      `page.check(${JSON.stringify(selector)})`,
      { ...options, strict: options?.strict ?? false },
      undefined,
      "check"
    );
  }

  async uncheck(
    selector: string,
    options?: CheckedActionOptions
  ): Promise<void> {
    await this.setCheckedSelector(
      selector,
      false,
      `page.uncheck(${JSON.stringify(selector)})`,
      { ...options, strict: options?.strict ?? false },
      undefined,
      "uncheck"
    );
  }

  async setChecked(
    selector: string,
    checked: boolean,
    options?: CheckedActionOptions
  ): Promise<void> {
    await this.setCheckedSelector(
      selector,
      checked,
      `page.setChecked(${JSON.stringify(selector)})`,
      { ...options, strict: options?.strict ?? false }
    );
  }

  async dblclick(
    selector: string,
    options?: DoubleClickActionOptions
  ): Promise<void> {
    await this.dblclickSelector(
      selector,
      `page.dblclick(${JSON.stringify(selector)})`,
      { ...options, strict: options?.strict ?? false }
    );
  }

  async dispatchEvent(
    selector: string,
    type: string,
    eventInit: object = {},
    options?: PageDispatchEventOptions
  ): Promise<void> {
    assertPageDispatchEventOptions(options);
    await withAbortPrefix("page.dispatchEvent", () =>
      this.dispatchEventSelector(
        selector,
        type,
        eventInit,
        `page.dispatchEvent(${JSON.stringify(selector)})`,
        options?.timeout,
        undefined,
        options?.strict === true,
        options?.signal
      )
    );
  }

  async dispatchEventSelector(
    selector: string | Element,
    type: string,
    eventInit: object,
    label: string,
    timeout?: number,
    deadline = this.createActionDeadline(timeout),
    strict = true,
    signal?: AbortSignal
  ): Promise<void> {
    this.attachActionSignal(deadline, signal);
    // Pinned frames.ts parses the protocol argument before it resolves the
    // target, which replaces the handles inside the event init with the values
    // they reference.
    const init = this.evaluation.unwrapHandles(eventInit) as object;
    await this.query(
      selector,
      label,
      { signal, timeout },
      strict,
      (element) => this.actionableInjected.dispatchEvent(element, type, init),
      deadline
    );
  }

  /**
   * Pinned client/frame.ts and server/frames.ts default to load,
   * wait for navigation then lifecycle, and return null for same-document
   * navigation. The Navigation API supplies the browser-side navigation
   * here, so a navigation the document keeps in place (a fragment, or one its
   * own `navigate` listener intercepts) is seen committing as a same-document
   * navigation and resolves null. Without it, or in a document whose
   * Navigation API has no entries, Location starts the navigation and only a
   * fragment change counts. A navigation the page cancels
   * never commits, so like a blocked one it waits until the timeout or the
   * page's close.
   * Full-document navigation ends this execution; it never resolves with a
   * fabricated Response or destination-ready result in the old document.
   * Relative URLs use document.baseURI. Custom referer and AbortSignal are
   * unsupported and rejected before navigation starts. networkidle is
   * observed from the call on, over the document's fetch and XMLHttpRequest.
   */
  async goto(
    url: string,
    options: NonNullable<Parameters<Page["goto"]>[1]> = {}
  ): Promise<null> {
    for (const [key, value] of Object.entries(options)) {
      if (!["timeout", "waitUntil"].includes(key) && value !== undefined)
        throw new Error(`Unsupported Playwright option: goto.${key}`);
    }
    const waitUntil = verifyLoadState(
      "waitUntil",
      options.waitUntil === undefined ? "load" : options.waitUntil
    );
    if (typeof url !== "string") throw new Error("goto URL must be a string");
    const timeout = this.resolveTimeout(options.timeout, true);
    const delay = deadlineDelay(timeout);
    // Native relative URLs use this document's base, not a Node test config.
    const target = URL.canParse(url, this.document.baseURI)
      ? new URL(url, this.document.baseURI)
      : undefined;
    const timeoutError = () =>
      new AdapterTimeoutError(
        `Timeout ${timeout}ms exceeded. URL: ${target?.href ?? url}`
      );
    // Pinned gets an invalid URL's error from the browser inside
    // `progress.race`, which a timeout that expires at once wins.
    if (expiresAtOnce(timeout)) throw timeoutError();
    // An unparseable URL fails navigation the way the browser reports it,
    // rather than surfacing the URL constructor's own TypeError.
    if (!target) throw new Error("page.goto: Cannot navigate to invalid URL");
    if (
      !["http:", "https:", "about:", "file:", "data:"].includes(target.protocol)
    )
      throw new Error(`Unsupported navigation protocol: ${target.protocol}`);
    // The DOM typings declare `navigation` unconditionally. A document with
    // no current entry (the initial about:blank) has its Navigation API
    // events disabled, so its navigate() promises never settle.
    const navigation = (this.window.navigation as Navigation | undefined)
      ?.currentEntry
      ? this.window.navigation
      : undefined;
    const current = new URL(this.window.location.href);
    const fragmentOnly =
      target.href.includes("#") &&
      target.href.split("#", 1)[0] === current.href.split("#", 1)[0];

    return new Promise<null>((resolve, reject) => {
      let timer: number | undefined;
      let committed = false;
      const loadState = this.watchLoadState(waitUntil, () => check());
      const settle = (error?: Error) => {
        this.timers.clearTimeout(timer);
        loadState.release();
        this.window.removeEventListener("load", check);
        this.document.removeEventListener("readystatechange", check);
        signal.removeEventListener("abort", onClose);
        if (error) reject(error);
        else resolve(null);
      };
      const { signal } = this.lifetime;
      const onClose = () => settle(this.lifetime.interruption());
      const check = () => {
        if (!navigation)
          committed = fragmentOnly && this.window.location.href === target.href;
        if (committed && loadState.reached()) settle();
      };
      this.window.addEventListener("load", check);
      this.document.addEventListener("readystatechange", check);
      signal.addEventListener("abort", onClose);
      // If navigation is blocked or does not replace the document (e.g. 204),
      // time out rather than claiming destination readiness. Zero disables it.
      if (delay)
        timer = this.timers.setTimeout(() => settle(timeoutError()), delay);
      try {
        if (navigation) {
          // Only a navigation that stays in this document commits here; a
          // cross-document one never settles these, and a canceled one
          // rejects them. The router's handler outcome is not goto's.
          const navigated = navigation.navigate(target.href);
          void navigated.finished?.catch(() => {});
          navigated.committed?.then(
            () => {
              committed = true;
              check();
            },
            () => {}
          );
        } else {
          this.window.location.assign(target.href);
          check();
        }
      } catch (error) {
        settle(asError(error));
      }
    });
  }

  /**
   * Pinned client/frame.ts waits for a frame lifecycle event. This runtime has
   * one document, so the document's ready state is both the lifecycle source
   * and the boundary: replacing the document stops this code rather than
   * fabricating a cross-document result.
   */
  async waitForLoadState(
    state = "load",
    options: Omit<CurrentDocumentWaitOptions, "waitUntil"> = {}
  ): Promise<void> {
    const waitUntil = verifyLoadState("state", state);
    rejectUnsupportedOptions("waitForLoadState", options, [
      "signal",
      "timeout",
    ]);
    await this.waitForCurrentDocument(
      "page.waitForLoadState",
      waitUntil,
      undefined,
      options
    );
  }

  /**
   * Pinned client/frame.ts waits for the next `navigated` event whose URL
   * matches, then for the lifecycle state, and resolves same-document
   * navigations with null. Here the navigation is a change of the current URL
   * seen by the observation `waitForURL` uses, so only same-document
   * navigations resolve it; replacing the document ends this execution
   * instead of reporting a navigation Response.
   */
  async waitForNavigation(
    options: CurrentDocumentWaitOptions & { url?: URLMatch } = {}
  ): Promise<null> {
    rejectUnsupportedOptions("waitForNavigation", options, [
      "signal",
      "timeout",
      "url",
      "waitUntil",
    ]);
    const waitUntil = verifyLoadState("waitUntil", options.waitUntil ?? "load");
    const { url } = options;
    let observedURL = this.window.location.href;
    await this.waitForCurrentDocument(
      "page.waitForNavigation",
      waitUntil,
      () => {
        const href = this.window.location.href;
        if (href === observedURL) return false;
        observedURL = href;
        return url === undefined || urlMatches(href, url);
      },
      options
    );
    return null;
  }

  /**
   * Pinned client/frame.ts first checks the current URL, then waits for a
   * matching navigation and its lifecycle state. Polling supplies the missing
   * browser navigation event for hash and History API changes without changing
   * host globals.
   */
  async waitForURL(
    url: URLMatch,
    options: CurrentDocumentWaitOptions = {}
  ): Promise<void> {
    rejectUnsupportedOptions("waitForURL", options, [
      "signal",
      "timeout",
      "waitUntil",
    ]);
    const waitUntil = verifyLoadState("waitUntil", options.waitUntil ?? "load");
    await this.waitForCurrentDocument(
      "page.waitForURL",
      waitUntil,
      () => urlMatches(this.window.location.href, url),
      options
    );
  }

  /**
   * Pinned server/page.ts reads the browser's history, returns null when the
   * adjacent entry is missing, and otherwise waits for the next navigation
   * and its lifecycle state. The Navigation API is this document's view of
   * its history; see `traverseHistory`.
   */
  async goBack(options: CurrentDocumentWaitOptions = {}): Promise<null> {
    return this.traverseHistory("goBack", options);
  }

  /** Pinned server/page.ts shares `goBack`'s implementation, one entry forward. */
  async goForward(options: CurrentDocumentWaitOptions = {}): Promise<null> {
    return this.traverseHistory("goForward", options);
  }

  /**
   * Pinned server/page.ts waits for a navigation that commits a new document,
   * so same-document navigations never resolve it. A reload always replaces
   * the document, which ends this execution: like a cross-document `goto`, it
   * starts the navigation and never resolves in the old document, which is
   * destroyed, so no Response is fabricated. It times out only if the
   * document is not replaced.
   */
  async reload(options: CurrentDocumentWaitOptions = {}): Promise<null> {
    const waitUntil = this.validateNavigationOptions("reload", options);
    this.window.location.reload();
    await this.waitForCurrentDocument(
      "page.reload",
      waitUntil,
      () => false,
      options
    );
    return null;
  }

  // ── Accessibility ───────────────────────────────────────────────

  async ariaSnapshot(options: AriaSnapshotOptions = {}) {
    return this.documentSnapshot("ariaSnapshot", options);
  }

  async ariaSnapshotJSON(options: AriaSnapshotOptions = {}) {
    return this.documentSnapshot("ariaSnapshotJSON", options);
  }

  private documentSnapshot(
    method: SnapshotMethod,
    options: AriaSnapshotOptions
  ) {
    const apiName = "page." + method;
    return withAbortPrefix(apiName, async () => {
      options = validatedAriaSnapshotOptions(options);
      if (options.signal?.aborted) throw actionAborted(options.signal, false);
      const timeout = this.resolveTimeout(options.timeout);
      if (expiresAtOnce(timeout))
        throw new AdapterTimeoutError(`Timeout ${timeout}ms exceeded.`);
      // A direct call can precede parser-blocking resources that a protocol round trip would wait for.
      await this.waitForDocumentParser(timeout, options.signal);
      return this.injectedAriaSnapshot(
        this.document.body ?? this.document.documentElement,
        options,
        method
      );
    });
  }

  private injectedAriaSnapshot(
    element: Element,
    options: AriaSnapshotOptions,
    method: SnapshotMethod
  ) {
    const parameters = {
      mode: options.mode ?? "default",
      depth: options.depth,
      boxes: options.boxes,
    };
    return method === "ariaSnapshotJSON"
      ? this.injected.ariaSnapshotJSON(element, parameters).json
      : this.injected.ariaSnapshot(element, parameters);
  }

  private async waitForDocumentParser(
    timeout: number,
    callerSignal: AbortSignal | undefined
  ) {
    if (this.document.readyState !== "loading") return;

    const delay = deadlineDelay(timeout);
    const signal = this.lifetime.bind(callerSignal);
    await new Promise<void>((resolve, reject) => {
      let timeoutId: number | undefined;
      const settle = (error?: Error) => {
        this.window.removeEventListener("DOMContentLoaded", ready);
        signal.removeEventListener("abort", aborted);
        if (timeoutId !== undefined) this.timers.clearTimeout(timeoutId);
        if (error) reject(error);
        else resolve();
      };
      const ready = () => settle();
      const aborted = () => settle(actionAborted(signal, true));

      this.window.addEventListener("DOMContentLoaded", ready, { once: true });
      signal.addEventListener("abort", aborted, { once: true });
      if (delay)
        timeoutId = this.timers.setTimeout(
          () =>
            settle(new AdapterTimeoutError(`Timeout ${timeout}ms exceeded.`)),
          delay
        );
      if (this.document.readyState !== "loading") settle();
    });
  }

  // ── Evaluate / callback operations ──────────────────────────────

  /** Evaluates through the pinned Playwright UtilityScript. */
  async evaluate<R>(
    pageFunction: EvaluationFunction<R>,
    arg?: unknown,
    options?: EvaluationOptions
  ): Promise<R> {
    assertMaxArguments(arguments.length, 3);
    assertEvaluationOptions(options);
    return this._evaluateExpression(
      pageFunction,
      typeof pageFunction === "function",
      arg,
      options
    );
  }

  /** Keeps the result in the document, referenced by a handle. */
  async evaluateHandle(
    pageFunction: EvaluationFunction,
    arg?: unknown,
    options?: EvaluationOptions
  ): Promise<AdapterJSHandle> {
    assertMaxArguments(arguments.length, 3);
    assertEvaluationOptions(options);
    return this.evaluation.byHandle(
      pageFunction,
      typeof pageFunction === "function",
      arg,
      undefined,
      options
    );
  }

  /** Pinned client/page.ts `exposeFunction`: defines `name` on `window`,
   * forwarding the pinned by-value round trip both ways. */
  async exposeFunction(
    name: string,
    callback: (...args: unknown[]) => unknown
  ): Promise<Disposable> {
    return this.installBinding(
      "page.exposeFunction",
      name,
      (_source, ...args) => callback(...args)
    );
  }

  /** Pinned client/page.ts `exposeBinding` / server/page.ts `exposeBinding`:
   * defines `name` on `window` with the pinned duplicate-name error; the
   * callback receives `{ page, frame: page }` as `source` (no `context`: this
   * package has no `BrowserContext`). */
  async exposeBinding(name: string, callback: Binding): Promise<Disposable> {
    return this.installBinding("page.exposeBinding", name, callback);
  }

  /**
   * Pinned client methods prefix a thrown error with their own API name. The
   * returned `Disposable`'s `dispose()` (and `Symbol.asyncDispose`) removes
   * the binding, per pinned server/page.ts `PageBinding.dispose`.
   */
  private async installBinding(
    apiName: string,
    name: string,
    callback: Binding
  ): Promise<Disposable> {
    let remove: () => void;
    try {
      remove = this.bindings.expose(this.bindingOwner, name, callback);
    } catch (error) {
      const result = asError(error);
      result.message = `${apiName}: ${result.message}`;
      throw result;
    }
    const dispose = async () => remove();
    return { dispose, [Symbol.asyncDispose]: dispose };
  }

  /** Evaluates through the pinned Playwright UtilityScript. */
  async $eval<T>(
    selector: string,
    callback: EvaluationFunction<T>,
    arg?: unknown
  ): Promise<T> {
    assertMaxArguments(arguments.length, 3);
    const element = await withValidationPrefix("page.$eval", () =>
      this.resolveLocatorElement(selector, false)
    );
    // Pinned server/frames.ts `_evalOnSelector`.
    if (!element)
      throw new Error(
        `page.$eval: Failed to find element matching selector "${selector}"`
      );
    return this.evaluation.byValue(
      callback,
      typeof callback === "function",
      arg,
      element
    );
  }

  /** Evaluates through the pinned Playwright UtilityScript. */
  async $$eval<T>(
    selector: string,
    callback: EvaluationFunction<T>,
    arg?: unknown
  ): Promise<T> {
    assertMaxArguments(arguments.length, 3);
    const elements = await withValidationPrefix("page.$$eval", () =>
      this.resolveAll(selector)
    );
    return this.evaluation.byValue(
      callback,
      typeof callback === "function",
      arg,
      elements
    );
  }

  url(): string {
    return this.window.location.href;
  }

  /**
   * Pinned server/screenshotter.ts `screenshotPage`: the current viewport,
   * rendered from the document; see `capture`. Pinned client/page.ts returns
   * a Node `Buffer`; this returns the bytes as a `Uint8Array`.
   */
  async screenshot(options: PageScreenshotOptions = {}): Promise<Uint8Array> {
    return withAbortPrefix("page.screenshot", async () => {
      rejectUnsupportedOptions(
        "screenshot",
        options as Record<string, unknown>,
        PAGE_SCREENSHOT_OPTIONS
      );
      const encoding = pageScreenshotEncoding(
        "page.screenshot",
        options,
        maskTarget
      );
      const browserWindow = this.window;
      const signal = this.lifetime.bind(options.signal);
      if (signal.aborted) throw actionAborted(signal, false);
      return capture({
        apiName: "page.screenshot",
        window: browserWindow,
        encoding,
        preparation: encoding,
        timeout: this.resolveTimeout(options.timeout),
        signal,
        title: "taking page screenshot",
        describe: (element) => this.previewNode(element),
        // Pinned `_originalViewportSize` reads the window's inner size when
        // no viewport is emulated.
        region: () => pageRegion(browserWindow, encoding),
      });
    });
  }

  /**
   * Pinned client/locator.ts `screenshot` resolves one attached element
   * strictly, then captures it as pinned client/elementHandle.ts does with
   * the time left; an element given directly is captured as it is, and a
   * detached one is never resolved again. Pinned `screenshotElement` waits
   * for it to be visible and stable, scrolls it into view if needed, and
   * captures the page rectangle around it.
   */
  async elementScreenshot(
    target: string | Element,
    apiName: string,
    label: string,
    options: ElementScreenshotOptions = {}
  ): Promise<Uint8Array> {
    rejectUnsupportedOptions(
      "screenshot",
      options as Record<string, unknown>,
      ELEMENT_SCREENSHOT_OPTIONS
    );
    const encoding = pageScreenshotEncoding(apiName, options, maskTarget);
    const signal = this.lifetime.bind(options.signal);
    if (signal?.aborted) throw actionAborted(signal, false);
    const timeout = this.resolveTimeout(options.timeout);
    const expiresAt = deadlineExpiry(timeout);
    let element: Element;
    if (typeof target === "string") {
      try {
        element = await this.query(
          target,
          label,
          { signal: options.signal, timeout: options.timeout },
          true,
          (element) => element,
          { timeout, expiresAt, signal },
          true
        );
      } catch (error) {
        // guardLifetimeCalls names a timeout from its reason, once.
        if (
          error instanceof Error &&
          error.name !== "AbortError" &&
          !isAdapterTimeoutError(error)
        )
          error.message = `${apiName}: ${error.message}`;
        throw error;
      }
    } else if (expiresAtOnce(timeout))
      throw new AdapterTimeoutError(`Timeout ${timeout}ms exceeded.`);
    else element = target;
    // Pinned client/locator.ts `_withElement` hands the rest of the deadline
    // on; an expired one leaves no time, which the capture reports.
    const remaining =
      expiresAt === Infinity ? 0 : Math.max(1, expiresAt - Date.now());
    const browserWindow = this.window;
    return capture({
      apiName,
      window: browserWindow,
      encoding,
      preparation: encoding,
      timeout: remaining,
      signal,
      title: "taking element screenshot",
      describe: (element) => this.previewNode(element),
      region: async (log, stopped) => {
        await this.waitAndScrollIntoViewIfNeeded(element, log, stopped);
        const box = this.boundingBoxForElement(element);
        if (!box)
          throw new Error("Node is either not visible or not an HTMLElement");
        if (box.width === 0) throw new Error("Node has 0 width.");
        if (box.height === 0) throw new Error("Node has 0 height.");
        return enclosingIntRect({
          ...box,
          x: box.x + browserWindow.scrollX,
          y: box.y + browserWindow.scrollY,
        });
      },
    });
  }

  /**
   * Pinned dom.ts `_waitAndScrollIntoViewIfNeeded` with `waitForVisible`, as
   * element screenshots run it: retried on `_retryAction`'s schedule and
   * call log until `stopped` aborts, and never on another element.
   */
  private async waitAndScrollIntoViewIfNeeded(
    element: Element,
    log: string[],
    stopped: AbortSignal
  ): Promise<void> {
    const deadline: ActionDeadline = {
      timeout: 0,
      expiresAt: Infinity,
      signal: stopped,
    };
    const waitTime = [0, 20, 100, 100, 500];
    const detached = () => new Error("Element is not attached to the DOM");
    for (let retry = 0; ; retry++) {
      if (retry) {
        log.push("retrying scroll into view action");
        const delay = waitTime[Math.min(retry - 1, waitTime.length - 1)];
        if (delay) {
          log.push(`  waiting ${delay}ms`);
          await this.waitWithinActionDeadline(delay, deadline);
        }
      } else log.push("attempting scroll into view action");
      // Pinned `performActionPreChecks` runs the locator handlers first.
      if (this.locatorHandlers.size)
        await this.locatorHandlers.checkpoint(
          deadline,
          (line) => log.push(`  ${line}`),
          () => new AdapterTimeoutError("Timeout exceeded.")
        );
      log.push("  waiting for element to be stable");
      if (!element.isConnected) throw detached();
      const result = await this.waitForActionDeadline(
        this.actionableInjected.checkElementStates(
          element,
          ["visible", "stable"],
          frameVisible
        ),
        deadline,
        detached
      );
      if (result === "error:notconnected") throw detached();
      if (result) {
        log.push(`  element is not ${result.missingState}`);
        continue;
      }
      // Pinned crPage `scrollRectIntoViewIfNeeded` reports an element without
      // a layout box as not visible, and the action retries.
      if (!this.hasLayoutBox(element)) {
        log.push("  element is not visible");
        continue;
      }
      this.scrollIntoViewIfNeeded(element);
      return;
    }
  }

  /**
   * Pinned Page.viewportSize returns the viewport the browser context was
   * configured with, or `null` without one. A document has no configured
   * viewport, so this reads the window's current inner size, the value
   * `window.innerWidth` and `innerHeight` also report under a configured
   * Playwright viewport.
   */
  viewportSize(): { width: number; height: number } {
    return { width: this.window.innerWidth, height: this.window.innerHeight };
  }

  /**
   * Pinned client/frame.ts sends `waitTimeout`, which the client checks as a
   * float, and pinned server/frames.ts hands it to Node's timer as it is.
   */
  async waitForTimeout(timeout: number): Promise<void> {
    const delay = nodeTimerDelay(validateCallFloat(timeout, "waitTimeout"));
    const { signal } = this.lifetime;
    if (!(await waitForExpectationRetry(this.window, delay, signal)))
      throw this.lifetime.interruption();
  }

  /** Evaluates through the pinned Playwright UtilityScript. */
  async _evaluateExpression<R>(
    expression: EvaluationFunction<R>,
    isFunction: boolean,
    arg?: unknown,
    options?: EvaluationOptions
  ): Promise<R> {
    return this.evaluation.byValue(
      expression,
      isFunction,
      arg,
      undefined,
      options
    );
  }

  /**
   * Polls a predicate in the controlled document until it returns a
   * truthy value. Public API: derives isFunction from typeof pageFunction.
   *
   * Returns a minimal handle with `jsonValue()` and `dispose()`,
   * mirroring pinned client JSHandle interface.
   */
  async waitForFunction(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    pageFunction: string | ((...a: any[]) => any),
    arg?: unknown,
    options?: WaitForFunctionOptions
  ): Promise<AdapterJSHandle> {
    return this._waitForFunctionExpression(
      typeof pageFunction === "function" ? pageFunction : String(pageFunction),
      typeof pageFunction === "function",
      arg,
      options
    );
  }

  /**
   * Internal: accepts explicit isFunction for bridge transport.
   */
  async _waitForFunctionExpression(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    pageFunction: string | ((...a: any[]) => any),
    isFunction: boolean,
    arg?: unknown,
    options?: WaitForFunctionOptions
  ): Promise<AdapterJSHandle> {
    const value = await this.pollPredicate(
      "page.waitForFunction",
      pageFunction,
      isFunction,
      arg,
      options
    );
    return this.evaluation.handleFor(value);
  }

  /**
   * The `Locator` form of the member. Mirrors pinned
   * server/frames.ts `waitForFunctionExpressionOnElement`: the
   * selector is re-resolved strictly on every poll and its element is passed
   * to the predicate ahead of `arg`, so a re-rendered element is tolerated.
   * The pinned client discards the predicate's value (`client/locator.ts`
   * `waitForFunction` awaits the channel call and returns nothing), and it
   * sends neither `polling` nor a handle back.
   */
  async waitForFunctionOnSelector(
    selector: string,
    label: string,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    pageFunction: string | ((...a: any[]) => any),
    arg: unknown,
    options: { signal?: AbortSignal; timeout?: number } | undefined
  ): Promise<void> {
    await this.pollPredicate(
      "locator.waitForFunction",
      pageFunction,
      typeof pageFunction === "function",
      arg,
      options,
      { selector, label }
    );
  }

  /**
   * Shared polling engine of both forms. Resolves with the first truthy
   * predicate value.
   *
   * As in pinned server/frames.ts `waitForFunctionExpression`, cache the
   * function but re-evaluate a string on each poll so it sees page changes.
   * Race the timeout independently because a predicate may never settle.
   *
   * `target` names the locator of the element form: it is re-resolved
   * strictly on every poll, so a locator that matches nothing yet keeps
   * polling while a strict mode violation ends the wait.
   */
  private async pollPredicate(
    apiName: string,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    pageFunction: string | ((...a: any[]) => any),
    isFunction: boolean,
    arg: unknown,
    options: WaitForFunctionOptions | undefined,
    target?: { selector: string; label: string }
  ): Promise<unknown> {
    validateSignal("waitForFunction", options?.signal);
    const signal = this.lifetime.bind(options?.signal);
    const predicate = this.evaluation.predicate(pageFunction, isFunction, arg);
    const polling = options?.polling ?? "raf";

    if (typeof polling === "string" && polling !== "raf")
      throw new Error("Unknown polling option: " + polling);

    return withAbortPrefix(apiName, async () => {
      // Pinned checks an aborted signal before the server checks the
      // timeout, and the server checks the interval once its task runs.
      if (signal.aborted) throw actionAborted(signal, false);
      const timeout = this.resolveTimeout(options?.timeout);
      if (typeof polling === "number" && polling <= 0)
        throw new Error("Cannot poll with non-positive interval: " + polling);
      const timeoutError = () =>
        new AdapterTimeoutError(
          `Timeout ${timeout}ms exceeded.` +
            (target ? queryCallLog(target.selector) : "")
        );
      if (expiresAtOnce(timeout)) throw timeoutError();

      return new Promise<unknown>((resolve, reject) => {
        let aborted = false;
        let timeoutId: number | undefined;
        let pollTimerId: number | undefined;
        let rafId: number | undefined;

        // Independent timeout timer — rejects even if predicate never settles.
        const delay = deadlineDelay(timeout);
        if (delay) {
          timeoutId = this.timers.setTimeout(() => {
            cleanup();
            reject(timeoutError());
          }, delay);
        }

        const cleanup = () => {
          aborted = true;
          signal.removeEventListener("abort", onAbort);
          if (timeoutId !== undefined) this.timers.clearTimeout(timeoutId);
          if (pollTimerId !== undefined) this.timers.clearTimeout(pollTimerId);
          if (rafId !== undefined) this.timers.cancelAnimationFrame(rafId);
        };

        // `signal` never reaches the pinned protocol; it cancels the wait the
        // same way the action paths cancel theirs, as closing the page does.
        const onAbort = () => {
          cleanup();
          reject(actionAborted(signal, true));
        };
        signal.addEventListener("abort", onAbort, { once: true });

        const check = () => {
          if (aborted) return;
          let element: Element | undefined;
          if (target) {
            try {
              element = this.queryElement(target.selector, target.label, true);
            } catch (e) {
              // A locator that matches nothing yet keeps polling; a strict
              // mode violation is the caller's error and ends the wait.
              if (!isRetryableQueryError(e)) {
                cleanup();
                reject(e);
                return;
              }
              scheduleNext();
              return;
            }
          }
          try {
            const result = predicate(element);
            if (
              result &&
              typeof (result as Promise<unknown>)?.then === "function"
            ) {
              (result as Promise<unknown>).then(
                (v) => {
                  if (aborted) return;
                  if (v) {
                    cleanup();
                    resolve(v);
                  } else {
                    scheduleNext();
                  }
                },
                (e) => {
                  if (aborted) return;
                  cleanup();
                  reject(e);
                }
              );
              return;
            }
            if (result) {
              cleanup();
              resolve(result);
              return;
            }
          } catch (e) {
            cleanup();
            reject(e);
            return;
          }
          scheduleNext();
        };

        const scheduleNext = () => {
          if (aborted) return;
          if (polling === "raf")
            rafId = this.timers.requestAnimationFrame(check);
          else pollTimerId = this.timers.setTimeout(check, polling as number);
        };

        check();
      });
    });
  }

  // ── Locator handlers ────────────────────────────────────────────

  /**
   * Pinned client/page.ts addLocatorHandler: the locator must belong
   * to this page, `times: 0` registers nothing, and `noWaitAfter` is the
   * `boolean?` of the registerLocatorHandler protocol. The handler is called
   * in this document with the locator it was registered with; see
   * `LocatorHandlers` for when.
   */
  async addLocatorHandler(
    locator: Locator,
    handler: LocatorHandler,
    options: { noWaitAfter?: boolean; times?: number } = {}
  ): Promise<void> {
    const brand = locatorBrand(locator);
    if (brand?.ownerPage !== this)
      throw new Error("Locator must belong to the main frame of this page");
    if (options.times === 0) return;
    this.locatorHandlers.add(
      locator,
      brand.getSelector(),
      handler,
      options.times,
      validateBoolean(options.noWaitAfter, "noWaitAfter")
    );
  }

  /**
   * Pinned client/page.ts removeLocatorHandler removes every handler
   * registered for a locator equal to this one: same frame, same selector.
   */
  async removeLocatorHandler(locator: Locator): Promise<void> {
    const brand = locatorBrand(locator);
    if (brand?.ownerPage === this)
      this.locatorHandlers.remove(brand.getSelector());
  }

  // ── Locator creation ────────────────────────────────────────────

  getByRef(ref: string) {
    return this.locator(`aria-ref=${ref}`);
  }

  getByRole(role: string, options: ByRoleOptions = {}) {
    const roleSelector = getByRoleSelector(role, options);
    const optString =
      options.name !== undefined
        ? `, { name: ${JSON.stringify(options.name)} }`
        : "";
    return new LocatorImpl(
      this,
      roleSelector,
      `page.getByRole(${JSON.stringify(role)}${optString})`
    );
  }

  getByText(text: string | RegExp, options: { exact?: boolean } = {}) {
    return this.locator(getByTextSelector(text, options.exact));
  }
  getByLabel(text: string | RegExp, options: { exact?: boolean } = {}) {
    return this.locator(getByLabelSelector(text, options.exact));
  }
  getByTestId(testId: string | RegExp) {
    return this.locator(getByTestIdSelector(this.testIdAttribute, testId));
  }
  getByPlaceholder(text: string | RegExp, options: { exact?: boolean } = {}) {
    return this.locator(getByPlaceholderSelector(text, options.exact));
  }
  getByAltText(text: string | RegExp, options: { exact?: boolean } = {}) {
    return this.locator(getByAltTextSelector(text, options.exact));
  }
  getByTitle(text: string | RegExp, options: { exact?: boolean } = {}) {
    return this.locator(getByTitleSelector(text, options.exact));
  }

  locator(selector: string, options?: LocatorOptions) {
    return new LocatorImpl(
      this,
      selector,
      `page.locator(${JSON.stringify(selector)})`,
      options
    );
  }

  // ── Private helpers ─────────────────────────────────────────────

  /**
   * Pinned client/timeoutSettings.ts `_timeout` and `_navigationTimeout`: a
   * number option wins, and anything else falls back to the page's defaults,
   * then its context's. A default set to a non-number comes back as given.
   */
  private clientTimeout(explicit: unknown, navigation = false): unknown {
    if (typeof explicit === "number") return explicit;
    if (navigation && this.defaultNavigationTimeout !== undefined)
      return this.defaultNavigationTimeout;
    if (this.defaultTimeout !== undefined) return this.defaultTimeout;
    const context = this.contextTimeouts;
    if (navigation && context.navigationTimeout !== undefined)
      return context.navigationTimeout;
    if (context.timeout !== undefined) return context.timeout;
    return DEFAULT_PLAYWRIGHT_TIMEOUT;
  }

  /**
   * Pinned `toHaveURLWithPredicate` waits through the client's `waitForURL`,
   * which resolves a non-number timeout to the navigation default. A default
   * that is itself not a number reaches Node's timer, as `deadlineDelay`
   * reads it.
   */
  private urlPredicateTimeout(timeout: unknown): number {
    const resolved = this.clientTimeout(timeout, true);
    return typeof resolved === "number" ? resolved : deadlineDelay(resolved);
  }

  /**
   * The timeout of a call the pinned client sends to the server, which
   * checks it as the call metadata's `timeout: tFloat`.
   */
  private resolveTimeout(explicit: unknown, navigation = false): number {
    return validateCallFloat(
      this.clientTimeout(explicit, navigation),
      "timeout"
    );
  }

  /**
   * Validates a navigation member's options the way the pinned client does
   * before anything is sent, and rejects an already-aborted signal before the
   * navigation starts. Returns the verified `waitUntil`.
   */
  private validateNavigationOptions(
    method: "goBack" | "goForward" | "reload",
    options: CurrentDocumentWaitOptions
  ): string {
    rejectUnsupportedOptions(method, options, [
      "signal",
      "timeout",
      "waitUntil",
    ]);
    const waitUntil = verifyLoadState("waitUntil", options.waitUntil ?? "load");
    if (options.signal?.aborted)
      throw prefixApiError(
        actionAborted(options.signal, false),
        `page.${method}`
      );
    // The pinned client sends these navigations to the server, which checks
    // their timeout; the wait that follows reads the same value.
    const timeout = this.resolveTimeout(options.timeout, true);
    if (expiresAtOnce(timeout))
      throw new AdapterTimeoutError(`Timeout ${timeout}ms exceeded.`);
    return waitUntil;
  }

  /**
   * Traverses one entry of `navigation.entries()`: the entries of this
   * window's history the document can see, which are those contiguous with
   * and same-origin as the current one (none beyond the current entry in an
   * opaque-origin document). With no such entry the call resolves to null,
   * the pinned result for a missing entry. Like the pinned wait, any
   * navigation after the traversal starts ends the wait, observed as a change
   * of `navigation.currentEntry` through the observation `waitForURL` uses, so
   * an entry with the same URL still counts. A cross-document entry replaces
   * the document, which ends this execution before anything is reported.
   * The Navigation API is the only in-document source of "no adjacent entry",
   * so there is no `history.go()` fallback without it.
   */
  private async traverseHistory(
    method: "goBack" | "goForward",
    options: CurrentDocumentWaitOptions
  ): Promise<null> {
    const waitUntil = this.validateNavigationOptions(method, options);
    // The DOM typings declare `navigation` unconditionally.
    const navigation = this.window.navigation as Navigation | undefined;
    if (!navigation)
      throw new Error(
        `page.${method}: requires the Navigation API, which this browser does not provide`
      );
    const [canTraverse, traverse] =
      method === "goBack"
        ? [navigation.canGoBack, () => navigation.back()]
        : [navigation.canGoForward, () => navigation.forward()];
    if (!canTraverse) return null;
    const start = navigation.currentEntry;
    const { committed, finished } = traverse();
    // An interrupted or replaced traversal rejects these; the wait below
    // reports the outcome instead.
    void Promise.allSettled([committed, finished]);
    await this.waitForCurrentDocument(
      `page.${method}`,
      waitUntil,
      () => navigation.currentEntry !== start,
      options
    );
    return null;
  }

  /**
   * One current-document navigation/lifecycle wait shared by Page navigation
   * APIs. `navigated` is latched once true; the wait then needs only the
   * lifecycle state.
   */
  private async waitForCurrentDocument(
    apiName: string,
    waitUntil: string,
    navigated: (() => boolean) | undefined,
    options: Omit<CurrentDocumentWaitOptions, "waitUntil">
  ): Promise<void> {
    // Pinned `Waiter` arms this deadline in the client, so the timeout never
    // meets the protocol validator.
    const timeout = this.clientTimeout(options.timeout, true);
    const signal = this.lifetime.bind(options.signal);

    await withAbortPrefix(apiName, async () => {
      let hasNavigated = navigated === undefined;
      const loadState = this.watchLoadState(waitUntil);
      const observation = await this.observeCurrentDocument(
        () => {
          if (!hasNavigated) hasNavigated = navigated!();
          return hasNavigated && loadState.reached();
        },
        deadlineDelay(timeout),
        signal
      ).finally(loadState.release);
      if ("completed" in observation) return;
      if ("aborted" in observation) throw observation.aborted;
      if ("error" in observation) throw observation.error;
      throw new AdapterTimeoutError(`Timeout ${timeout}ms exceeded.`);
    });
  }

  /**
   * Shared current-document event/poll/timeout observer for navigation APIs
   * and Page assertions. `delay` is a `deadlineDelay`: 0 waits without one.
   */
  private observeCurrentDocument(
    check: () => boolean,
    delay: number,
    signal?: AbortSignal
  ): Promise<CurrentDocumentObservation> {
    return new Promise((resolve) => {
      let settled = false;
      let timeoutId: number | undefined;
      let unobserve = () => {};

      const cleanup = () => {
        unobserve();
        signal?.removeEventListener("abort", onAbort);
        if (timeoutId !== undefined) this.timers.clearTimeout(timeoutId);
      };
      const settle = (result: CurrentDocumentObservation) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(result);
      };
      const runCheck = () => {
        try {
          if (check()) settle({ completed: true });
        } catch (error) {
          settle({ error });
        }
      };
      const onAbort = () => {
        runCheck();
        if (!settled) settle({ aborted: actionAborted(signal!, true) });
      };
      const checkDocument = () => {
        if (!settled) runCheck();
      };
      const onTimeout = () => {
        runCheck();
        if (!settled) settle({ timedOut: true });
      };

      if (signal?.aborted) {
        settle({ aborted: actionAborted(signal, false) });
        return;
      }

      signal?.addEventListener("abort", onAbort, { once: true });
      unobserve = this.observeDocument(checkDocument);
      if (delay) timeoutId = this.timers.setTimeout(onTimeout, delay);
      checkDocument();
    });
  }

  /**
   * One set of `hashchange`/`popstate`/`load`/`readystatechange` listeners
   * plus one 20 ms poll, shared by every current-document consumer
   * (`waitForURL`, `waitForLoadState`, `waitForNavigation`,
   * `expect(page).toHaveURL`, `expect(page).toHaveTitle`, `framenavigated`)
   * and running only while at least one observes.
   */
  private observeDocument(observer: () => void): () => void {
    this.documentObservers.add(observer);
    if (this.documentObservers.size === 1) {
      const notify = () => {
        for (const observer of [...this.documentObservers]) observer();
      };
      const pollId = this.timers.setInterval(
        notify,
        CURRENT_DOCUMENT_WAIT_POLL_DELAY
      );
      this.window.addEventListener("hashchange", notify);
      this.window.addEventListener("popstate", notify);
      this.window.addEventListener("load", notify);
      this.document.addEventListener("readystatechange", notify);
      this.unobserveDocument = () => {
        this.timers.clearInterval(pollId);
        this.window.removeEventListener("hashchange", notify);
        this.window.removeEventListener("popstate", notify);
        this.window.removeEventListener("load", notify);
        this.document.removeEventListener("readystatechange", notify);
      };
    }
    return () => {
      if (
        !this.documentObservers.delete(observer) ||
        this.documentObservers.size
      )
        return;
      this.unobserveDocument!();
      this.unobserveDocument = undefined;
    };
  }

  /**
   * Whether the document reached `waitUntil`. `networkidle` subscribes to the
   * network observation until `release`, and calls `onIdle` once reached;
   * the other states are read from the document's ready state.
   */
  private watchLoadState(
    waitUntil: string,
    onIdle = () => {}
  ): { reached(): boolean; release(): void } {
    if (waitUntil === "networkidle") {
      let idle = false;
      const release = this.network.observeIdle(() => {
        idle = true;
        onIdle();
      });
      return { reached: () => idle, release };
    }
    return {
      reached: () =>
        waitUntil === "commit" ||
        this.document.readyState === "complete" ||
        (waitUntil === "domcontentloaded" &&
          this.document.readyState === "interactive"),
      release: () => {},
    };
  }

  /**
   * Pinned checks an already aborted signal before the server checks the
   * timeout, so a timeout it refuses is held here and thrown by
   * `attachActionSignal` after its abort check, or by the first
   * `assertActionDeadline`.
   */
  private createActionDeadline(timeout?: number): ActionDeadline {
    let effectiveTimeout = 0;
    let refused: { error: unknown } | undefined;
    try {
      effectiveTimeout = this.resolveTimeout(timeout);
    } catch (error) {
      refused = { error };
    }
    return {
      timeout: effectiveTimeout,
      expiresAt: deadlineExpiry(effectiveTimeout),
      signal: this.lifetime.signal,
      refused,
    };
  }

  private attachActionSignal(
    deadline: ActionDeadline,
    signal: AbortSignal | undefined
  ) {
    deadline.signal = this.lifetime.bind(signal);
    if (signal?.aborted) throw actionAborted(signal, false);
    if (deadline.refused) throw deadline.refused.error;
  }

  private assertActionDeadline(deadline: ActionDeadline | undefined) {
    if (deadline?.signal?.aborted) throw actionAborted(deadline.signal, true);
    if (deadline?.refused) throw deadline.refused.error;
    if (deadline && Date.now() >= deadline.expiresAt)
      throw new AdapterTimeoutError(`Timeout ${deadline.timeout}ms exceeded.`);
  }

  /** The check before each raw input of the mouse, a tap or the keyboard. */
  assertInputDeadline(deadline: ActionDeadline | undefined) {
    // A `page.mouse` or `page.keyboard` call has no deadline, whose signal
    // would carry the closure; closing the page still ends it before its
    // next raw input.
    if (!deadline && this.lifetime.closed) throw this.lifetime.interruption();
    this.assertActionDeadline(deadline);
  }

  // Pinned Keyboard.press/type delay through progress.wait, which races the
  // timer against the abort. The pointer path already waits that way here.
  async waitKeyboardDelay(
    durationMs: number | undefined,
    deadline: ActionDeadline | undefined
  ) {
    await this.waitWithinActionDeadline(durationMs, deadline);
  }

  private async waitWithinActionDeadline(
    durationMs: number | undefined,
    deadline: ActionDeadline | undefined
  ) {
    this.assertActionDeadline(deadline);
    if (!durationMs || durationMs <= 0) return;
    const remaining = deadline ? deadline.expiresAt - Date.now() : durationMs;
    // Without a deadline (`page.keyboard`), closing the page still ends it.
    const signal = deadline?.signal ?? this.lifetime.signal;
    const completed = await waitForExpectationRetry(
      this.window,
      Math.min(durationMs, remaining),
      signal
    );
    if (!completed) throw actionAborted(signal, true);
    this.assertActionDeadline(deadline);
    // A timer can fire just before the clock reaches the deadline, most often
    // in Firefox. The check above then passes a wait the deadline cut short.
    if (deadline && remaining < durationMs)
      throw new AdapterTimeoutError(`Timeout ${deadline.timeout}ms exceeded.`);
  }

  private async wait(durationMs: number | undefined) {
    if (!durationMs || durationMs <= 0) return;
    await new Promise<void>((resolve) =>
      this.timers.setTimeout(resolve, durationMs)
    );
  }

  async locatorGetAttribute(
    selector: string,
    label: string,
    name: string,
    options?: LocatorQueryOptions
  ): Promise<string | null> {
    return this.query(selector, label, options, true, (element) =>
      element.getAttribute(name)
    );
  }

  async locatorTextContent(
    selector: string,
    label: string,
    options?: LocatorQueryOptions
  ): Promise<string | null> {
    return this.query(
      selector,
      label,
      options,
      true,
      (element) => element.textContent
    );
  }

  async locatorInnerText(
    selector: string,
    label: string,
    options?: LocatorQueryOptions
  ): Promise<string> {
    return this.query(selector, label, options, true, (element) => {
      if (element.namespaceURI !== "http://www.w3.org/1999/xhtml")
        throw new Error("Node is not an HTMLElement");
      return (element as HTMLElement).innerText;
    });
  }

  async locatorInnerHTML(
    selector: string,
    label: string,
    options?: LocatorQueryOptions
  ): Promise<string> {
    return this.query(
      selector,
      label,
      options,
      true,
      (element) => element.innerHTML
    );
  }

  locatorAllInnerTexts(selector: string): string[] {
    return this.resolveAll(selector).map(
      (element) => (element as HTMLElement).innerText
    );
  }

  locatorAllTextContents(selector: string): string[] {
    return this.resolveAll(selector).map(
      (element) => element.textContent ?? ""
    );
  }

  async locatorInputValue(
    selector: string,
    label: string,
    options?: LocatorQueryOptions
  ): Promise<string> {
    return this.query(selector, label, options, true, (element) =>
      this.inputValueForElement(element)
    );
  }

  async locatorIsEnabled(
    selector: string,
    label: string,
    options?: LocatorQueryOptions
  ): Promise<boolean> {
    return this.queryState(selector, "enabled", options, true, label);
  }

  async locatorIsDisabled(
    selector: string,
    label: string,
    options?: LocatorQueryOptions
  ): Promise<boolean> {
    return this.queryState(selector, "disabled", options, true, label);
  }

  async locatorIsChecked(
    selector: string,
    label: string,
    options?: LocatorQueryOptions
  ): Promise<boolean> {
    return this.queryState(selector, "checked", options, true, label);
  }

  async locatorIsEditable(
    selector: string,
    label: string,
    options?: LocatorQueryOptions
  ): Promise<boolean> {
    return this.queryState(selector, "editable", options, true, label);
  }

  locatorIsVisible(
    selector: string,
    label: string,
    options?: LocatorVisibilityOptions
  ): boolean {
    assertQueryOptions(options, ["timeout"]);

    const element = this.resolveLocatorElement(selector, true);
    if (!element) return false;
    return this.elementState(element, "visible").matches;
  }

  async locatorBoundingBox(
    selector: string,
    label: string,
    options?: LocatorQueryOptions
  ): Promise<{ x: number; y: number; width: number; height: number } | null> {
    return this.query(
      selector,
      label,
      options,
      true,
      (element) => this.boundingBoxForElement(element),
      undefined,
      true
    );
  }

  async locatorAriaSnapshot(
    selector: string,
    label: string,
    options: AriaSnapshotOptions,
    method: SnapshotMethod
  ) {
    options = validatedAriaSnapshotOptions(options);
    if (options.signal?.aborted) throw actionAborted(options.signal, false);

    // The pinned server only auto-waits for the default locator snapshot.
    // AI-mode snapshots retain their immediate single-document behavior, yet
    // the server still checks and runs the call under its timeout.
    if (options.mode === "ai") {
      const timeout = this.resolveTimeout(options.timeout);
      if (expiresAtOnce(timeout))
        throw new AdapterTimeoutError(`Timeout ${timeout}ms exceeded.`);
      return this.injectedAriaSnapshot(
        this.queryElement(selector, label, true),
        options,
        method
      );
    }

    return this.query(
      selector,
      label,
      { signal: options.signal, timeout: options.timeout },
      true,
      (element) => this.injectedAriaSnapshot(element, options, method),
      undefined,
      true
    );
  }

  async locatorEvaluate<T>(
    selector: string,
    label: string,
    pageFunction: EvaluationFunction<T>,
    arg?: unknown,
    options?: LocatorQueryOptions & EvaluationOptions
  ): Promise<T> {
    // Do not retry callback exceptions as selector resolution errors.
    return this.evaluation.byValue(
      pageFunction,
      typeof pageFunction === "function",
      arg,
      await this.locatorEvaluationTarget(selector, label, options),
      options
    );
  }

  async locatorEvaluateHandle(
    selector: string,
    label: string,
    pageFunction: EvaluationFunction,
    arg?: unknown,
    options?: LocatorQueryOptions & EvaluationOptions
  ): Promise<AdapterJSHandle> {
    return this.evaluation.byHandle(
      pageFunction,
      typeof pageFunction === "function",
      arg,
      await this.locatorEvaluationTarget(selector, label, options),
      options
    );
  }

  /** Pinned locator.ts resolves the element before it evaluates against it. */
  private async locatorEvaluationTarget(
    selector: string,
    label: string,
    options?: LocatorQueryOptions & EvaluationOptions
  ): Promise<Element> {
    assertEvaluationOptions(options);
    const { exposeFunctions: _exposeFunctions, ...queryOptions } =
      options ?? {};
    void _exposeFunctions;
    return this.query(
      selector,
      label,
      queryOptions,
      true,
      (element) => element,
      undefined,
      true
    );
  }

  private async queryState(
    selector: string,
    state: QueryState,
    options: SelectorQueryOptions | LocatorQueryOptions | undefined,
    strict: boolean,
    label = `page.is${state[0].toUpperCase()}${state.slice(1)}(${JSON.stringify(selector)})`
  ): Promise<boolean> {
    return this.query(selector, label, options, strict, (element) => {
      const result = (
        this.injected as typeof this.injected & QueryCapableInjectedScript
      ).elementState(element, state);
      if (result.received === "error:notconnected")
        throw new Error("Element is not connected");
      return result.matches;
    });
  }

  inputValueForElement(element: Element): string {
    const target = (
      this.injected as typeof this.injected & QueryCapableInjectedScript
    ).retarget(element, "follow-label");
    if (!target) throw new Error("Element is not connected");
    if (
      !(target instanceof this.window.HTMLInputElement) &&
      !(target instanceof this.window.HTMLTextAreaElement) &&
      !(target instanceof this.window.HTMLSelectElement)
    )
      throw new Error("Node is not an <input>, <textarea> or <select> element");
    return target.value;
  }

  boundingBoxForElement(
    element: Element
  ): { x: number; y: number; width: number; height: number } | null {
    const rect = element.getBoundingClientRect();
    // A zero-sized but rendered element has a valid native box and can be
    // scrolled into view. Only a non-rendered element has no box.
    if (element.getClientRects().length === 0) return null;
    return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
  }

  elementStateForHandle(element: Element, state: QueryState): boolean {
    const result = (
      this.injected as typeof this.injected & QueryCapableInjectedScript
    ).elementState(element, state);
    if (result.received === "error:notconnected")
      throw new Error("Element is not attached to the DOM");
    return result.matches;
  }

  async waitForElementState(
    element: Element,
    state:
      "visible" | "hidden" | "stable" | "enabled" | "disabled" | "editable",
    options: { signal?: AbortSignal; timeout?: number } = {}
  ): Promise<void> {
    assertElementHandleStateOptions(state, options);
    const deadline = this.createActionDeadline(options.timeout);
    this.attachActionSignal(deadline, options.signal);
    const timeoutError = () =>
      new AdapterTimeoutError(`Timeout ${deadline.timeout}ms exceeded.`);

    while (true) {
      if (deadline.expiresAt !== Infinity && Date.now() >= deadline.expiresAt)
        throw timeoutError();
      // Pinned dom.ts waits for an element state through _retryAction, which
      // runs the locator handlers before every attempt.
      if (this.locatorHandlers.size)
        await this.locatorHandlers.checkpoint(deadline, () => {}, timeoutError);
      const matches = await this.waitForActionDeadline(
        this.elementMatchesState(element, state),
        deadline,
        timeoutError
      );
      // Pinned server/dom.ts `throwRetargetableDOMError`.
      if (matches === "error:notconnected")
        throw new Error(
          "elementHandle.waitForElementState: Element is not attached to the DOM"
        );
      if (matches) return;
      if (deadline.expiresAt !== Infinity && Date.now() >= deadline.expiresAt)
        throw timeoutError();
      await this.wait(
        deadline.expiresAt === Infinity
          ? 10
          : Math.min(10, deadline.expiresAt - Date.now())
      );
    }
  }

  private async waitForSelectorInRoot(
    root: Document | Element,
    selector: string,
    options: WaitForSelectorOptions,
    apiName = "page.waitForSelector",
    /** Builds the timeout error from the timeout this call resolved once. */
    timeoutErrorFor?: (timeout: number, handlerLog: string[]) => Error
  ): Promise<AdapterElementHandle | null> {
    assertWaitForSelectorOptions(options, apiName);
    const state = options.state ?? "visible";
    const signal = this.lifetime.bind(options.signal);
    if (signal?.aborted) throw actionAborted(signal, false);
    const timeout = this.resolveTimeout(options.timeout);
    const deadline = deadlineExpiry(timeout);
    const handlerLog: string[] = [];
    const timeoutError = () =>
      timeoutErrorFor
        ? timeoutErrorFor(timeout, handlerLog)
        : new AdapterTimeoutError(
            `Timeout ${timeout}ms exceeded.\nCall log:\n  - waiting for ${formatLocator(selector)} to be ${state}${handlerLog.map((line) => `\n  - ${line}`).join("")}`
          );
    if (expiresAtOnce(timeout)) throw timeoutError();

    while (true) {
      // Pinned frames.ts waitForSelector runs the locator handlers before
      // every attempt.
      if (this.locatorHandlers.size)
        await this.locatorHandlers.checkpoint(
          { timeout, expiresAt: deadline, signal },
          (line) => handlerLog.push(line),
          timeoutError
        );
      const element =
        root instanceof Element
          ? this.resolveWithinElement(root, selector, options.strict === true)
          : this.resolveLocatorElement(selector, options.strict === true);
      const visible =
        !!element && this.elementState(element, "visible").matches === true;
      if ((state === "attached" && element) || (state === "visible" && visible))
        return this.elementHandleFor(element);
      if (
        (state === "detached" && !element) ||
        (state === "hidden" && !visible)
      )
        return null;

      if (Date.now() >= deadline) throw timeoutError();
      const delay = Math.min(QUERY_RETRY_DELAY, deadline - Date.now());
      if (!(await waitForExpectationRetry(this.window, delay, signal)))
        throw actionAborted(signal!, true);
    }
  }

  private async elementMatchesState(
    element: Element,
    state: "visible" | "hidden" | "stable" | "enabled" | "disabled" | "editable"
  ): Promise<boolean | "error:notconnected"> {
    if (state === "hidden")
      return (
        !element.isConnected ||
        this.elementState(element, "visible").matches !== true
      );
    if (!element.isConnected) return "error:notconnected";
    if (state === "visible")
      return this.elementState(element, "visible").matches === true;
    if (state === "stable") {
      const result = await this.actionableInjected.checkElementStates(
        element,
        ["stable"],
        frameVisible
      );
      if (result === "error:notconnected") return result;
      return !result;
    }
    const result = (
      this.injected as typeof this.injected & QueryCapableInjectedScript
    ).elementState(element, state);
    if (result.received === "error:notconnected") return "error:notconnected";
    return result.matches;
  }

  private async query<T>(
    selector: string | Element,
    label: string,
    options: SelectorQueryOptions | LocatorQueryOptions | undefined,
    strict: boolean,
    evaluate: (element: Element) => T | Promise<T>,
    actionDeadline?: ActionDeadline,
    // Pinned frames.ts runs the locator handlers before each attempt of the
    // actions and element reads that wait for their locator.
    actionPreChecks = false
  ): Promise<T> {
    assertQueryOptions(
      options,
      strict ? ["signal", "timeout"] : ["signal", "strict", "timeout"]
    );
    const signal = this.lifetime.bind(options?.signal);
    if (signal?.aborted) throw actionAborted(signal, false);
    const timeout =
      actionDeadline?.timeout ?? this.resolveTimeout(options?.timeout);
    const deadline = actionDeadline?.expiresAt ?? deadlineExpiry(timeout);
    const handlerLog: string[] = [];
    if (expiresAtOnce(timeout))
      throw new AdapterTimeoutError(
        `Timeout ${timeout}ms exceeded.${queryCallLog(selector)}`
      );

    while (true) {
      if (
        actionPreChecks &&
        typeof selector === "string" &&
        this.locatorHandlers.size
      ) {
        await this.locatorHandlers.checkpoint(
          {
            timeout,
            expiresAt: deadline,
            signal: actionDeadline?.signal ?? signal,
          },
          (line) => handlerLog.push(`\n  - ${line}`),
          () =>
            new AdapterTimeoutError(
              `Timeout ${timeout}ms exceeded.${queryCallLog(selector)}${handlerLog.join("")}`
            )
        );
      }
      try {
        const element = this.resolvePointerElement(
          selector,
          label,
          strict ||
            (options as SelectorQueryOptions | undefined)?.strict === true
        );
        return await evaluate(element);
      } catch (error) {
        if (!isRetryableQueryError(error)) throw error;
        const remaining = deadline - Date.now();
        if (remaining <= 0)
          throw new AdapterTimeoutError(
            `Timeout ${timeout}ms exceeded.${queryCallLog(selector)}${handlerLog.join("")}`,
            { cause: error }
          );
        const delay = Math.min(QUERY_RETRY_DELAY, remaining);
        if (!(await waitForExpectationRetry(this.window, delay, signal)))
          throw actionAborted(signal!, true);
      }
    }
  }

  private queryElement(selector: string, label: string, strict: boolean) {
    const element = this.resolveLocatorElement(selector, strict);
    if (!element) throw new Error(`No elements found for locator ${label}`);
    return element;
  }

  resolveLocatorElement(
    selector: string,
    strict: boolean
  ): Element | undefined {
    try {
      const parsed = this.parseSelector(selector);
      return this.injected.querySelector(parsed, this.document, strict);
    } catch (error) {
      throw presentOriginalXPath(error, selector);
    }
  }

  private async ensureActionable(
    element: Element,
    states: ActionState[],
    deadline: ActionDeadline,
    timeoutError: () => Error
  ) {
    const result = await this.waitForActionDeadline(
      this.actionableInjected.checkElementStates(element, states, frameVisible),
      deadline,
      () => this.actionabilityDeadlineError(element, states, timeoutError)
    );
    if (!result) return;
    if (result === "error:notconnected")
      throw new Error("Element is not connected");
    throw missingActionState(result.missingState);
  }

  async waitForActionDeadline<T>(
    operation: Promise<T>,
    deadline: Pick<ActionDeadline, "expiresAt" | "signal"> | undefined,
    timeoutError: () => Error
  ): Promise<T> {
    if (deadline?.signal?.aborted) throw actionAborted(deadline.signal, true);
    // An expired deadline is the caller's timeout, described by the caller.
    if (deadline && Date.now() >= deadline.expiresAt) throw timeoutError();
    if (!deadline) return operation;

    let timeoutHandle: number | undefined;
    let onAbort: (() => void) | undefined;
    try {
      return await new Promise<T>((resolve, reject) => {
        // Pinned stability checks wait for requestAnimationFrame. They only
        // inspect an element, so ending our await cannot cause a late input
        // action; the pinned primitive exposes no cancellation handle.
        if (deadline.expiresAt !== Infinity)
          timeoutHandle = this.timers.setTimeout(
            () => reject(timeoutError()),
            Math.max(0, deadline.expiresAt - Date.now())
          );
        if (deadline.signal) {
          onAbort = () => reject(actionAborted(deadline.signal!, true));
          deadline.signal.addEventListener("abort", onAbort, { once: true });
        }
        operation.then(resolve, reject);
      });
    } finally {
      if (timeoutHandle !== undefined) this.timers.clearTimeout(timeoutHandle);
      if (onAbort) deadline.signal?.removeEventListener("abort", onAbort);
    }
  }

  private actionabilityDeadlineError(
    element: Element,
    states: ActionState[],
    timeoutError: () => Error
  ): Error {
    if (!element.isConnected) return new Error("Element is not connected");
    if (
      states.includes("visible") &&
      !this.elementState(element, "visible").matches
    )
      return new Error("Element is not visible");

    const injected = this.injected as typeof this.injected &
      QueryCapableInjectedScript;
    for (const state of ["enabled", "editable", "non-inert"] as const) {
      if (!states.includes(state)) continue;
      const result = injected.elementState(element, state);
      if (result.received === "error:notconnected")
        return new Error("Element is not connected");
      if (!result.matches) return missingActionState(state);
    }
    // The stability check waits for animation frames, so the deadline can end
    // it before it compares two boxes. Like pinned progress, that is the
    // action's timeout: only a box seen moving makes the element not stable.
    return timeoutError();
  }

  private async retryActionability(
    selector: string | Element,
    label: string,
    actionName:
      | PointerActionName
      | "drop"
      | "fill"
      | "select option"
      | "select text"
      | "scroll into view",
    states: ActionState[],
    checkHitTarget: boolean,
    deadline: ActionDeadline,
    position?: ActionPoint,
    pointerOptions?: PointerActionOptions,
    strict = pointerOptions?.strict ?? true,
    // Pinned dom.ts skips the state checks of every action that takes `force`.
    force = pointerOptions?.force ?? false,
    // The call log of an earlier action in the same call, continued here.
    log: string[] = []
  ): Promise<ActionTarget> {
    let lastError: Error | undefined;
    let retry = 0;
    // Pinned dom.ts `_retryAction` logs each attempt of the pointer actions and
    // of `selectText`, and retries both on its backoff schedule.
    const logsAttempts =
      pointerOptions !== undefined || actionName === "select text";
    // Pinned dom.ts `selectText` passes `'selectText'` to `_retryAction`.
    const loggedAction =
      actionName === "select text" ? "selectText" : actionName;
    const trial = pointerOptions?.trial ? " (trial run)" : "";
    // Pinned dom.ts `selectText` waits for visibility only.
    const stateLabel = !pointerOptions
      ? "visible"
      : states.includes("enabled")
        ? "visible, enabled and stable"
        : "visible and stable";
    // Raw pinned progress lines of a logged action: frames.ts
    // `_retryWithProgressIfNotConnected` for the locator and dom.ts
    // `_retryAction`/`_performPointerAction` for each attempt.
    // `compressCallLog` renders them when the action times out.
    if (typeof selector === "string")
      log.push(`waiting for ${asLocator("javascript", selector)}`);
    const logLine = (line: string) => {
      if (logsAttempts) log.push(line);
    };
    // Pinned dom.ts `selectText` logs no settled state and no scrolling.
    const logPointerLine = (line: string) => {
      if (pointerOptions) log.push(line);
    };
    // The element the log last reported attempting the action on.
    let attempted: Element | undefined;
    const timeoutError = () =>
      new AdapterTimeoutError(
        `Timeout ${deadline.timeout}ms exceeded.${lastError ? ` ${lastError.message}` : ""}` +
          (logsAttempts
            ? `\nCall log:\n${compressCallLog(log).join("\n")}`
            : ""),
        { cause: lastError }
      );
    const throwTimeout = () => {
      if (lastError) throw timeoutError();
      this.assertActionDeadline(deadline);
    };

    while (true) {
      if (Date.now() >= deadline.expiresAt) throwTimeout();
      // Pinned dom.ts _retryAction runs the locator handlers before every
      // attempt of an action that is not forced, except the drop that ends a
      // drag, lest a handler move the mouse in the middle of the drag.
      if (!force && actionName !== "move and up" && this.locatorHandlers.size)
        await this.locatorHandlers.checkpoint(
          deadline,
          (line) => logLine(`  ${line}`),
          timeoutError
        );
      try {
        // Pinned dom.ts retries on the element it resolved; an attempt on one
        // the page has since removed reports it detached.
        if (!force && attempted && !attempted.isConnected) {
          logLine(`  waiting for element to be ${stateLabel}`);
          throw new Error("Element is not connected");
        }
        const matches =
          typeof selector === "string" && !strict
            ? this.resolveAll(selector)
            : undefined;
        const element = matches
          ? matches[0]
          : this.resolvePointerElement(selector, label, strict);
        if (!element) throw new Error(`No elements found for locator ${label}`);
        if (logsAttempts && element !== attempted) {
          // Pinned frames.ts `_retryWithProgressIfNotConnected` logs what it
          // resolved, then dom.ts `_retryAction` starts its attempts afresh.
          if (typeof selector === "string")
            logLine(resolvedElementLog(this.previewNode(element), matches));
          logLine(`attempting ${loggedAction} action${trial}`);
          attempted = element;
          retry = 0;
        }
        if (!force) logLine(`  waiting for element to be ${stateLabel}`);
        if (!force)
          await this.ensureActionable(element, states, deadline, timeoutError);
        if (!force) logPointerLine(`  element is ${stateLabel}`);
        if (Date.now() >= deadline.expiresAt) throwTimeout();
        logPointerLine("  scrolling into view if needed");
        if (actionName === "scroll into view") {
          // Pinned crPage.scrollRectIntoViewIfNeeded reports `error:notvisible`
          // for a node without a layout object, and the action retries on it.
          // An unrendered element must not count as scrolled into view.
          if (!this.hasLayoutBox(element))
            throw new Error("Element is not visible");
        } else if (pointerOptions?.scroll !== "none") {
          if (!pointerOptions || position)
            this.scrollIntoView(element, position);
          else if (retry % 4 === 0) this.scrollIntoViewIfNeeded(element);
          else
            element.scrollIntoView({
              block: (["end", "center", "start"] as const)[(retry - 1) % 4],
              inline: (["end", "center", "start"] as const)[(retry - 1) % 4],
              behavior: "instant",
            });
        }
        // Scrolling can change visibility or expose a covering element.
        if (!force)
          await this.ensureActionable(element, states, deadline, timeoutError);
        logPointerLine("  done scrolling");
        const point = checkHitTarget
          ? this.ensureReceivesEvents(element, position, force)
          : actionPoint(element, position, this.window);
        if (Date.now() >= deadline.expiresAt) throwTimeout();
        // Input into the element must reach it through closed roots too.
        return { element: learnClosedRoots(element), point };
      } catch (error) {
        if (typeof selector !== "string" && !selector.isConnected)
          throw new Error("Element is not attached to the DOM", {
            cause: error,
          });
        if (
          !isRetryableActionError(error) ||
          (force &&
            !asError(error).message.startsWith("No elements found for locator"))
        )
          throw error;
        lastError = asError(error);
        const remaining = deadline.expiresAt - Date.now();
        let delay = logsAttempts
          ? [0, 20, 100, 100, 500][Math.min(retry++, 4)]
          : ACTION_RETRY_DELAY;
        if (!logsAttempts) {
          // Only pointer actions and selectText keep a pinned call log.
        } else if (
          lastError.message.startsWith("No elements found for locator")
        ) {
          // Pinned polls for the element without logging.
        } else if (lastError.message === "Element is not connected") {
          // Pinned frames.ts resolves the locator again after its first
          // backoff step, and the next element starts a new attempt.
          logLine("element was detached from the DOM, retrying");
          attempted = undefined;
          delay = 20;
        } else {
          logLine(
            `  ${lastError.message
              .replace(/^Element/, "element")
              .replace(
                /^element does not receive pointer events: (.*)$/,
                "$1 intercepts pointer events"
              )}`
          );
          // Pinned dom.ts logs these before it waits, so a log that times out
          // during the wait ends on them.
          logLine(`retrying ${loggedAction} action${trial}`);
          if (delay) logLine(`  waiting ${delay}ms`);
        }
        if (remaining <= 0) throw timeoutError();
        try {
          await this.waitWithinActionDeadline(
            Math.min(delay, remaining),
            deadline
          );
        } catch (error) {
          if (error instanceof AdapterTimeoutError) throw timeoutError();
          throw error;
        }
      }
    }
  }

  /**
   * Whether the element is rendered at all. `display: contents` has no box of
   * its own, so its contents answer for it, exactly as the scroll below does.
   */
  private hasLayoutBox(element: Element): boolean {
    if (element.getClientRects().length > 0) return true;
    if (this.window.getComputedStyle(element).display !== "contents")
      return false;
    const range = this.document.createRange();
    range.selectNodeContents(element);
    return range.getClientRects().length > 0;
  }

  private scrollIntoView(element: Element, position?: ActionPoint) {
    if (typeof element.scrollIntoView !== "function") return;
    element.scrollIntoView({
      block: "center",
      inline: "center",
      behavior: "instant",
    });
    const isContents =
      this.window.getComputedStyle(element).display === "contents";
    if (!position && !isContents) return;
    const requestedPoint = () => {
      if (position) return actionPoint(element, position, this.window);
      // display:contents has no element box. Scroll its real text/child
      // fragment geometry; never dispatch directly to an offscreen element.
      const range = this.document.createRange();
      range.selectNodeContents(element);
      const rect = range.getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    };

    // Pinned ElementHandle._performPointerAction scrolls the requested point,
    // not the whole element. DOM scrollIntoView has no rectangle parameter;
    // adjust each containing scrollport, then the viewport, from inside out.
    for (let node = element.parentNode; node; node = node.parentNode) {
      if (node instanceof ShadowRoot) node = node.host;
      if (!(node instanceof Element) || node === this.document.scrollingElement)
        continue;
      const point = requestedPoint();
      const bounds = node.getBoundingClientRect();
      const left = bounds.left + node.clientLeft;
      const top = bounds.top + node.clientTop;
      node.scrollBy({
        left:
          point.x < left || point.x >= left + node.clientWidth
            ? point.x - left - node.clientWidth / 2
            : 0,
        top:
          point.y < top || point.y >= top + node.clientHeight
            ? point.y - top - node.clientHeight / 2
            : 0,
        behavior: "instant",
      });
    }
    const point = requestedPoint();
    const viewport =
      this.document.compatMode === "BackCompat"
        ? this.document.body
        : this.document.documentElement;
    const width = viewport.clientWidth;
    const height = viewport.clientHeight;
    this.window.scrollBy({
      left: point.x < 0 || point.x >= width ? point.x - width / 2 : 0,
      top: point.y < 0 || point.y >= height ? point.y - height / 2 : 0,
      behavior: "instant",
    });
  }

  private scrollIntoViewIfNeeded(element: Element) {
    if (this.window.getComputedStyle(element).display === "contents") {
      this.scrollIntoView(element);
      return;
    }
    const nativeScrollIntoViewIfNeeded = (
      element as Element & { scrollIntoViewIfNeeded?: () => void }
    ).scrollIntoViewIfNeeded;
    if (typeof nativeScrollIntoViewIfNeeded === "function") {
      nativeScrollIntoViewIfNeeded.call(element);
      return;
    }
    this.centerIfNeeded(element);
  }

  /**
   * What pinned Firefox does, whose document has no `scrollIntoViewIfNeeded`:
   * from the inside out, each scrollport centers the element on an axis,
   * unless the element is fully inside it or covers it there.
   */
  private centerIfNeeded(element: Element) {
    const ports: Element[] = [];
    for (let port = flatTreeParent(element); port; port = flatTreeParent(port))
      ports.push(port);
    const scrollTo = (align: "nearest" | "center") =>
      element.scrollIntoView({
        block: align,
        inline: align,
        behavior: "instant",
      });
    // One scrollport per pass, since where it puts the element decides
    // whether the next one out shows it.
    for (let pass = 0; pass < ports.length; pass++) {
      const start = ports.map((port) => ({
        port,
        left: port.scrollLeft,
        top: port.scrollTop,
      }));
      // "nearest" scrolls in the same cases, but only to the edge.
      scrollTo("nearest");
      const inner = start.find(
        ({ port, left, top }) =>
          port.scrollLeft !== left || port.scrollTop !== top
      );
      if (!inner) return;
      const keepLeft = inner.port.scrollLeft === inner.left;
      const keepTop = inner.port.scrollTop === inner.top;
      scrollTo("center");
      for (const { port, left, top } of start)
        port.scrollTo({
          left: port !== inner.port || keepLeft ? left : undefined,
          top: port !== inner.port || keepTop ? top : undefined,
          behavior: "instant",
        });
    }
  }

  private ensureReceivesEvents(
    element: Element,
    position?: ActionPoint,
    force = false
  ): ActionPoint {
    const point = this.pointerPoint(element, position);
    if (force) return point;
    // Same retargeting as dom.ts setupHitTargetInterceptor, not a custom
    // ancestor heuristic: nested labels/buttons/links retain pinned semantics.
    const target = (
      this.injected as typeof this.injected & QueryCapableInjectedScript
    ).retarget(element, "button-link");
    if (!target) throw new Error("Element is not connected");
    const result = this.actionableInjected.expectHitTarget(point, target);
    if (result !== "done")
      throw new Error(
        `Element does not receive pointer events: ${result.hitTargetDescription}`
      );
    return point;
  }

  private pointerPoint(element: Element, position?: ActionPoint): ActionPoint {
    if (!element.isConnected) throw new Error("Element is not connected");
    let rects = Array.from(element.getClientRects());
    if (
      !rects.length &&
      this.window.getComputedStyle(element).display === "contents"
    ) {
      const range = this.document.createRange();
      range.selectNodeContents(element);
      rects = Array.from(range.getClientRects());
    }
    if (!rects.length) throw new Error("Element is not visible");
    const viewport =
      this.document.compatMode === "BackCompat"
        ? this.document.body
        : this.document.documentElement;
    const width = viewport.clientWidth;
    const height = viewport.clientHeight;
    if (position) {
      const point = actionPoint(element, position, this.window);
      if (point.x < 0 || point.y < 0 || point.x >= width || point.y >= height)
        throw new Error("Element is outside of the viewport");
      return point;
    }
    // shortcut: Ancestor transforms, individual CSS rotate/scale/translate, 3D and SVG need browser content quads to clip reliably.
    if (rects.length === 1 && element instanceof HTMLElement) {
      const rect = rects[0];
      if (
        rect.left < 0 ||
        rect.top < 0 ||
        rect.right > width ||
        rect.bottom > height
      ) {
        const style = this.window.getComputedStyle(element);
        if (style.transform !== "none" && !hasIndividualTransform(style)) {
          const matrix = new this.window.DOMMatrixReadOnly(style.transform);
          if (matrix.is2D && (matrix.b || matrix.c)) {
            const point = clippedTransformPoint(
              element,
              rect,
              matrix,
              width,
              height
            );
            if (point) return point;
          }
        }
      }
    }
    for (const rect of rects) {
      const left = Math.max(0, rect.left),
        right = Math.min(width, rect.right);
      const top = Math.max(0, rect.top),
        bottom = Math.min(height, rect.bottom);
      if (
        right > left &&
        bottom > top &&
        (right - left) * (bottom - top) > 0.99
      )
        return { x: (left + right) / 2, y: (top + bottom) / 2 };
    }
    throw new Error("Element is outside of the viewport");
  }

  private focusElement(element: Element) {
    this.actionableInjected.focusNode(learnClosedRoots(element), true);
  }

  private insertFilledText(
    element: Element,
    value: string,
    deadline: ActionDeadline
  ) {
    this.assertActionDeadline(deadline);
    // InjectedScript.fill has focused the element and selected its text.
    // Playwright's server then answers `needsinput` with Keyboard.insertText,
    // or with the Delete key for an empty value, so the browser itself edits
    // the text: it applies maxlength and fires change once the element loses
    // focus, and an editor that reconciles the DOM itself can cancel the
    // beforeinput and insert the text through its own model.
    if (value === "") {
      if (this.deleteSelection(element)) return;
    } else {
      if (!this.dispatchBeforeInput(element, value, "insertText")) return;
      const long = this.writeLongText(element, value);
      const text = long?.rest ?? value;
      if (!this.dispatchTextInput(element, text)) return long?.undoIfCanceled();
      if (this.insertTextAtCaret(element, text, "insertText")) return;
    }
    // The browser refused the edit, or a focus handler moved the focus away.
    if (isFillableInputWithoutSelection(element, this.window)) {
      setNativeInputValue(
        element,
        isNumberInput(element, this.window) ? value.trim() : value,
        this.window
      );
      this.dispatchInputEvent(element);
      return;
    }
    this.replaceSelectedText(element, value);
  }

  /**
   * Writes all but the last character of a long text into the focused textarea
   * and returns that character, for the browser to insert.
   *
   * Chromium and WebKit take longer for each line they insert, and the page is
   * frozen until they are done: 2,000 lines take seconds. One character is
   * enough for the browser to count the edit as the user's.
   */
  private writeLongText(element: Element, value: string) {
    if (
      !isTextArea(element, this.window) ||
      this.deepActiveElement() !== element ||
      value.split("\n", LONG_TEXT_LINES + 1).length <= LONG_TEXT_LINES
    )
      return undefined;
    const { value: before, selectionStart, selectionEnd, maxLength } = element;
    let text = value.replace(/\r\n?/g, "\n");
    // The browser applies maxlength only to what it inserts itself.
    if (maxLength >= 0)
      text = text
        .slice(
          0,
          Math.max(0, maxLength - before.length + selectionEnd - selectionStart)
        )
        // Half of a character that no longer fits.
        .replace(/\p{Surrogate}$/u, "");
    const rest = /[^]$/u.exec(text)?.[0];
    if (!rest) return undefined;
    element.setRangeText(
      text.slice(0, -rest.length),
      selectionStart,
      selectionEnd,
      "end"
    );
    const written = element.value;
    return {
      rest,
      /** The page canceled the text input, so the field keeps its old value. */
      undoIfCanceled: () => {
        if (element.value !== written) return;
        element.setRangeText(before, 0, written.length);
        element.setSelectionRange(selectionStart, selectionEnd);
      },
    };
  }

  insertPressedText(
    element: Element,
    text: string,
    inputType = "insertText",
    eventData: string | null = text,
    deadline?: ActionDeadline
  ) {
    this.assertActionDeadline(deadline);
    if (!isEditableElement(element, this.window)) return;
    if (this.insertTextAtCaret(element, text, inputType)) return;
    if (isFillableInputWithoutSelection(element, this.window)) {
      setNativeInputValue(
        element,
        nativeInputValue(this.window).get!.call(element) + text,
        this.window
      );
      this.dispatchInputEvent(element, eventData, inputType);
      return;
    }
    // The browser refused because the caret is in a part of the editor that
    // is not editable, such as a mention someone clicked.
    const caret = this.window.getSelection()?.anchorNode;
    const around = caret?.nodeType === 1 ? caret : caret?.parentElement;
    if (
      around &&
      element.contains(around) &&
      isContentEditable(element) &&
      !isContentEditable(around as Element)
    )
      return;
    this.replaceSelectedText(element, text, inputType, eventData);
  }

  /**
   * Inserts text at the caret the browser itself keeps, dispatching its own
   * input event. Playwright types through the browser's editing engine; the
   * pinned in-document input emulation reaches for this editing command for
   * the same reason (coreBundle `_insertText`). It is the only script
   * primitive that finds the caret in an input type that exposes no selection
   * API, and in an editable host inside a shadow root, whose selection the
   * document reports retargeted to the host.
   */
  private insertTextAtCaret(
    element: Element,
    text: string,
    inputType: string
  ): boolean {
    // The command only edits the focused element, because it acts on the
    // document's own caret rather than on an argument.
    if (this.deepActiveElement() !== element) return false;
    // The editing commands carry the names of the input types. Hosts the
    // editing engine refuses leave the command's result false, as does
    // Firefox for insertLineBreak, which it does not have.
    return this.withoutNativeBeforeInput(
      () =>
        this.document.execCommand(inputType, false, text) ||
        (inputType === "insertLineBreak" &&
          this.document.execCommand("insertText", false, text))
    ).result;
  }

  /** Deletes the focused element's selected text, or returns false. */
  private deleteSelection(element: Element): boolean {
    if (this.deepActiveElement() !== element) return false;
    if (!this.dispatchBeforeInput(element, null, "deleteContentForward"))
      return true;
    return this.withoutNativeBeforeInput(() =>
      this.document.execCommand("forwardDelete")
    ).result;
  }

  deepActiveElement(): Element {
    let target = this.document.activeElement ?? this.document.body;
    for (
      let root = inputShadowRoot(target);
      root?.activeElement;
      root = inputShadowRoot(target)
    )
      target = root.activeElement;
    return target;
  }

  insertKeyboardText(
    element: Element,
    text: string,
    inputType = "insertText",
    eventData: string | null = text,
    deadline?: ActionDeadline,
    typedByKey = false
  ) {
    this.assertActionDeadline(deadline);
    const editable = isEditableElement(element, this.window);
    // Text no key produced (Keyboard.insertText) reaches Chromium's editor
    // whatever element has focus. A key's text and a line break are handled
    // here only in an editable element.
    const insertedText = !typedByKey && inputType === "insertText";
    if (!editable && !insertedText) return;
    // The editor hands a key's text only to an element that takes typed
    // text. Inserted text still reaches beforeinput and textInput on any
    // other focused element, which then inserts nothing; with nothing
    // focused, only textInput reaches the body.
    const takesText = editable && takesTypedText(element, this.window);
    if (typedByKey && !takesText) return;
    const nothingFocused = !editable && element === this.document.body;
    if (
      !nothingFocused &&
      !this.dispatchBeforeInput(element, eventData, inputType)
    )
      return;
    // Chromium dispatches the legacy TextEvent between beforeinput and input,
    // for a key's text and for inserted text alike.
    if (
      (typedByKey || insertedText) &&
      !this.dispatchTextInput(element, text, inputType)
    )
      return;
    if (!takesText) return;
    this.assertActionDeadline(deadline);
    this.insertPressedText(element, text, inputType, eventData, deadline);
  }

  /**
   * Follows the focused link for an Enter keydown and returns whether it did.
   * Chromium and WebKit then send no keypress.
   */
  followLink(
    element: Element,
    modifiers: Set<string>,
    sendsKeypress: boolean
  ): boolean {
    if (!element.matches(":any-link") || isContentEditable(element))
      return false;
    if (sendsKeypress && this.keypressFollowsLinks) return false;
    this.clickByKey(element, modifiers);
    return true;
  }

  /** The click of a key, which unlike `click()` reports held modifiers and reaches SVG links. */
  private clickByKey(element: Element, modifiers: Set<string>) {
    element.dispatchEvent(
      new this.window.PointerEvent("click", {
        bubbles: true,
        cancelable: true,
        composed: true,
        view: this.window,
        // What Chromium reports for a click that no pointer made.
        pointerId: -1,
        altKey: modifiers.has("Alt"),
        ctrlKey: modifiers.has("Control"),
        metaKey: modifiers.has("Meta"),
        shiftKey: modifiers.has("Shift"),
      })
    );
  }

  pressEnter(element: Element, modifiers: Set<string>) {
    if (isDetailsSummary(element)) {
      if (!this.keypressActivates) this.clickByKey(element, modifiers);
      return;
    }
    if (
      isHtmlButton(element, this.window) ||
      isKeyboardClickableInput(element, this.window)
    ) {
      if (!this.keypressActivates) element.click();
      return;
    }
    if (element instanceof this.window.HTMLInputElement) {
      if (!this.keypressActivates) this.submitImplicitly(element);
      return;
    }
    if (element instanceof this.window.HTMLSelectElement) {
      // WebKit does so only for a list box, not for a drop-down.
      const isListBox = element.multiple || element.size > 1;
      if (!(isListBox && this.keypressActivates))
        this.submitImplicitly(element);
      return;
    }
    const startsParagraph =
      isContentEditable(element) &&
      element.contentEditable !== "plaintext-only" &&
      !modifiers.has("Shift");
    if (isTextArea(element, this.window) || isContentEditable(element))
      this.insertKeyboardText(
        element,
        "\n",
        startsParagraph ? "insertParagraph" : "insertLineBreak",
        null,
        undefined,
        true
      );
  }

  private keypressActivatesResult: boolean | undefined;
  private keypressFollowsLinksResult: boolean | undefined;

  /**
   * Whether the browser itself clicks a button or submits a form when a script
   * sends the keypress of Enter, as WebKit does. A second click or submission
   * would repeat it.
   */
  private get keypressActivates(): boolean {
    // WebKit clicks a <button> only while it has the focus.
    return (this.keypressActivatesResult ??= this.enterClicks(
      this.document.createElement("input"),
      { type: "button" }
    ));
  }

  /**
   * Whether the browser itself follows a link when a script sends the keypress
   * of Enter, as Firefox does.
   */
  private get keypressFollowsLinks(): boolean {
    return (this.keypressFollowsLinksResult ??= this.enterClicks(
      this.document.createElement("a"),
      { href: "#" }
    ));
  }

  /** Whether a scripted Enter keypress on a detached `element` clicks it. */
  private enterClicks(
    element: HTMLElement,
    attributes: Record<string, string>
  ): boolean {
    for (const [name, value] of Object.entries(attributes))
      element.setAttribute(name, value);
    let clicked = false;
    element.addEventListener("click", (event) => {
      event.preventDefault();
      clicked = true;
    });
    this.dispatchKeyboardEvent(
      element,
      "keypress",
      keyboardLayout.get("Enter")!,
      new Set()
    );
    return clicked;
  }

  // HTML's implicit submission as Chromium does it: a form's first submit
  // button decides, and a form without one is sent only from its single text
  // field.
  private submitImplicitly(element: HTMLInputElement | HTMLSelectElement) {
    const { form } = element;
    if (!form) return;
    const controls = Array.from(
      (element.getRootNode() as Document | ShadowRoot).querySelectorAll<
        HTMLButtonElement | HTMLInputElement
      >("button, input")
    ).filter((control) => control.form === form);
    const submitButton = controls.find(({ type }) =>
      ["submit", "image"].includes(type)
    );
    if (submitButton) {
      submitButton.click();
      return;
    }
    const textFields = controls.filter(
      (control) =>
        isTextInput(control, this.window) &&
        takesTypedText(control, this.window)
    );
    if (textFields.length === 1 && textFields[0] === element)
      form.requestSubmit();
  }

  applyKeydownDefault(
    element: Element,
    target: KeyboardKeyDescription,
    modifiers: Set<string>
  ) {
    const primaryModifier = modifiers.has("Control") || modifiers.has("Meta");
    if (primaryModifier && !modifiers.has("Alt") && target.code === "KeyA") {
      this.selectEditableText(element);
      return;
    }
  }

  applyKeyupDefault(
    element: Element,
    target: KeyboardKeyDescription,
    modifiers: Set<string>
  ) {
    if (
      target.code === "Space" &&
      modifiers.size === 0 &&
      isSpaceActivatable(element, this.window)
    )
      (element as HTMLElement).click();
  }

  private selectEditableText(element: Element) {
    if (
      isSelectionCapableInput(element, this.window) ||
      isTextArea(element, this.window)
    ) {
      element.select();
      return;
    }
    if (!isContentEditable(element)) return;
    const range = this.document.createRange();
    range.selectNodeContents(element);
    const selection = this.window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  }

  private replaceSelectedText(
    element: Element,
    text: string,
    inputType = "insertText",
    eventData: string | null = text
  ) {
    if (isTextInput(element, this.window) || isTextArea(element, this.window)) {
      const start = element.selectionStart ?? element.value.length;
      const end = element.selectionEnd ?? start;
      element.setRangeText(text, start, end, "end");
      this.dispatchInputEvent(element, eventData, inputType);
      return;
    }
    if (isContentEditable(element)) {
      // InjectedScript.selectText has selected the whole content for fill.
      // For press, the DOM Selection API is not reliable in every host, so a
      // single text node is the intentionally limited editable representation.
      const selection = this.window.getSelection();
      if (selection?.rangeCount && selection.containsNode(element, true)) {
        const range = selection.getRangeAt(0);
        range.deleteContents();
        range.insertNode(this.document.createTextNode(text));
        range.collapse(false);
        selection.removeAllRanges();
        selection.addRange(range);
      } else {
        element.textContent = `${element.textContent ?? ""}${text}`;
      }
      this.dispatchInputEvent(element, eventData, inputType);
      return;
    }
    throw new Error("Element is not editable");
  }

  private dispatchBeforeInput(
    element: Element,
    data: string | null,
    inputType: string
  ): boolean {
    const InputEvent = this.window.InputEvent;
    if (!InputEvent) return true;
    // Chromium hands a contenteditable's beforeinput the selection it is about
    // to edit; an editor that cancels the event inserts into that range.
    const selection = this.window.getSelection();
    const StaticRange = this.window.StaticRange;
    const targetRanges =
      isContentEditable(element) && selection?.rangeCount && StaticRange
        ? [new StaticRange(selection.getRangeAt(0))]
        : [];
    return element.dispatchEvent(
      new InputEvent("beforeinput", {
        bubbles: true,
        cancelable: true,
        composed: true,
        data,
        inputType,
        targetRanges,
      })
    );
  }

  // Built the way the pinned in-document input emulation builds it
  // (coreBundle `_dispatchTextInput`): TextEvent has no constructor, so
  // initTextEvent is the only way to produce the event Chromium dispatches.
  // Canceling it cancels the insertion, as it does for a real key press.
  // Returns whether the text is still to be inserted.
  private dispatchTextInput(
    element: Element,
    text: string,
    inputType = "insertText"
  ): boolean {
    const event = this.document.createEvent("TextEvent");
    event.initTextEvent("textInput", true, true, this.window, text);
    // WebKit inserts the text as this event's default action, so nothing is
    // left to insert.
    const { result, native } = this.withoutNativeBeforeInput(
      () => element.dispatchEvent(event),
      inputType === "insertLineBreak"
    );
    return result && !native;
  }

  // WebKit sends a beforeinput of its own for an edit a script makes. The page
  // has already answered the one this package sent, so it does not see a second.
  // `native` says that WebKit made the edit. For a line break it does not get to:
  // it starts a paragraph for every "\n" sent to rich text, Shift or not.
  private withoutNativeBeforeInput(
    edit: () => boolean,
    breaksLine = false
  ): {
    result: boolean;
    native: boolean;
  } {
    let native = false;
    const hide = (beforeInput: InputEvent) => {
      if (!beforeInput.isTrusted) return;
      beforeInput.stopImmediatePropagation();
      if (breaksLine && beforeInput.inputType === "insertParagraph")
        beforeInput.preventDefault();
      else native = true;
    };
    this.window.addEventListener("beforeinput", hide, true);
    try {
      const result = edit();
      return { result, native };
    } finally {
      this.window.removeEventListener("beforeinput", hide, true);
    }
  }

  private dispatchInputEvent(
    element: Element,
    data: string | null = null,
    inputType = "insertText"
  ) {
    const InputEvent = this.window.InputEvent;
    element.dispatchEvent(
      InputEvent
        ? new InputEvent("input", {
            bubbles: true,
            composed: true,
            data,
            inputType,
          })
        : new Event("input", { bubbles: true, composed: true })
    );
  }

  dispatchKeyboardEvent(
    element: Element,
    type: "keydown" | "keypress" | "keyup",
    description: KeyboardKeyDescription,
    modifiers: Set<string>,
    repeat = false
  ): boolean {
    const charCode =
      type === "keypress" && description.text
        ? description.text.charCodeAt(0)
        : 0;
    const keyCode =
      type === "keypress" ? charCode : description.keyCodeWithoutLocation;
    const event = new this.window.KeyboardEvent(type, {
      key: description.key,
      code: description.code,
      keyCode,
      charCode,
      which: keyCode,
      location: description.location,
      bubbles: true,
      cancelable: true,
      composed: true,
      altKey: modifiers.has("Alt"),
      ctrlKey: modifiers.has("Control"),
      metaKey: modifiers.has("Meta"),
      repeat,
      shiftKey: modifiers.has("Shift"),
    });
    // Chromium exposes these legacy properties from the protocol event. The
    // DOM implementation used by the controlled browser does not honor the
    // KeyboardEventInit members, so retain the pinned description explicitly.
    Object.defineProperties(event, {
      keyCode: { configurable: true, value: keyCode },
      charCode: { configurable: true, value: charCode },
      which: { configurable: true, value: keyCode },
    });
    return element.dispatchEvent(event);
  }

  /** The window's timers, kept at their foreground pace while it is hidden. */
  get timers() {
    return timersFor(this.window);
  }

  private get actionableInjected() {
    return this.injected as typeof this.injected & ActionableInjectedScript;
  }
}

/** Returns true only for Page instances created by this package. */
export function isPlaywrightLitePage(value: unknown): value is PageImpl {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as Record<symbol, unknown>)[PAGE_BRAND] === PAGE_BRAND_TOKEN
  );
}

type WebStorage = Page["localStorage"];

/** Refused once the storage's page has closed; see `guardLifetimeCalls`. */
const WEB_STORAGE_LIFETIME_CALLS: Record<
  LifetimeCalls<PageWebStorage, WebStorage>,
  true
> = {
  clear: true,
  getItem: true,
  items: true,
  removeItem: true,
  setItem: true,
};

class PageWebStorage implements WebStorage {
  static {
    guardLifetimeCalls(
      PageWebStorage.prototype,
      WEB_STORAGE_LIFETIME_CALLS,
      "webStorage",
      (storage) => storage.page.lifetime
    );
  }

  constructor(
    private readonly page: PageImpl,
    private readonly kind: "local" | "session"
  ) {}

  async items(): Promise<{ name: string; value: string }[]> {
    const storage = this.storage();
    const items: { name: string; value: string }[] = [];
    for (let index = 0; index < storage.length; index++) {
      const name = storage.key(index);
      if (name !== null)
        items.push({ name, value: storage.getItem(name) ?? "" });
    }
    return items;
  }

  async getItem(name: string): Promise<string | null> {
    name = validateString(name, "name");
    return this.storage().getItem(name);
  }

  async setItem(name: string, value: string): Promise<void> {
    name = validateString(name, "name");
    value = validateString(value, "value");
    this.storage().setItem(name, value);
  }

  async removeItem(name: string): Promise<void> {
    name = validateString(name, "name");
    this.storage().removeItem(name);
  }

  async clear(): Promise<void> {
    this.storage().clear();
  }

  private storage(): Storage {
    return this.kind === "local"
      ? this.page.window.localStorage
      : this.page.window.sessionStorage;
  }
}

/** Refused once the keyboard's page has closed; see `guardLifetimeCalls`. */
const KEYBOARD_LIFETIME_CALLS: Record<
  LifetimeCalls<BrowserKeyboard, Keyboard>,
  true
> = {
  down: true,
  insertText: true,
  press: true,
  type: true,
  up: true,
};

/**
 * Browser-only analogue of pinned `server/input.ts` Keyboard. It deliberately
 * owns only synthetic event/input behavior in the current document; the
 * README's Limits name the common keys whose browser default it leaves out.
 */
class BrowserKeyboard {
  static {
    guardLifetimeCalls(
      BrowserKeyboard.prototype,
      KEYBOARD_LIFETIME_CALLS,
      "keyboard",
      (keyboard) => keyboard.page.lifetime
    );
  }

  private readonly pressedKeys = new Set<string>();
  private readonly pressedModifiers = new Set<string>();
  private readonly keydownState = new Map<
    string,
    { allowed: boolean; target: Element }
  >();

  constructor(private readonly page: PageImpl) {}

  modifierState(): string[] {
    return [...this.pressedModifiers];
  }

  // Pinned server/input.ts Keyboard.ensureModifiers, using our existing
  // key-state machine rather than inventing a second modifier implementation.
  async ensureModifiers(
    modifiers: readonly string[],
    deadline?: ActionDeadline
  ): Promise<void> {
    const desired = new Set(
      modifiers.map((key) => resolveKeyboardKey(key, this.page.window))
    );
    for (const key of ["Alt", "Control", "Meta", "Shift"]) {
      if (desired.has(key) === this.pressedModifiers.has(key)) continue;
      if (desired.has(key)) await this.down(key, deadline);
      else await this.up(key, deadline);
    }
  }

  async down(key: string, deadline?: ActionDeadline): Promise<void> {
    await this.downForTarget(key, deadline);
  }

  async up(key: string, deadline?: ActionDeadline): Promise<void> {
    await this.upForTarget(key, deadline);
  }

  async insertText(text: string, deadline?: ActionDeadline): Promise<void> {
    await this.start(deadline);
    await this.event(() =>
      this.page.insertKeyboardText(
        this.activeTarget(),
        text,
        "insertText",
        text
      )
    );
    this.landed(deadline);
  }

  async type(
    text: string,
    options: { delay?: number } = {},
    deadline?: ActionDeadline
  ): Promise<void> {
    const delay = options.delay || undefined;
    for (const character of text) {
      if (keyboardLayout.has(character))
        await this.press(character, { delay }, deadline);
      else {
        if (delay) await this.page.waitKeyboardDelay(delay, deadline);
        await this.insertText(character, deadline);
      }
    }
  }

  async press(
    key: string,
    options: { delay?: number } = {},
    deadline?: ActionDeadline
  ): Promise<void> {
    const tokens = splitKeyboardShortcut(key);
    const target = tokens.at(-1)!;
    const modifiers = tokens.slice(0, -1);
    // The pinned Keyboard leaves a key down when the progress aborts during
    // the delay, because the controlled browser owns the real key state.
    // Here these sets are the only key state, so an interrupted press
    // releases what it pressed instead of leaking a repeat or a stuck
    // modifier into later operations. Cleanup dispatches no keyup, keeping
    // the aborted press's event sequence identical to the pinned one.
    const held = new Set<string>();
    try {
      for (const modifier of modifiers) {
        held.add(modifier);
        await this.down(modifier, deadline);
      }
      held.add(target);
      await this.down(target, deadline);
      if (options.delay)
        await this.page.waitKeyboardDelay(options.delay, deadline);
      await this.up(target, deadline);
      held.delete(target);
      for (const modifier of modifiers.reverse()) {
        await this.up(modifier, deadline);
        held.delete(modifier);
      }
    } catch (error) {
      this.releaseKeys(held);
      throw error;
    }
  }

  private releaseKeys(keys: Iterable<string>): void {
    for (const key of keys) {
      const description = keyboardLayout.get(
        resolveKeyboardKey(key, this.page.window)
      );
      if (!description) continue;
      this.pressedKeys.delete(description.code);
      this.keydownState.delete(description.code);
      if (isModifier(description.key))
        this.pressedModifiers.delete(description.key);
    }
  }

  private async downForTarget(
    key: string,
    deadline?: ActionDeadline
  ): Promise<void> {
    await this.start(deadline);
    const description = this.descriptionFor(key);
    const repeat = this.pressedKeys.has(description.code);
    this.pressedKeys.add(description.code);
    if (isModifier(description.key)) this.pressedModifiers.add(description.key);
    // Pinned crInput.ts swallows the Escape keydown that cancels a drag;
    // Chromium delivers no other key during a drag, which keeps its state.
    if (description.code === "Escape" && (await this.page.cancelDrag()))
      return this.landed(deadline);
    if (this.page.dragging) return this.landed(deadline);

    const keyDown = await this.event(() => {
      const target = this.activeTarget();
      const allowed = this.page.dispatchKeyboardEvent(
        target,
        "keydown",
        description,
        this.pressedModifiers,
        repeat
      );
      return { target, allowed };
    });
    this.keydownState.set(description.code, keyDown);
    if (description.key === "Escape") {
      if (keyDown.allowed) await this.event(() => this.page.topLayer.escape());
      // Escape never counts as the user acting, and these only in WebKit.
    } else if (!isModifierOrLock(description.key) || isWebKit(this.page.window))
      this.page.topLayer.userActive();
    // Enter has text too, unless Control, Alt or Meta is held: Chromium then
    // sends no keypress and the key does nothing but follow a link.
    const dispatchKeyPress = keyDown.allowed && description.text.length > 0;
    if (
      keyDown.allowed &&
      description.key === "Enter" &&
      (await this.event(() =>
        this.page.followLink(
          this.activeTarget(),
          this.pressedModifiers,
          dispatchKeyPress
        )
      ))
    )
      return this.landed(deadline);
    const keyPressAllowed =
      keyDown.allowed &&
      (await this.event(() => {
        const allowed =
          dispatchKeyPress &&
          this.page.dispatchKeyboardEvent(
            this.activeTarget(),
            "keypress",
            description,
            this.pressedModifiers,
            repeat
          );
        this.page.applyKeydownDefault(
          this.activeTarget(),
          description,
          this.pressedModifiers
        );
        return allowed;
      }));
    if (keyPressAllowed && description.text && description.key !== "Enter")
      await this.event(() =>
        this.page.insertKeyboardText(
          this.activeTarget(),
          description.text,
          "insertText",
          description.text,
          undefined,
          true
        )
      );
    if (keyPressAllowed && description.key === "Enter")
      await this.event(() =>
        this.page.pressEnter(this.activeTarget(), this.pressedModifiers)
      );
    this.landed(deadline);
  }

  private async upForTarget(
    key: string,
    deadline?: ActionDeadline
  ): Promise<void> {
    await this.start(deadline);
    const description = this.descriptionFor(key);
    if (isModifier(description.key))
      this.pressedModifiers.delete(description.key);
    this.pressedKeys.delete(description.code);
    const keyDownState = this.keydownState.get(description.code);
    this.keydownState.delete(description.code);
    if (this.page.dragging) return this.landed(deadline);
    const keyUp = await this.event(() => {
      const target = this.activeTarget();
      const allowed = this.page.dispatchKeyboardEvent(
        target,
        "keyup",
        description,
        this.pressedModifiers
      );
      return { target, allowed };
    });
    // Only Space has a keyup default.
    if (
      description.code === "Space" &&
      keyUp.allowed &&
      keyDownState?.allowed &&
      keyUp.target === keyDownState.target
    )
      await this.event(() => {
        if (this.activeTarget() === keyDownState.target)
          this.page.applyKeyupDefault(
            keyDownState.target,
            description,
            this.pressedModifiers
          );
      });
    this.landed(deadline);
  }

  private activeTarget(): Element {
    return this.page.deepActiveElement();
  }

  private descriptionFor(key: string): KeyboardKeyDescription {
    const resolved = resolveKeyboardKey(key, this.page.window);
    let description = keyboardLayout.get(resolved);
    if (!description) throw new Error(`Unknown key: "${resolved}"`);
    if (this.pressedModifiers.has("Shift") && description.shifted)
      description = description.shifted;
    if (
      this.pressedModifiers.size > 1 ||
      (!this.pressedModifiers.has("Shift") && this.pressedModifiers.size === 1)
    )
      return { ...description, text: "" };
    return description;
  }

  /**
   * Begins one key or text input in the window's input task, checking the
   * deadline, abort and closure once. Pinned crInput.ts hands the input to
   * the browser at once, which then dispatches every event of it.
   */
  private async start(deadline?: ActionDeadline) {
    await inputTaskFor(this.page.window).start();
    this.page.assertInputDeadline(deadline);
  }

  /** One event of the current input, in the window's input task. */
  private event<T>(run: () => T): Promise<T> {
    return inputTaskFor(this.page.window).event(run);
  }

  /**
   * Pinned crInput.ts races each input against the deadline, which rejects
   * once it has passed, though the input has landed.
   */
  private landed(deadline?: ActionDeadline) {
    this.page.assertInputDeadline(deadline);
  }
}

function splitKeyboardShortcut(key: string): string[] {
  const tokens: string[] = [];
  let building = "";
  for (const character of key) {
    if (character === "+" && building) {
      tokens.push(building);
      building = "";
    } else {
      building += character;
    }
  }
  tokens.push(building);
  if (!tokens.length || tokens.some((token) => !token)) unknownKey(key);
  for (const modifier of tokens.slice(0, -1)) {
    const description = keyboardLayout.get(resolveKeyboardKey(modifier));
    if (!description || !isModifier(description.key)) unknownKey(key);
  }
  return tokens;
}

function resolveKeyboardKey(
  key: string,
  browserWindow?: Window & typeof globalThis
): string {
  if (key !== "ControlOrMeta") return key;
  return browserWindow && /Mac/.test(browserWindow.navigator.platform)
    ? "Meta"
    : "Control";
}

// ── Helpers ─────────────────────────────────────────────────────────

/**
 * An assertion's timeout as the pinned server reads it from the call
 * metadata (`timeout: tFloat`). The matcher has already applied `??` to the
 * configured timeout. `undefined` for a non-number, which the server rejects
 * before any check; pinned `Frame._expect` turns that error into a plain
 * mismatch with an empty call log.
 */
function expectationTimeout(timeout: unknown): number | undefined {
  if (timeout === undefined) return DEFAULT_EXPECT_TIMEOUT;
  if (timeout instanceof Number) return timeout.valueOf();
  return typeof timeout === "number" ? timeout : undefined;
}

/**
 * The first call log line of an assertion. Pinned `FrameDispatcher.expect`
 * names the timeout only when there is one: `0` means no deadline.
 */
function expectationTitleLine(title: string, timeout: number): string {
  return timeout ? `${title} with timeout ${timeout}ms` : title;
}

/**
 * Pinned `retryWithProgressAndBackoff` caps its backoff at a fifth of the
 * timeout, and keeps the whole backoff when there is no timeout.
 */
function expectationBackoff(timeout: number, retryIndex: number): number {
  const backoff =
    EXPECT_RETRY_BACKOFF[Math.min(retryIndex, EXPECT_RETRY_BACKOFF.length - 1)];
  return timeout ? Math.min(backoff, Math.max(1, timeout / 5)) : backoff;
}

/**
 * The options pinned `Frame.expect` passes to InjectedScript.expect: the
 * matcher options without the client-side timeout and signal, with an ARIA
 * template parsed once, before the call log names the locator. The compiled
 * parser is already part of this adapter's pinned artifact.
 */
function injectedExpectationOptions(
  expression: string,
  options: Record<string, unknown>
): LocatorExpectationOptions {
  const injectedOptions: LocatorExpectationOptions = Object.fromEntries(
    Object.entries(options).filter(
      ([key]) => key !== "timeout" && key !== "signal"
    )
  );
  if (
    expression === "to.match.aria" &&
    typeof injectedOptions.expectedValue === "string" &&
    injectedOptions.expectedValue
  )
    injectedOptions.expectedValue = parseAriaExpectation(
      injectedOptions.expectedValue
    );
  return injectedOptions;
}

function withAriaSnapshot(
  attempt: LocatorExpectationAttempt
): LocatorExpectationAttempt["received"] {
  const ariaSnapshot = attempt.ariaSnapshot?.();
  return ariaSnapshot
    ? { ...attempt.received, ariaSnapshot }
    : attempt.received;
}

function missingExpectationAttempt(
  expression: string,
  options: LocatorExpectationOptions
): LocatorExpectationAttempt {
  const isNot = !!options.isNot;

  if (expression === "to.have.count") {
    return {
      matches: options.expectedNumber === 0,
      received: { value: 0 },
      resolvedTo: elementCount(0),
      missing: false,
    };
  }

  if (expression.endsWith(".array")) {
    const expectedText = options.expectedText;
    return {
      matches: !Array.isArray(expectedText) || expectedText.length === 0,
      received: { value: [] },
      resolvedTo: elementCount(0),
      missing: false,
    };
  }

  if (
    (!isNot &&
      (expression === "to.be.hidden" || expression === "to.be.detached")) ||
    (isNot &&
      (expression === "to.be.visible" ||
        expression === "to.be.attached" ||
        expression === "to.be.in.viewport"))
  ) {
    return { matches: !isNot, missing: false };
  }

  return { matches: isNot, missing: true };
}

/**
 * Mirrors the line pinned frames.ts `_retryWithProgressIfNotConnected`
 * logs for the element an action targets. `matches` is every element a
 * non-strict selector resolved to.
 */
function resolvedElementLog(
  preview: string,
  matches: readonly Element[] | undefined
): string {
  return matches && matches.length > 1
    ? `  locator resolved to ${matches.length} elements. Proceeding with the first one: ${preview}`
    : `  locator resolved to ${preview}`;
}

function elementCount(count: number): string {
  return `${count} element${count === 1 ? "" : "s"}`;
}

type UnmatchedEnding = "timedOut" | "aborted" | { error: unknown };

/**
 * How pinned `Frame.expect` ends an assertion that did not match. A
 * timeout, a mid-wait abort and the page's closure alike report the last
 * check's received value and error, with the abort or the closed error only in
 * the call log. An error thrown before a check settles (an ARIA template that
 * does not parse, an invalid selector, a strict mode violation, an
 * InjectedScript error) becomes the assertion's error, with the call log so far
 * and no received value.
 */
function unmatchedExpectation<Received>(
  ending: UnmatchedEnding,
  isNot: boolean,
  signal: AbortSignal,
  log: string[],
  last?: { received?: Received; errorMessage?: string }
): {
  matches: boolean;
  received?: Received;
  timedOut?: boolean;
  errorMessage?: string;
  log: string[];
} {
  if (typeof ending === "object")
    return {
      matches: isNot,
      errorMessage: `Error: ${asError(ending.error).message}`,
      log: compressCallLog(log),
    };
  return {
    matches: isNot,
    received: last?.received,
    timedOut: ending === "timedOut" || undefined,
    errorMessage: last?.errorMessage,
    log: compressCallLog(
      ending === "aborted" ? [...log, interruptionLine(signal)] : log
    ),
  };
}

/**
 * Whether `toHaveURL` waits through pinned `waitForURL` (a URL predicate or
 * pattern) instead of `Frame.expect`.
 */
export function isURLPredicateExpectation(expected: unknown): boolean {
  return typeof expected === "function" || isURLPattern(expected);
}

/**
 * Mirrors the lines pinned server/frames.ts `Frame._expectInternal`
 * logs, nested under `waiting for`, for an attempt that did not settle the
 * assertion: what the locator resolved to, then the value it received unless
 * no element was found or the value is a list.
 */
function attemptLog(
  expression: string,
  attempt: LocatorExpectationAttempt
): string[] {
  const log = attempt.resolvedTo
    ? [`  locator resolved to ${attempt.resolvedTo}`]
    : [];
  const value = attempt.received?.value;
  if (attempt.missing || Array.isArray(value)) return log;
  // Pinned `renderUnexpectedValue` prints an ARIA snapshot's raw text.
  const rendered =
    expression === "to.match.aria" && value
      ? (value as { raw?: unknown }).raw
      : value;
  return [...log, `  unexpected value "${String(rendered)}"`];
}

/**
 * The pinned client rejects an expectation whose signal is already aborted
 * before it reaches the server, so the failure carries no call log and no
 * received value.
 */
function alreadyAbortedExpectationResult(
  isNot: boolean,
  signal: AbortSignal
): { matches: boolean; errorMessage: string } {
  return {
    matches: isNot,
    errorMessage: `Error: ${assertionAbortedMessage(signal.reason)}`,
  };
}

/** Mirrors pinned isomorphic/abortSignal.ts `assertionAbortedMessage`. */
function assertionAbortedMessage(reason: unknown): string {
  const detail =
    reason instanceof Error
      ? reason.message
      : reason === undefined || reason === null
        ? ""
        : String(reason);
  return "The assertion was aborted" + (detail ? `: ${detail}` : "");
}

/**
 * The call-log line of an assertion `signal` ended mid-wait: pinned
 * `Frame.expect` logs the closed error when the page closed, otherwise the
 * abort.
 */
function interruptionLine(signal: AbortSignal): string {
  return isTargetClosedError(signal.reason)
    ? signal.reason.reason
    : `operation was aborted: ${abortReason(signal)}`;
}

/**
 * Mirrors the reason pinned client/connection.ts sends with
 * `__abort__`. An aborted signal always has a reason: `abort()` without one
 * stores the browser's own `AbortError`.
 */
function abortReason(signal: AbortSignal): string {
  const reason: unknown = signal.reason;
  return reason instanceof Error ? reason.message : String(reason);
}

function waitForExpectationRetry(
  browserWindow: Window & typeof globalThis,
  delay: number,
  signal?: AbortSignal
): Promise<boolean> {
  const timers = timersFor(browserWindow);
  return new Promise((resolve) => {
    const finish = (completed: boolean) => {
      timers.clearTimeout(timeoutId);
      signal?.removeEventListener("abort", onAbort);
      resolve(completed);
    };
    const onAbort = () => finish(false);
    const timeoutId = timers.setTimeout(() => finish(true), delay);

    if (signal?.aborted) {
      finish(false);
      return;
    }
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function centerPoint(element: Element): ActionPoint {
  const rect = element.getBoundingClientRect();
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

function actionPoint(
  element: Element,
  position: ActionPoint | undefined,
  browserWindow: Window & typeof globalThis
): ActionPoint {
  if (!position) return centerPoint(element);
  const rect = element.getBoundingClientRect();
  const style = browserWindow.getComputedStyle(element);
  // Pinned ElementHandle._offsetPoint measures user positions from the
  // padding box, after the element's border.
  return {
    x: rect.left + parseFloat(style.borderLeftWidth) + position.x,
    y: rect.top + parseFloat(style.borderTopWidth) + position.y,
  };
}

function locatorBrand(value: unknown): LocatorBrandPayload | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  return (value as { [LOCATOR_BRAND]?: LocatorBrandPayload })[LOCATOR_BRAND];
}

/**
 * A screenshot `mask` entry's elements. Every `Page` of this package shares
 * the document, so a Locator of any of them masks; Playwright masks only a
 * Locator of the captured page.
 */
function maskTarget(value: unknown): (() => Element[]) | undefined {
  return locatorBrand(value)?.resolveElements;
}

function asError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

/**
 * Pinned crProtocolHelper.ts `exceptionToError` receives a thrown non-Error
 * value as its protocol description (the class name of an object, otherwise
 * `String(value)`), splits it at the first `:` into name and message with
 * `splitErrorMessage`, has no stack for it, and takes the name from the
 * value's own `name` property when the protocol preview shows one. A thrown
 * Error already is the error Playwright would rebuild from its name, message
 * and stack.
 */
function pageError(thrown: unknown): Error {
  if (thrown instanceof Error) return thrown;
  const description =
    thrown !== null && typeof thrown === "object"
      ? ((thrown as { constructor?: { name?: string } }).constructor?.name ??
        "Object")
      : String(thrown);
  const separator = description.indexOf(":");
  const error = new Error(
    separator !== -1 && separator + 2 <= description.length
      ? description.slice(separator + 2)
      : description
  );
  const named =
    thrown !== null &&
    typeof thrown === "object" &&
    Object.hasOwn(thrown, "name")
      ? (thrown as { name: unknown }).name
      : undefined;
  error.name =
    named !== undefined
      ? typeof named === "object" || typeof named === "function"
        ? "Error"
        : String(named)
      : separator !== -1
        ? description.slice(0, separator)
        : "";
  error.stack = "";
  return error;
}

/**
 * Pinned server/page.ts `ensureArrayLimit`: once an array exceeds `limit`,
 * drop the oldest tenth rather than trimming on every push. The pinned
 * function returns the spliced-off elements; nothing here reads that
 * return value, so this copy returns void.
 */
function ensureArrayLimit(array: unknown[], limit: number): void {
  if (array.length > limit) array.splice(0, limit / 10);
}

/** Shared by `pageErrors` and `consoleMessages`, whose `filter` is identical. */
function validateHistoryFilter(value: unknown): void {
  if (value === undefined || value === "all" || value === "since-navigation")
    return;
  throw new TypeError("filter: expected one of (all|since-navigation)");
}

function hasIndividualTransform(style: CSSStyleDeclaration): boolean {
  return (
    style.rotate !== "none" ||
    style.scale !== "none" ||
    style.translate !== "none"
  );
}

// A rotated box's visible bounding rectangle can have its center outside the element.
// Reconstruct the corners around the measured center so the transform origin cancels out.
function clippedTransformPoint(
  element: HTMLElement,
  rect: DOMRect,
  matrix: DOMMatrixReadOnly,
  width: number,
  height: number
): ActionPoint | undefined {
  // A reflection can change the visible corners without changing the bounds.
  const browserWindow = element.ownerDocument.defaultView;
  if (!browserWindow) return undefined;
  for (
    let ancestor = flatTreeParent(element);
    ancestor;
    ancestor = flatTreeParent(ancestor)
  ) {
    const style = browserWindow.getComputedStyle(ancestor);
    if (style.transform !== "none" || hasIndividualTransform(style))
      return undefined;
  }
  const x = rect.left + rect.width / 2;
  const y = rect.top + rect.height / 2;
  const w = element.offsetWidth / 2;
  const h = element.offsetHeight / 2;
  let points = [
    [-w, -h],
    [w, -h],
    [w, h],
    [-w, h],
  ].map(([dx, dy]) => ({
    x: x + matrix.a * dx + matrix.c * dy,
    y: y + matrix.b * dx + matrix.d * dy,
  }));
  // Allow a pixel because offset dimensions are rounded.
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  if (
    Math.abs(Math.min(...xs) - rect.left) > 1 ||
    Math.abs(Math.max(...xs) - rect.right) > 1 ||
    Math.abs(Math.min(...ys) - rect.top) > 1 ||
    Math.abs(Math.max(...ys) - rect.bottom) > 1
  )
    return undefined;
  // Mirror pinned dom.ts _clickablePoint because the browser exposes no protocol content quads here.
  for (const [axis, edge, sign] of [
    ["x", 0, 1],
    ["x", width, -1],
    ["y", 0, 1],
    ["y", height, -1],
  ] as const) {
    const input = points;
    points = [];
    for (let i = 0; i < input.length; i++) {
      const a = input[i];
      const b = input[(i + 1) % input.length];
      const inside = sign * (a[axis] - edge) >= 0;
      if (inside) points.push(a);
      if (inside !== sign * (b[axis] - edge) >= 0) {
        const t = (edge - a[axis]) / (b[axis] - a[axis]);
        points.push({ x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) });
      }
    }
  }
  let area = 0;
  const center = { x: 0, y: 0 };
  for (let i = 0; i < points.length; i++) {
    const a = points[i],
      b = points[(i + 1) % points.length];
    area += (a.x * b.y - b.x * a.y) / 2;
    center.x += a.x / points.length;
    center.y += a.y / points.length;
  }
  return Math.abs(area) > 0.99 ? center : undefined;
}

function missingActionState(state: ActionState) {
  return new Error(
    state === "non-inert" ? "element is inert" : `Element is not ${state}`
  );
}

function isRetryableActionError(error: unknown): boolean {
  const message = asError(error).message;
  return (
    message.startsWith("No elements found for locator") ||
    message === "Element is not connected" ||
    message === "element is inert" ||
    message.startsWith("Element is not ") ||
    message === "Element is outside of the viewport" ||
    message.startsWith("Element does not receive pointer events")
  );
}

/**
 * Options of `addScriptTag` and `addStyleTag`. The pinned client reads `path`
 * from disk into `content` before the call leaves the process, which this
 * runtime cannot do; every other shape reaches the pinned server check for a
 * `url` or `content` property unexamined, including a non-object argument.
 */
function assertAddTagOptions<T extends AddScriptTagOptions>(
  method: string,
  options: T
): T {
  if (options?.path !== undefined)
    throw new Error(
      `${method}: the \`path\` option is not supported; pass \`url\` or \`content\`.`
    );
  if (!options?.url && !options?.content)
    throw new Error(
      "Provide an object with a `url`, `path` or `content` property"
    );
  return options;
}

/** Returns the normalized `delay`, unwrapped like the pointer options. */
function assertPageActionOptions(
  method: string,
  options: Record<string, unknown> | undefined,
  supported: string[] = []
): number | undefined {
  if (!options) return undefined;
  const unsupported = Object.keys(options).filter(
    (key) =>
      options[key] !== undefined &&
      key !== "signal" &&
      key !== "timeout" &&
      !supported.includes(key)
  );
  if (unsupported.length > 0)
    throw new Error(
      `${method}(): unsupported options: ${unsupported.join(", ")}. ` +
        `Unsupported Playwright option(s) are not supported by the single-document adapter.`
    );
  validateSignal(method, options.signal);
  if (supported.includes("noWaitAfter"))
    validateNoWaitAfter(method, options.noWaitAfter);
  const delay = supported.includes("delay")
    ? validateDelay(options.delay)
    : undefined;
  if (
    supported.includes("strict") &&
    options.strict !== undefined &&
    typeof options.strict !== "boolean"
  )
    throw new TypeError(`${method} strict must be a boolean`);
  return delay;
}

type PageDispatchEventOptions = PageActionOptions & { strict?: boolean };

function assertPageDispatchEventOptions(
  options: PageDispatchEventOptions | undefined
): void {
  assertPageActionOptions("dispatchEvent", options, ["strict"]);
  if (options?.strict !== undefined && typeof options.strict !== "boolean")
    throw new TypeError("dispatchEvent strict must be a boolean");
}

function assertPointerActionOptions(
  method: string,
  options: (PointerActionOptions & DragAndDropOptions) | undefined
): PointerActionOptions & DragAndDropOptions {
  const drags = method === "dragAndDrop" || method === "dragTo";
  const supported = [
    "signal",
    "noWaitAfter",
    drags ? "sourcePosition" : "position",
    "trial",
    "force",
    "scroll",
    "strict",
  ];
  if (drags) supported.push("targetPosition", "steps");
  if (method === "click" || method === "dblclick")
    supported.push("button", "delay", "modifiers", "steps");
  if (method === "click") supported.push("clickCount");
  if (method === "hover" || method === "tap") supported.push("modifiers");
  if (!options) return {};
  options = { ...options };
  // Pinned tBoolean/tFloat/tInt unwrap primitive objects without mutating
  // the caller's options. Enum values deliberately are not coerced.
  for (const key of ["trial", "force", "strict"] as const) {
    const value: unknown = options[key];
    if (value instanceof Boolean) options[key] = value.valueOf();
  }
  for (const key of ["delay", "clickCount", "steps"] as const) {
    const value: unknown = options[key];
    if (value instanceof Number) options[key] = value.valueOf();
  }
  const unsupported = Object.keys(options).filter(
    (key) =>
      options[key as keyof typeof options] !== undefined &&
      key !== "timeout" &&
      !supported.includes(key)
  );
  if (unsupported.length)
    throw new Error(
      `${method}(): unsupported Playwright option(s): ${unsupported.join(", ")}`
    );
  assertPageActionOptions(method, options, supported);
  for (const key of ["trial", "force", "strict"] as const)
    if (options[key] !== undefined && typeof options[key] !== "boolean")
      throw new TypeError(`${method} ${key} must be a boolean`);
  if (
    options.button !== undefined &&
    !["left", "middle", "right"].includes(options.button)
  )
    throw new TypeError("button: expected one of (left|right|middle)");
  if (
    options.scroll !== undefined &&
    !["auto", "none"].includes(options.scroll)
  )
    throw new TypeError("scroll: expected one of (auto|none)");
  for (const key of ["delay", "clickCount", "steps"] as const)
    if (
      options[key] !== undefined &&
      (typeof options[key] !== "number" || !Number.isFinite(options[key]))
    )
      throw new TypeError(`${key}: expected number`);
  for (const key of ["clickCount", "steps"] as const)
    if (options[key] !== undefined && !Number.isInteger(options[key]))
      throw new TypeError(
        `${key}: expected integer, got float ${options[key]}`
      );
  if (
    options.modifiers !== undefined &&
    (!Array.isArray(options.modifiers) ||
      options.modifiers.some(
        (value) =>
          !["Alt", "Control", "ControlOrMeta", "Meta", "Shift"].includes(value)
      ))
  )
    throw new TypeError("modifiers: expected an array of keyboard modifiers");
  for (const key of ["position", "sourcePosition", "targetPosition"] as const) {
    const position = options[key];
    if (
      position !== undefined &&
      (!position ||
        typeof position.x !== "number" ||
        !Number.isFinite(position.x) ||
        typeof position.y !== "number" ||
        !Number.isFinite(position.y))
    )
      throw new TypeError(`${method} ${key} must have finite x and y numbers`);
  }
  return options;
}

function validatedAriaSnapshotOptions(
  options: AriaSnapshotOptions
): AriaSnapshotOptions {
  validateSignal("ARIA snapshot", options.signal);
  if (
    options.mode !== undefined &&
    options.mode !== "default" &&
    options.mode !== "ai"
  )
    throw new Error("mode: expected one of (ai|default)");
  return {
    ...options,
    depth:
      options.depth === undefined
        ? undefined
        : validateInteger(options.depth, "depth"),
    boxes: validateBoolean(options.boxes, "boxes"),
  };
}

function assertQueryOptions(
  options: SelectorQueryOptions | undefined,
  allowed: readonly (keyof SelectorQueryOptions)[]
) {
  if (!options) return;
  for (const key of Object.keys(options)) {
    // An undefined signal reads as absent, also where signal is unsupported.
    if (key === "signal" && options.signal === undefined) continue;
    if (!(allowed as readonly string[]).includes(key))
      throw new Error(`Unsupported query option: ${key}`);
  }
  validateSignal("Query", options.signal);
}

function assertDollarOptions(options: Pick<SelectorQueryOptions, "strict">) {
  for (const key of Object.keys(options)) {
    if (key !== "strict") throw new Error(`Unsupported query option: ${key}`);
  }
}

/**
 * Pinned client/frame.ts `waitForSelector` rejects the legacy `visibility` and
 * `waitFor` options, tolerating `waitFor: 'visible'`, before its protocol
 * call, whose validation then drops both keys. Pinned client/elementHandle.ts
 * has no such check, so the ElementHandle form rejects both keys as it rejects
 * any other unknown option.
 */
function withoutLegacyWaitForSelectorOptions(
  options: WaitForSelectorOptions
): WaitForSelectorOptions {
  const { visibility, waitFor, ...rest } = options as WaitForSelectorOptions & {
    visibility?: unknown;
    waitFor?: unknown;
  };
  if (visibility)
    throw new Error(
      "page.waitForSelector: options.visibility is not supported, did you mean options.state?"
    );
  if (waitFor && waitFor !== "visible")
    throw new Error(
      "page.waitForSelector: options.waitFor is not supported, did you mean options.state?"
    );
  return rest;
}

function assertWaitForSelectorOptions(
  options: WaitForSelectorOptions,
  apiName: string
) {
  for (const key of Object.keys(options)) {
    if (
      key !== "signal" &&
      key !== "state" &&
      key !== "timeout" &&
      key !== "strict"
    )
      throw new Error(`Unsupported waitForSelector option: ${key}`);
  }
  validateSignal("waitForSelector", options.signal);
  if (options.strict !== undefined && typeof options.strict !== "boolean")
    throw new TypeError("waitForSelector strict must be a boolean");
  if (
    options.state !== undefined &&
    !["attached", "detached", "visible", "hidden"].includes(options.state)
  )
    // Pinned protocol validator: `state` is `tEnum` in WaitForSelectorParams.
    throw new Error(
      `${apiName}: state: expected one of (attached|detached|visible|hidden)`
    );
}

function assertElementHandleStateOptions(
  state: string,
  options: { signal?: unknown; timeout?: number }
) {
  if (
    ![
      "visible",
      "hidden",
      "stable",
      "enabled",
      "disabled",
      "editable",
    ].includes(state)
  )
    throw new Error(`Unsupported element state: ${state}`);
  for (const key of Object.keys(options)) {
    if (key !== "signal" && key !== "timeout")
      throw new Error(`Unsupported waitForElementState option: ${key}`);
  }
  validateSignal("waitForElementState", options.signal);
}

/**
 * Pinned client/frame.ts `verifyLoadState`: accepts the four lifecycle
 * events, keeps the `networkidle0` alias, and rejects anything else with the
 * client's wording before the navigation is requested.
 */
function verifyLoadState(name: string, waitUntil: string): string {
  if (waitUntil === "networkidle0") waitUntil = "networkidle";
  if (
    !["load", "domcontentloaded", "networkidle", "commit"].includes(waitUntil)
  )
    throw new Error(
      `${name}: expected one of (load|domcontentloaded|networkidle|commit)`
    );
  return waitUntil;
}

/** Pinned URL matching for the forms usable without a configured baseURL. */
function titleMatches(
  title: string,
  match: string | RegExp | URLMatch,
  ignoreCase?: boolean
): boolean {
  if (typeof match === "string") {
    const normalizedTitle = normalizeWhiteSpace(title);
    const expected = normalizeWhiteSpace(match);
    return ignoreCase
      ? normalizedTitle.toLocaleLowerCase() === expected.toLocaleLowerCase()
      : normalizedTitle === expected;
  }
  if (isRegExp(match)) return regExpMatches(match, title, ignoreCase);
  throw new Error(
    "expected value must be a string or regular expression\n" +
      `Expected has type: ${typeof match}\n` +
      `Expected has value: ${String(match)}`
  );
}

function normalizeWhiteSpace(text: string): string {
  return text
    .replace(/[\u200b\u00ad]/g, "")
    .trim()
    .replace(/\s+/g, " ");
}

function regExpMatches(
  expression: RegExp,
  value: string,
  ignoreCase?: boolean
): boolean {
  const flags = new Set(expression.flags);
  if (ignoreCase === false) flags.delete("i");
  if (ignoreCase === true) flags.add("i");
  return new RegExp(expression.source, [...flags].join("")).test(value);
}

/**
 * Pinned `ExpectedTextMatcher` compares a string with the whole URL, where
 * `urlMatches` reads it as a glob pattern.
 */
function expectedURLMatches(
  url: string,
  match: URLMatch,
  ignoreCase?: boolean
): boolean {
  if (isRegExp(match)) return regExpMatches(match, url, ignoreCase);
  if (ignoreCase) url = url.toLocaleLowerCase();
  if (typeof match === "string")
    return url === (ignoreCase ? match.toLocaleLowerCase() : match);
  return urlMatches(url, match);
}

function urlMatches(url: string, match: URLMatch): boolean {
  if (match === "") return true;
  if (typeof match === "string")
    return new RegExp(resolveGlobToRegexPattern(undefined, match)).test(url);
  if (isRegExp(match)) return regExpMatches(match, url);
  if (isURLPattern(match)) return match.test(url);
  if (typeof match === "function") return match(new URL(url));
  throw new Error(
    "url parameter should be string, RegExp, URLPattern or function"
  );
}

type URLPatternMatch = Exclude<
  URLMatch,
  string | RegExp | ((url: URL) => boolean)
>;

function isURLPattern(value: unknown): value is URLPatternMatch {
  const constructor = (
    globalThis as {
      URLPattern?: new (...args: unknown[]) => object;
    }
  ).URLPattern;
  return typeof constructor === "function" && value instanceof constructor;
}

function isRegExp(value: unknown): value is RegExp {
  return (
    value instanceof RegExp ||
    Object.prototype.toString.call(value) === "[object RegExp]"
  );
}

/** Pinned packages/isomorphic/urlMatch.ts glob grammar. */
function globToRegexPattern(glob: string): string {
  const tokens = ["^"];
  const escaped = new Set([
    "$",
    "^",
    "+",
    ".",
    "*",
    "(",
    ")",
    "|",
    "\\",
    "?",
    "{",
    "}",
    "[",
    "]",
  ]);
  let inGroup = false;

  for (let index = 0; index < glob.length; ++index) {
    const character = glob[index];
    if (character === "\\" && index + 1 < glob.length) {
      const next = glob[++index];
      tokens.push(escaped.has(next) ? `\\${next}` : next);
      continue;
    }
    if (character === "*") {
      const before = glob[index - 1];
      let count = 1;
      while (glob[index + 1] === "*") {
        count++;
        index++;
      }
      if (count > 1) {
        const after = glob[index + 1];
        if (after === "/") {
          tokens.push(before === "/" ? "((.+/)|)" : "(.*/)");
          index++;
        } else {
          tokens.push("(.*)");
        }
      } else {
        tokens.push("([^/]*)");
      }
      continue;
    }
    switch (character) {
      case "{":
        if (inGroup)
          throw new Error(
            `Invalid glob pattern ${JSON.stringify(glob)}: nested '{' is not supported`
          );
        inGroup = true;
        tokens.push("(");
        break;
      case "}":
        if (!inGroup)
          throw new Error(
            `Invalid glob pattern ${JSON.stringify(glob)}: unmatched '}'`
          );
        inGroup = false;
        tokens.push(")");
        break;
      case ",":
        tokens.push(inGroup ? "|" : "\\,");
        break;
      default:
        tokens.push(escaped.has(character) ? `\\${character}` : character);
    }
  }
  if (inGroup)
    throw new Error(
      `Invalid glob pattern ${JSON.stringify(glob)}: unmatched '{'`
    );
  tokens.push("$");
  return tokens.join("");
}

function resolveGlobToRegexPattern(
  baseURL: string | undefined,
  glob: string
): string {
  return globToRegexPattern(resolveGlobBase(baseURL, glob));
}

/** Pinned absolute-URL normalization before glob compilation. */
function resolveGlobBase(baseURL: string | undefined, match: string): string {
  if (match.startsWith("*")) return match;

  const tokenMap = new Map<string, string>();
  const mapToken = (original: string, replacement: string) => {
    if (original.length === 0) return "";
    tokenMap.set(replacement, original);
    return replacement;
  };

  match = match.replaceAll(/\\\\\?/g, "?");
  if (
    ["about:", "data:", "chrome:", "edge:", "file:"].some((scheme) =>
      match.startsWith(scheme)
    )
  )
    return match;

  const relativePath = match
    .split("/")
    .map((token, index) => {
      if (token === "." || token === ".." || token === "") return token;
      if (index === 0 && token.endsWith(":")) {
        if (token.includes("*") || token.includes("{"))
          return mapToken(token, "http:");
        return token;
      }
      if (!/[*?{}\\]/.test(token)) return token;
      const questionIndex = token.indexOf("?");
      if (questionIndex === -1) return mapToken(token, `$_${index}_$`);
      const prefix = mapToken(
        token.substring(0, questionIndex),
        `$_${index}_$`
      );
      const suffix = mapToken(token.substring(questionIndex), `?$_${index}_$`);
      return prefix + suffix;
    })
    .join("/");

  const resolvedURL = resolveBaseURL(baseURL, relativePath);
  let resolved = resolvedURL.resolved;
  for (const [token, original] of tokenMap) {
    const normalize = resolvedURL.caseInsensitivePart?.includes(token);
    resolved = resolved.replace(token, () =>
      normalize ? original.toLowerCase() : original
    );
  }
  return resolved;
}

export function resolveBaseURL(
  baseURL: string | undefined,
  givenURL: string
): {
  resolved: string;
  caseInsensitivePart?: string;
} {
  try {
    const url = new URL(givenURL, baseURL);
    return { resolved: url.toString(), caseInsensitivePart: url.origin };
  } catch {
    return { resolved: givenURL };
  }
}

function isRetryableQueryError(error: unknown): boolean {
  const message = asError(error).message;
  return (
    message.startsWith("No elements found for locator") ||
    message === "Element is not connected"
  );
}

/**
 * Mirrors the pinned client's convertSelectOptionValues, which lets the first
 * entry decide whether the list is read as plain values/labels, followed by the
 * FrameSelectOptionParams protocol validation of every entry.
 */
function selectOptionValues(
  values: SelectOptionValues,
  evaluation: Evaluation
): (Node | { valueOrLabel: string } | SelectOptionValue)[] {
  if (values === null) return [];
  const list = Array.isArray(values) ? values : [values];
  list.forEach((value, index) => {
    if (value === null)
      throw new Error(`options[${index}]: expected object, got null`);
  });
  if (list[0] instanceof AdapterElementHandle)
    return (list as AdapterElementHandle[]).map((value) =>
      value.valueForEvaluation(evaluation)
    );
  if (typeof list[0] === "string" || list[0] instanceof String)
    return list.map((value, index) => ({
      valueOrLabel: validateString(value, `options[${index}].valueOrLabel`),
    }));
  return list.map((value, index) =>
    validateSelectOptionValue(value, `options[${index}]`)
  );
}

function validateSelectOptionValue(
  value: unknown,
  name: string
): {
  valueOrLabel?: string;
} & SelectOptionValue {
  if (typeof value !== "object")
    throw new Error(`${name}: expected object, got ${typeof value}`);
  const source = value as Record<string, unknown>;
  const option: { valueOrLabel?: string } & SelectOptionValue = {};
  for (const key of ["valueOrLabel", "value", "label"] as const)
    if (source[key] !== undefined)
      option[key] = validateString(source[key], `${name}.${key}`);
  if (source.index !== undefined)
    option.index = validateInteger(source.index, `${name}.index`);
  return option;
}

function formatLocator(selector: string): string {
  return `locator('${selector.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}')`;
}

/**
 * The call log line naming what a query waited for. A handle already holds its
 * element, so pinned ElementHandle diagnostics name no locator to wait for.
 */
function queryCallLog(selector: string | Element): string {
  if (typeof selector !== "string") return "";
  return `\nCall log:\n  - waiting for ${formatLocator(selector)}`;
}

/**
 * Pinned Playwright reports an InjectedScript fill rejection through the
 * calling member and the action's call log, not as the bare injected message:
 * `page.fill: Error: Element is not an <input>, <textarea> or [contenteditable]
 * element` followed by `Call log:`. `label` carries the Page form the way
 * performPointerAction derives its prefix.
 */
function injectedFillError(
  error: Error,
  selector: string | Element,
  label: string,
  apiMethod: "fill" | "clear",
  force: boolean
): Error {
  const prefix = label.startsWith("page.fill(")
    ? "page.fill"
    : label.startsWith("elementHandle.")
      ? label
      : `locator.${apiMethod}`;
  const waitingFor =
    typeof selector === "string"
      ? `\n  - waiting for ${formatLocator(selector)}`
      : "";
  return new Error(
    `${prefix}: Error: ${error.message}\nCall log:${waitingFor}\n  - attempting fill action` +
      // Pinned dom.ts logs the state wait only when the action is not forced.
      (force
        ? ""
        : "\n    - waiting for element to be visible, enabled and editable"),
    { cause: error }
  );
}

function presentOriginalXPath(error: unknown, selector: string): Error {
  const source = asError(error);
  if (source instanceof ValidationError || !selector.startsWith("//"))
    return source;
  // The browser evaluates implicit XPath as a relative expression in some
  // engines. Playwright reports the caller's expression, with embedded quotes
  // escaped as they appear in its selector diagnostics.
  const originalXPath = selector.replaceAll("'", "\\'");
  const rewritten = source.message
    .replaceAll(`.${selector}`, originalXPath)
    .replaceAll(selector, originalXPath);
  if (rewritten === source.message) return source;
  return new Error(rewritten, { cause: source });
}

/**
 * The error a wait ends with when `signal` aborts: an `AbortError` for the
 * caller's own signal, or the closed error when the page closed, which the
 * page's lifetime guard reports under the member's API name.
 */
function actionAborted(signal: AbortSignal, inFlight: boolean): Error {
  if (isTargetClosedError(signal.reason))
    return new TargetClosedError(signal.reason.reason);
  const reason = abortReason(signal);
  const error = new Error(
    inFlight
      ? `${reason}\nCall log:\n  - operation was aborted: ${reason}`
      : "The operation was aborted",
    { cause: signal.reason }
  );
  error.name = "AbortError";
  return error;
}

export async function withAbortPrefix<T>(
  apiName: string,
  run: () => Promise<T>
): Promise<T> {
  try {
    return await run();
  } catch (error) {
    throw prefixApiError(error, apiName);
  }
}

function unknownKey(value: string): never {
  throw new Error(`Unknown key: "${value}"`);
}

function isModifier(key: string): boolean {
  return (
    key === "Alt" || key === "Control" || key === "Meta" || key === "Shift"
  );
}

function isModifierOrLock(key: string): boolean {
  return (
    isModifier(key) ||
    key === "AltGraph" ||
    key === "CapsLock" ||
    key === "NumLock" ||
    key === "ScrollLock"
  );
}

function isTextInput(
  element: Element,
  browserWindow: Window & typeof globalThis
): element is HTMLInputElement {
  return element instanceof browserWindow.HTMLInputElement;
}

// Playwright writes an input's value from an isolated world, where a value
// accessor the page defines on the element (React's value tracker) is
// invisible. Writing through the platform accessor keeps such an accessor
// from recording the value, so the page sees the following input event as a
// change.
function nativeInputValue(
  browserWindow: Window & typeof globalThis
): PropertyDescriptor {
  return Object.getOwnPropertyDescriptor(
    browserWindow.HTMLInputElement.prototype,
    "value"
  )!;
}

function setNativeInputValue(
  element: HTMLInputElement,
  value: string,
  browserWindow: Window & typeof globalThis
) {
  nativeInputValue(browserWindow).set!.call(element, value);
}

// The input types whose value the pinned InjectedScript.fill assigns itself
// (`kInputTypesToSetValue`); it types into every other fillable input.
const injectedSetValueInputTypes = new Set([
  "color",
  "date",
  "time",
  "datetime-local",
  "month",
  "range",
  "week",
]);

/**
 * Runs `run` so that the pinned InjectedScript's own `input.value = …`
 * reaches the platform accessor, as it does from Playwright's isolated world,
 * while every other access keeps the page's own accessor. Only input types
 * InjectedScript assigns are affected.
 *
 * The input is focused first, where InjectedScript would focus it, so a focus
 * handler writes through the page's accessor; InjectedScript's own focus is
 * then a no-op. The accessor is set aside for the next write only, and is back
 * before InjectedScript dispatches `input` and `change`.
 */
function withNativeValueAssignment<T>(
  element: Element | null,
  browserWindow: Window & typeof globalThis,
  run: () => T
): T {
  if (
    !element ||
    !isTextInput(element, browserWindow) ||
    !injectedSetValueInputTypes.has(element.type.toLowerCase())
  )
    return run();
  element.focus();
  const own = Object.getOwnPropertyDescriptor(element, "value");
  if (!own?.configurable) return run();
  const native = nativeInputValue(browserWindow);
  let restored = false;
  const restore = () => {
    if (restored) return;
    restored = true;
    // Page code may have made the accessor non-configurable meanwhile.
    if (Object.getOwnPropertyDescriptor(element, "value")?.configurable ?? true)
      Object.defineProperty(element, "value", own);
  };
  Object.defineProperty(element, "value", {
    configurable: true,
    enumerable: own.enumerable,
    get(this: HTMLInputElement) {
      return (own.get ?? native.get)!.call(this);
    },
    set(this: HTMLInputElement, next: string) {
      restore();
      native.set!.call(this, next);
    },
  });
  try {
    return run();
  } finally {
    restore();
  }
}

function isNumberInput(
  element: Element,
  browserWindow: Window & typeof globalThis
): element is HTMLInputElement {
  return (
    isTextInput(element, browserWindow) &&
    element.type.toLowerCase() === "number"
  );
}

function isSelectionCapableInput(
  element: Element,
  browserWindow: Window & typeof globalThis
): element is HTMLInputElement {
  return (
    isTextInput(element, browserWindow) &&
    ["password", "search", "tel", "text", "url"].includes(
      element.type.toLowerCase()
    )
  );
}

function isFillableInputWithoutSelection(
  element: Element,
  browserWindow: Window & typeof globalThis
): element is HTMLInputElement {
  return (
    isTextInput(element, browserWindow) &&
    !isSelectionCapableInput(element, browserWindow)
  );
}

function isHtmlButton(
  element: Element,
  browserWindow: Window & typeof globalThis
): element is HTMLButtonElement {
  return element instanceof browserWindow.HTMLButtonElement;
}

/**
 * Input types Chromium activates with a click on Enter and Space, like a
 * button (its KeyboardClickableInputTypeView).
 */
function isKeyboardClickableInput(
  element: Element,
  browserWindow: Window & typeof globalThis
): element is HTMLInputElement {
  return (
    element instanceof browserWindow.HTMLInputElement &&
    ["button", "color", "file", "image", "reset", "submit"].includes(
      element.type.toLowerCase()
    )
  );
}

function isTextArea(
  element: Element,
  browserWindow: Window & typeof globalThis
): element is HTMLTextAreaElement {
  return element instanceof browserWindow.HTMLTextAreaElement;
}

function isContentEditable(element: Element): element is HTMLElement {
  return (element as HTMLElement).isContentEditable;
}

function isEditableElement(
  element: Element,
  browserWindow: Window & typeof globalThis
): boolean {
  if (isContentEditable(element)) return true;
  if (isTextInput(element, browserWindow) || isTextArea(element, browserWindow))
    return !element.disabled && !element.readOnly;
  return false;
}

/**
 * Whether an editable element inserts text. Among inputs, only the types
 * Chromium edits as a text field do (HTMLInputElement::IsTextField); a file,
 * checkbox, date or color input keeps its value.
 */
function takesTypedText(
  element: Element,
  browserWindow: Window & typeof globalThis
): boolean {
  if (!isTextInput(element, browserWindow)) return true;
  return [
    "email",
    "number",
    "password",
    "search",
    "tel",
    "text",
    "url",
  ].includes(element.type.toLowerCase());
}

/** Whether a click on `element` opens and closes its `<details>`. */
function isDetailsSummary(element: Element): boolean {
  const { parentElement: details } = element;
  return (
    element.localName === "summary" &&
    details?.localName === "details" &&
    details.querySelector(":scope > summary") === element
  );
}

function isSpaceActivatable(
  element: Element,
  browserWindow: Window & typeof globalThis
): boolean {
  if (isDetailsSummary(element)) return true;
  if (element instanceof browserWindow.HTMLButtonElement) return true;
  if (isKeyboardClickableInput(element, browserWindow)) return true;
  if (!(element instanceof browserWindow.HTMLInputElement)) return false;
  return ["checkbox", "radio"].includes(element.type.toLowerCase());
}
