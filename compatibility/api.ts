import type {
  expect,
  Keyboard,
  Locator,
  Mouse,
  Page,
  Selectors,
  Touchscreen,
} from "@playwright/test";

export type CompatibilityStatus =
  "implemented" | "planned" | "undecided" | "out-of-scope";

/**
 * API compatibility within the README limits, not test coverage.
 * Full means no known method-specific gap; partial requires a consumer-facing
 * explanation of missing options, return semantics, or behavior. Runtime-wide
 * constraints do not downgrade APIs. Review pinned signatures, runtime behavior,
 * and reviewed test evidence before upgrading a claim; a passing test is not
 * proof of the whole API. Planned and undecided both mean not implemented.
 */
export type CompatibilityEntry = { readonly limitations?: string } & (
  | { readonly status: "implemented"; readonly apiCompatibility: "full" }
  | {
      readonly status: "implemented";
      readonly apiCompatibility: "partial";
      readonly limitations: string;
    }
  | { readonly status: Exclude<CompatibilityStatus, "implemented"> }
);

type Ledger<T> = Readonly<Record<keyof T, CompatibilityEntry>>;

const implemented = (limitations?: string): CompatibilityEntry => ({
  status: "implemented",
  apiCompatibility: "full",
  ...(limitations ? { limitations } : {}),
});
const partial = (limitations: string): CompatibilityEntry => ({
  status: "implemented",
  apiCompatibility: "partial",
  limitations,
});
const planned = (limitations?: string): CompatibilityEntry => ({
  status: "planned",
  ...(limitations ? { limitations } : {}),
});
const undecided = (): CompatibilityEntry => ({ status: "undecided" });
const outOfScope = (limitations: string): CompatibilityEntry => ({
  status: "out-of-scope",
  limitations,
});

/*
 * Everything below is human judgment over the pinned Playwright public API.
 * This resource is typechecked and consumed directly by test tooling, but is
 * never imported by the browser runtime.
 */

/** One member-level difference: what this package does and what Playwright does. */
export type MemberDifference = {
  readonly member: string;
  readonly lite: string;
  readonly playwright: string;
};

/**
 * One `### ` section describing a returned object; see the README template.
 * Omitted fields render nothing.
 */
export type ObjectSection = {
  readonly name: string;
  readonly reported?: string;
  readonly notReported?: string;
  readonly covers?: string;
  readonly notAvailable?: string;
  readonly members?: readonly MemberDifference[];
  readonly differences?: readonly string[];
  readonly edgeCases?: readonly string[];
};

/** One row of the README Events table. */
export type EventRow = {
  readonly events: readonly string[];
  readonly firesFor: string;
  readonly differences: string;
};

const elementHandleNote =
  "Returned `ElementHandle` methods and options differ; see [ElementHandle and JSHandle](#elementhandle-and-jshandle).";
const emptyingNote =
  "Emptying a text field sends no `Delete` keydown and keyup; Playwright presses the key.";
const longTextNote =
  "A text of more than 100 lines reaches a `<textarea>` in one `input` event, whose `data` is its last character; Chromium and WebKit would freeze the page while they insert it line by line.";
const enterNote =
  "Playwright fires `change` on Enter in a text field, before the form is submitted; here it fires once the field loses focus, except in WebKit.";
const keysNote =
  "Some keys only send their events, such as Backspace, Delete, Tab and the arrow keys; see [Limits](#limits).";
const typingNote =
  "Typing into a date or time field, or outside WebKit into a `<select>`, only sends the events; see [Limits](#limits).";
const byValueNote =
  "Uses the pinned Playwright by-value argument and result serializers, and rejects a result nested deeper than Chromium's DevTools protocol accepts (298 serialized levels) in every browser, as Playwright does on Chromium. A function runs as the function it is, where Playwright evaluates its source in the page, so it needs no `eval`, which a Content Security Policy may forbid, and keeps its closure and its strict mode, where Playwright's copy is sloppy-mode code unless its body says otherwise; a string expression is evaluated as in Playwright. A function whose source does not re-parse, such as a bound or native function, runs, where Playwright rejects it as not well-serializable.";
const handlePreviewNote =
  "The returned handle previews differently; see [ElementHandle and JSHandle](#elementhandle-and-jshandle).";
const listenerNote =
  "Fires only the [supported events](#events); other names never fire.";
const removalNote =
  "Only the [supported events](#events) ever fire; other names are accepted.";
const waitForEventNote =
  "Resolves only for the [supported events](#events); other names time out, or reject when the page closes.";
const networkObservationNote =
  "`fetch()` and `XMLHttpRequest` calls of the current document only; see [Request and Response](#request-and-response).";
const exposeFunctionNote =
  "`dispose()` leaves a value the page itself assigned to the property on `window`, where Playwright deletes it. Arguments and the result skip `JSON.stringify()`, so a page overriding `Array.prototype.toJSON()` does not make the call reject, as it does in Playwright.";
const exposeBindingNote =
  "Differs as `exposeFunction` does. The callback's `source` is `{ page, frame: page }`, with no `context`, since this package has no `BrowserContext`.";
const consoleMessagesNote =
  '`filter: "all"` and the default `"since-navigation"` return the same messages; see [ConsoleMessage](#consolemessage).';
const networkIdleNote =
  '`"networkidle"` resolves no sooner than 500 ms after the call, even when the document is already idle; see [Network idle](#network-idle).';

const closingLink = "see [Closing a page](#closing-a-page)";

const historyTraversalNote =
  "Needs the browser's Navigation API and rejects without it; returns no `Response`; resolves to `null` without navigating when the Navigation API does not list the adjacent entry (an entry of another origin, an entry beyond one, or any entry in an opaque-origin document such as a sandboxed frame), where Playwright navigates to it; [`networkidle`](#network-idle) resolves no sooner than 500 ms after the call, even when already idle.";

/**
 * How each `page.mouse` member differs, shared by the Mouse ledger and the
 * README's Mouse section.
 */
const mouseDifferences = {
  move: {
    lite: "Dispatches pointer and mouse move, over/out and enter/leave events to the element `elementFromPoint()` reports, or to the element holding pointer capture; with the left button held after a press on a draggable element, it starts an HTML drag, emulated as [Drag and drop](#drag-and-drop) describes.",
    playwright: "The browser starts a native HTML drag.",
  },
  down: {
    lite: "Dispatches `pointerdown`, `mousedown` and, for the right button, `contextmenu`, moves focus and, unless it is the right button, puts the caret at the text under the pointer, or, inside the selection, on the release; `clickCount: 2` selects the word there and `clickCount: 3` the paragraph. Throws when it should have moved a slider or selected an option of an open list box and the browser did not; see [Limits](#limits). Starts no selection by dragging, context menu or autoscroll. In Firefox the caret of an email or number field goes to its end, as in every text field in a browser without `document.caretPositionFromPoint()`, such as Safari before 26.2, where a click in rich text does not place it, and in WebKit the caret can land on another line of a textarea inside a shadow root.",
    playwright:
      "The browser also selects text by dragging, opens its context menu and autoscrolls.",
  },
  up: {
    lite: "Dispatches `pointerup`, `mouseup` and a `click`, `auxclick` or `dblclick` on the element holding pointer capture, or else on the nearest common ancestor of the press and release targets; during a drag it drops instead, as [Drag and drop](#drag-and-drop) describes. Throws when a drag should have moved a slider and the browser did not; see [Limits](#limits).",
    playwright: "Drops a native HTML drag.",
  },
  wheel: {
    lite: "Dispatches a `wheel` event and, unless it is canceled, scrolls the nearest ancestor that can scroll in the deltas' direction, or else the viewport, by the deltas at once.",
    playwright: "The browser scrolls, smoothly where the platform does.",
  },
} as const;

/**
 * How `touchscreen.tap()` differs, shared by the Touchscreen ledger and the
 * README's Touchscreen section.
 */
const tapDifference = {
  lite: "Needs the document to report touch points (`navigator.maxTouchPoints` above 0) and otherwise throws Playwright's `hasTouch` error; dispatches Chromium's touch, pointer and compatibility mouse events, but no gesture handling runs, so every tap is a single tap and nothing zooms.",
  playwright:
    "Needs the `hasTouch` context option; the browser counts quick taps close together as a multi-tap (`detail` 2 and a `dblclick`) and can zoom on a double tap.",
} as const;

const tapNote =
  "Runs `touchscreen.tap()` after the actionability checks; see [Touchscreen](#touchscreen).";

const dragNote =
  "Emulates HTML drag and drop in the document, without the browser's default drop handling; see [Drag and drop](#drag-and-drop).";

/** The Page events this package fires, in README order. */
export const events: readonly EventRow[] = [
  {
    events: ["close"],
    firesFor:
      "The first `close()` or `[Symbol.asyncDispose]()` call, once, with the `Page`.",
    differences:
      "Fires when the `Page` object is disposed, not when the document goes away: the document stays open, and `window.close()` or closing the tab fires nothing. See [Closing a page](#closing-a-page).",
  },
  {
    events: ["dialog"],
    firesFor:
      "`window.alert()`, `window.confirm()` and `window.prompt()` calls the document makes while a listener is registered.",
    differences:
      "A listener settles the dialog only synchronously; see [Dialog](#dialog).",
  },
  {
    events: ["dialogclosed"],
    firesFor:
      "The same `Dialog` after acceptance, dismissal or automatic dismissal.",
    differences:
      "Fires before the document’s dialog call returns. Playwright reports closure after the browser handles the dialog. See [Dialog](#dialog).",
  },
  {
    events: ["filechooser"],
    firesFor:
      "Each activation of an `<input type=file>` while a listener is registered: a click on the input or its `<label>`, including the document's own `input.click()`, and `input.showPicker()`.",
    differences:
      "Fires while the activating click is dispatched or `showPicker()` runs, before either returns, where Playwright fires once the browser has opened the picker. See [FileChooser](#filechooser).",
  },
  {
    events: ["framenavigated"],
    firesFor: "Same-document URL changes while a listener is registered.",
    differences:
      "Fires with the `Page` itself, the object `mainFrame()` returns, up to 20 ms after the change. The URL is sampled every 20 ms: several changes within one interval fire once, and a URL that changes and changes back within one interval fires nothing.",
  },
  {
    events: ["pageerror"],
    firesFor:
      "Uncaught errors and unhandled promise rejections of the current document.",
    differences: "",
  },
  {
    events: ["request", "response", "requestfinished", "requestfailed"],
    firesFor:
      "`fetch()` and `XMLHttpRequest` calls the document makes while a listener is registered.",
    differences: "See [Request and Response](#request-and-response).",
  },
  {
    events: ["console"],
    firesFor:
      "The document's own `console.*` calls made while a listener is registered.",
    differences: "See [ConsoleMessage](#consolemessage).",
  },
];

/** One Page event this package never fires, by decision. */
export type ExcludedEventRow = {
  readonly event: string;
  readonly reason: string;
};

/** The out-of-scope Page events, in README order. */
export const excludedEvents: readonly ExcludedEventRow[] = [
  {
    event: "popup",
    reason: "Another window is never a `Page` in this document.",
  },
];

/**
 * Returned objects, in README order. Each behaviour lives in one section;
 * `edgeCases` holds what a typical user of the object never runs into.
 */
export const objectSections: readonly ObjectSection[] = [
  {
    name: "ElementHandle and JSHandle",
    covers:
      "The `ElementHandle` and `JSHandle` objects this package returns, for example from `$()`, `waitForSelector()`, `evaluateHandle()` or `locator.elementHandle()`.",
    notAvailable: "`ElementHandle.contentFrame()` and `ownerFrame()`.",
    members: [
      {
        member: "`ElementHandle.click()`",
        lite: "Does not wait for navigation.",
        playwright: "Waits for a navigation the click starts.",
      },
      {
        member: "`ElementHandle.tap()`",
        lite: "Needs the document to report touch points, as `page.tap()` does; see [Touchscreen](#touchscreen).",
        playwright: "Taps without checking the `hasTouch` context option.",
      },
    ],
    edgeCases: [
      "`toString()` describes the value as it was when the handle was first converted to a string.",
      "`toString()` of a handle to a `Proxy` prints the target's class name, such as `Object`, where Playwright prints `Proxy(Object)`.",
      "`ElementHandle.waitForSelector()` rejects the legacy `waitFor` and `visibility` options, which Playwright silently drops.",
    ],
  },
  {
    name: "Screenshots",
    covers:
      "`page.screenshot()` captures the current viewport, the full page or a clipped region, and `locator.screenshot()` and `elementHandle.screenshot()` the page rectangle around one element, by rendering the document's DOM into an image inside the page, with the geometry, waiting, codecs, masks, temporary `style`, `quality`, `scale` and `omitBackground` Playwright documents.",
    members: [
      {
        member: "Returned image",
        lite: "A `Uint8Array`.",
        playwright: "A Node.js `Buffer`.",
      },
      {
        member: "`path`",
        lite: "Rejected; write the returned bytes yourself.",
        playwright: "Also writes the image to the file.",
      },
      {
        member: "`style`",
        lite: "Applied to the document and its open shadow roots.",
        playwright: "Also applied inside every frame.",
      },
      {
        member: "`animations`",
        lite: '`"disabled"` is rejected.',
        playwright: "Stops CSS animations, transitions and Web Animations.",
      },
      {
        member: "`caret`",
        lite: "Accepts both values; the text caret is never painted.",
        playwright: '`"initial"` keeps the caret visible.',
      },
    ],
    differences: [
      "Buttons, text inputs, `<select>` and `<progress>` are drawn with plain borders and colors instead of the browser's native control styling; checkboxes, radio buttons and range inputs match.",
      "Text sits at the same positions, but its edge pixels are antialiased differently.",
      "A scroll container's scrollbars are drawn in the capture, where Playwright's headless browser hides them.",
      "A capture rejects instead of substituting what it cannot reproduce: a `<canvas>` cross-origin content tainted, an image the renderer cannot load, and in the captured area, until their capture can be verified, `<video>`, `<iframe>`, `<frame>`, `<object>`, `<embed>`, SVG `<image>`, and CSS `background-image`, `mask-image`, `border-image-source`, `list-style-image` or `content` images that load from a URL. Images from `data:` URLs are captured.",
      "Text whose web font the renderer cannot embed also rejects the capture: a font added through the `FontFace` API rather than an `@font-face` rule, or one whose family name looks like an icon font's, such as one containing `icon`, `glyph` or `symbols`.",
      "A `mask` exempts only what it covers from these checks: the background of an element entirely inside it, and the element's media, text and generated content when its `overflow` clips them to its box. WebKit clips media and frames whatever their `overflow`, so there a mask also exempts a `<video>` or `<iframe>` with `overflow: visible`. Generated content positioned outside that clip, an image that failed to load, an `<object>` or `<embed>` that loads something, and in Chromium a cross-origin `<iframe>` still reject.",
    ],
    edgeCases: [
      "An image that failed to load in the page also rejects the capture, where Playwright captures the browser's broken-image rendering.",
      "The root background is painted over the whole image as a color only: a translucent one is applied twice inside the root element's box, and a background image on `<html>` or `<body>` covers only that element's box.",
      "A `<canvas>` with `position: fixed` is resampled, so its pixels can differ slightly from the canvas's own.",
      "Captures of one document run one at a time across all its `Page` objects, where Playwright queues them per page. A capture that times out, is aborted or whose page closes rejects at once and removes its `style` and caret changes; the next capture waits only while the cancelled one is still copying the document, which can take up to 3 seconds when that copy loads a resource.",
      "A `mask` Locator of another `Page` of the same document masks too; Playwright masks only with Locators of the captured page.",
      'After a capture, each `style` attribute the caret hiding touched has its original text again, where Playwright re-serializes it and leaves `style=""` on elements that had none.',
      "The renderer can log a `console.warn()` message, such as a failed image request, which a `console` listener receives.",
      "While a capture renders, the document temporarily holds extra hidden elements, which DOM queries and a `MutationObserver` can see; Playwright's capture leaves the document unchanged.",
      "In a document without a doctype, `document.body.scrollTop` and `scrollLeft` read 0 while a capture copies the document.",
      "A capture more than 32,767 device pixels tall or wide, such as the full page of a long document, rejects where Playwright returns the image.",
      "A clip narrower or shorter than one CSS pixel rejects with `Cannot take screenshot with 0 width.` or `0 height.`, without Playwright's `Protocol error (Page.captureScreenshot):` prefix.",
      "An image that failed to load within the previous 8 seconds rejects a capture even if it would load now, because the renderer remembers failed URLs for that long.",
    ],
  },
  {
    name: "Request and Response",
    reported:
      'The `fetch()` and `XMLHttpRequest` calls the current document makes while you are subscribed, through `page.on("request" | "response" | "requestfinished" | "requestfailed")`, `page.waitForRequest()`, `page.waitForResponse()` and `page.requests()`.',
    notReported:
      "Images, scripts, stylesheets, `navigator.sendBeacon`, `WebSocket`, `EventSource`, form submissions and navigations; calls made by another realm, an iframe or a service worker; a `fetch()` started or an `XMLHttpRequest` opened before the first subscription.",
    covers:
      "The package exports `Request` and `Response` types listing exactly the available members. Annotating with them is optional: `createPage()` returns Playwright's own `Page`, so code written against Playwright keeps type-checking.",
    notAvailable:
      "`Request.existingResponse()`, `frame()`, `redirectedFrom()`, `redirectedTo()`, `serviceWorker()`, `sizes()` and `timing()`; `Response.frame()`, `fromServiceWorker()`, `httpVersion()`, `securityDetails()` and `serverAddr()`. Calling one throws a `TypeError`.",
    members: [
      {
        member: "`resourceType()`",
        lite: '`"fetch"` or `"xhr"`.',
        playwright: "The browser's resource type.",
      },
      {
        member: "`isNavigationRequest()`",
        lite: "Always `false`.",
        playwright: "`true` for navigation requests.",
      },
      {
        member:
          "`Request.headers()`, `Request.allHeaders()`, `Request.headersArray()`, `Request.headerValue()`",
        lite: "The headers the call set: the `Request` headers of a `fetch()`, the `setRequestHeader()` values of an `XMLHttpRequest`. `Cookie`, `Origin`, `User-Agent`, other browser-added headers and the `Content-Type` an `XMLHttpRequest` derives from its body are missing. The `Content-Type` of a `fetch()` with a `FormData` body has another `boundary` than the one sent.",
        playwright:
          "`allHeaders()`, `headersArray()` and `headerValue()` read the headers that went on the wire.",
      },
      {
        member:
          "`Response.headers()`, `Response.allHeaders()`, `Response.headersArray()`, `Response.headerValue()`, `Response.headerValues()`",
        lite: "The headers the browser exposes to the document: never `Set-Cookie`, and for a cross-origin response only the CORS-safelisted names plus those its `Access-Control-Expose-Headers` lists.",
        playwright:
          "`allHeaders()`, `headersArray()`, `headerValue()` and `headerValues()` read the headers received on the wire.",
      },
      {
        member: "`headersArray()`, `Response.headerValues()`",
        lite: "One lowercase entry per name; a repeated header is one value the browser joined with `, `.",
        playwright:
          "One entry per header line, with its name as sent; `headerValues()` returns each value separately.",
      },
      {
        member: "`postData()`, `postDataBuffer()`, `postDataJSON()`",
        lite: "Read a string, `URLSearchParams`, `ArrayBuffer` or typed-array body passed as the `fetch()` `body` option or the `send()` argument. A `Blob`, `FormData` or `ReadableStream` body, or one carried by a `Request` argument to `fetch()`, reports `null`.",
        playwright: "Read the body the browser sent.",
      },
      {
        member: "`postDataBuffer()`, `Response.body()`",
        lite: "`Uint8Array`.",
        playwright: "Node.js `Buffer`.",
      },
      {
        member: "`failure().errorText`",
        lite: "The name and message of the error `fetch()` rejected with, or its `AbortSignal`'s reason, or `AbortError: The page canceled the response body.`; for an `XMLHttpRequest`, `XMLHttpRequest:` plus the event that ended it: `error`, `timeout` or `abort`.",
        playwright: "The browser's `net::ERR_*` code.",
      },
    ],
    differences: [
      "Response bodies are kept in the page's own memory, where Playwright leaves them to the browser. Of the finished ones only the newest 20 MB are kept: `body()`, `text()` and `json()` reject for an older one, and for a single one above 20 MB, unless they were already waiting for it, and `Response.finished()` still resolves. The 20 MB do not cover bodies that are still arriving: each of those can hold up to 20 MB more, or its whole size while one of these calls waits for it, so many downloads at once can take much more memory.",
      "A redirect chain is one request and one response: the request reports the URL the document asked for, the response the final URL, and no event fires per hop.",
    ],
    edgeCases: [
      "An `XMLHttpRequest` opened again while in flight reports `failure().errorText` as `XMLHttpRequest: abort`.",
      "`body()`, `text()` and `json()` of an `XMLHttpRequest` with the default `responseType` return the body re-encoded as UTF-8, so a binary or non-UTF-8 body does not come back byte for byte; Playwright returns the bytes received.",
      '`body()`, `text()` and `json()` of an `XMLHttpRequest` reject when it set `responseType` to `"json"` or `"document"`.',
      "`Response.finished()` resolves once the response body has ended. A `fetch()` response's `body()`, `text()` and `json()` still answer after the page consumed the body.",
    ],
  },
  {
    name: "Dialog",
    covers:
      "`dialog` and `dialogclosed` report the opening and closing of the `window.alert()`, `window.confirm()` and `window.prompt()` calls the current document makes, wrapped as Playwright's `Dialog`. The package exports a `Dialog` type listing exactly its members.",
    members: [
      {
        member: "`accept()`, `dismiss()`",
        lite: "Decide the result only when called synchronously in a `dialog` listener, because `alert()`, `confirm()` and `prompt()` block the page's script until they return.",
        playwright: "Settle the dialog whenever they are called.",
      },
    ],
    differences: [
      "A dialog no listener settles synchronously is dismissed once every listener has run: `alert()` returns `undefined`, `confirm()` `false`, `prompt()` `null`. Playwright auto-dismisses only when the page has no `dialog` listener.",
      "With only a `dialogclosed` listener or wait, the page dismisses the dialog automatically. Without listeners or waits for either event, the browser shows its own dialog and waits for a person. Playwright dismisses it.",
      'A dialog from `waitForEvent("dialog")` is already dismissed when the promise resolves, so `(await page.waitForEvent("dialog")).accept()` rejects.',
      "`beforeunload` dialogs are never reported.",
    ],
    edgeCases: [
      "Pages sharing one window share one dialog settlement: the first `accept()` or `dismiss()` call from any of them wins, and a later one rejects.",
      "A wrapper the page put on `alert()`, `confirm()` or `prompt()` before playwright-lite replaced it does not run while you listen, so `message()` is the text the calling code passed; Playwright runs the wrapper and reports the message it passes on.",
    ],
  },
  {
    name: "FileChooser",
    covers:
      '`page.on("filechooser")` and `page.waitForEvent("filechooser")` report the file inputs the document activates, wrapped as Playwright\'s `FileChooser`, in place of the file picker.',
    members: [
      {
        member: "`setFiles()`",
        lite: "Accepts only in-memory `{ name, mimeType, buffer }` objects; file paths and directory uploads are rejected.",
        playwright: "Also reads files, or a directory, from disk by path.",
      },
    ],
    edgeCases: [
      "The activating `click` event is cancelled once the input's own listeners have run, so its ancestors' listeners see `defaultPrevented` as `true` and a `dispatchEvent()` of the click returns `false`. An ancestor that cancels the click itself does not stop the report, where in Playwright no picker opens.",
      "`showPicker()` is reported without the transient user activation the browser requires, since a click this package dispatches never grants it; Playwright's trusted click does.",
      "A `click` event the page dispatches with `dispatchEvent()` on an input outside the document, or on one inside a closed shadow root, is not reported, and the browser handles it itself.",
      "Once the document calls `document.open()`, a click on a file input in the document is no longer reported until the last `filechooser` listener leaves and a new one subscribes, as `document.open()` also stops `pageerror`; `showPicker()` and `click()` on an input outside the document are still reported.",
    ],
  },
  {
    name: "ConsoleMessage",
    covers:
      "`page.on(\"console\")` and `page.consoleMessages()` report the document's own `console.log()`, `debug()`, `info()`, `error()`, `warn()`, `dir()`, `dirxml()`, `table()`, `trace()`, `clear()`, `group()`, `groupCollapsed()`, `groupEnd()`, `assert()`, `profile()`, `profileEnd()`, `count()`, `timeEnd()` and `timeLog()` calls, wrapped as Playwright's `ConsoleMessage`.",
    members: [
      {
        member: "`text()` of `count()`, `timeEnd()`, `timeLog()`",
        lite: "The label the call passed.",
        playwright: "Includes the count or elapsed time the browser computes.",
      },
      {
        member: "`page.consoleMessages()`",
        lite: 'Returns the same messages for `filter: "all"` and the default `"since-navigation"`.',
        playwright:
          '`"since-navigation"` returns only messages since the last navigation.',
      },
    ],
    differences: [
      'Only `console.*` calls made after you first subscribe with `page.on("console")` or call `page.consoleMessages()` are reported. `consoleMessages()` keeps collecting from then on, as `requests()` does.',
      "Browser-generated entries, such as a failed resource load or a Content-Security-Policy violation report, are never reported, because they never call a `console.*` method.",
    ],
    edgeCases: [
      "`text()` previews objects and arrays one level deep, each entry rendered like a `JSHandle` preview, with no truncation and no sparse-array markers. A class instance passed directly lists its own members (`{a: 1}`) where Playwright prints its constructor name (`Foo`).",
      "Building a `text()` preview never calls the page's getters, but it runs a `Proxy` argument's traps, which the browser's own preview never does. A trap that throws previews that argument as `Object`; a revoked `Proxy` argument stops the message from being reported, while the `console.*` call itself behaves as it does unobserved.",
      "`location()` is best-effort and can be off by a frame.",
      "While a `console.*` method is wrapped, stacks the browser captures gain a frame inside this package, including DevTools' call-site link for a logged message and the stack `console.trace()` prints.",
      "A `console.*` call made inside a `console` listener is forwarded to the console but fires no further `console` event, so a listener that logs cannot trigger itself.",
    ],
  },
  {
    name: "Mouse",
    covers:
      "`page.mouse` moves the one pointer that `click()`, `hover()` and the other pointer actions also move, so its position, held buttons and the element under it carry over between them. While a button is held, an element can capture the pointer with `setPointerCapture()`, and the pointer's events go to it until the capture ends.",
    members: (["move", "down", "up", "wheel"] as const).map((member) => ({
      member: `\`${member}()\``,
      ...mouseDifferences[member],
    })),
    differences: [
      "`click()` and `dblclick()` run `move()`, `down()` and `up()` with the differences above.",
      "All pages of a document share the element under the mouse, also one that a closed `Page` left hovered, where each Playwright page has its own document and mouse. Hovering it from another `Page` sends no `mouseenter`, where a new Playwright page sends one; move the mouse away first.",
    ],
    edgeCases: [
      "When the element under a still pointer changes, its over/out and enter/leave events fire with the next `mouse` call or pointer action; the browser fires them by itself after the next layout.",
      "Mouse and keyboard input reach an element inside a closed shadow root only once an action has targeted an element in that root, such as one a custom selector engine or a handle returns; until then its host receives the events, where the browser reaches every closed root.",
      "A `wheel` event is always cancelable and reaches the page's listeners before any scroll. When every `wheel` listener is passive, the browser scrolls first and reports `cancelable` as `false`.",
      "A pointer action or tap whose timeout passes while the page handles its input, such as in a slow `pointerdown` listener, rejects once every event of that input has fired, where Playwright rejects at the timeout and the input it sent still arrives.",
    ],
  },
  {
    name: "Drag and drop",
    covers:
      "`locator.dragTo()`, `page.dragAndDrop()` and `page.mouse` emulate HTML drag and drop in the document: a move with the left button held after a press on a draggable element starts a drag, with Chromium's drag events and `effectAllowed` and `dropEffect` negotiation, which the release drops and `Escape` cancels. On an element that is not draggable, `dragTo()` and `dragAndDrop()` make a plain pointer drag on the same pointer as `page.mouse`, so pointer capture applies as it does there.",
    differences: [
      'A drag starts only from an element that is draggable, by `draggable="true"` or as a link or an image, where the browser also drags selected text.',
      "The browser's default drop handling does not run: an editable element accepts a drop only when a `dragover` listener cancels the event, and dropped text is never inserted.",
      "A dragged link or image carries no data unless a `dragstart` listener sets it, where the browser adds the link's URL or the image.",
      "`getData()` and `setData()` work in every drag event, where the browser reads the data only in `dragstart` and `drop` and writes it only in `dragstart`.",
    ],
    edgeCases: [
      "A drag starts on the first move with the button held, where the browser waits until the pointer has moved a few pixels.",
      "Pressing on editable text inside a draggable element starts a drag, where the browser selects the text instead.",
      "Every event of a drag carries the same `DataTransfer` object, where the browser gives the drop target a new one in each event.",
      "A `mouse.click()` or click action during a drag drops at the click point, where the browser's extra move cancels the drag.",
      "A `mouse.wheel()` during a drag fires at once, where the browser delivers it after the drag ends.",
    ],
  },
  {
    name: "Touchscreen",
    covers:
      "`page.touchscreen` taps the document with one touch point per tap, which `page.tap()`, `locator.tap()` and `elementHandle.tap()` also use.",
    members: [{ member: "`tap()`", ...tapDifference }],
    differences: [
      "`page.tap()`, `locator.tap()` and `elementHandle.tap()` run `tap()` after the actionability checks, with the differences above.",
    ],
    edgeCases: [
      "A `touchstart` event is always cancelable. When no listener on its path is non-passive, the browser reports `cancelable` as `false`.",
      "The touch lists report an element inside a shadow root to listeners outside it, where the browser reports the shadow host.",
    ],
  },
  {
    name: "WebMCP",
    covers:
      "`page.webmcp` lists and calls the tools the document registers through the experimental [WebMCP](https://webmachinelearning.github.io/webmcp/) browser API.",
    differences: [
      "Support follows the document, not the launch: `tools()` and `callTool()` work in any document with a `document.modelContext` or `navigator.modelContext`, such as one enrolled in WebMCP's origin trial, and reject with Playwright's not-enabled error in any document without one, whatever the browser was launched with. Playwright checks a browser it launched for the `--enable-features=WebMCP` argument and rejects without it.",
    ],
    edgeCases: [
      'With WebMCP enabled, a document the browser gives no entry point, such as one in an insecure context, rejects with the not-enabled error, where Playwright\'s `tools()` lists no tools and its `callTool()` rejects with `No WebMCP tool named "<name>". The frame does not register any WebMCP tools.`',
      "The not-enabled error always names Chromium's launch argument, where Playwright names Firefox's preferences in Firefox and reports WebKit as unsupported.",
    ],
  },
];

export const pageLedger = {
  [Symbol.asyncDispose]: partial(
    `Closes as \`close()\` does, disposing only the \`Page\` object; ${closingLink}.`
  ),
  $: partial(elementHandleNote),
  $$: partial(elementHandleNote),
  $$eval: implemented(byValueNote),
  $eval: implemented(byValueNote),
  addInitScript: outOfScope(
    "Registers a script to run before the document's own scripts, which have already run by the time this adapter attaches."
  ),
  addListener: partial(listenerNote),
  addLocatorHandler: partial(
    "A handler that throws or rejects is logged instead of raised; see [Events](#events)."
  ),
  addScriptTag: partial(
    "Rejects `path`, which reads the script from disk. Returned `ElementHandle` methods and options differ; see [ElementHandle and JSHandle](#elementhandle-and-jshandle)."
  ),
  addStyleTag: partial(
    "Rejects `path`, which reads the stylesheet from disk. Returned `ElementHandle` methods and options differ; see [ElementHandle and JSHandle](#elementhandle-and-jshandle)."
  ),
  ariaSnapshot: implemented("Current document only; no iframe traversal."),
  ariaSnapshotJSON: implemented("Current document only; no iframe traversal."),
  bringToFront: outOfScope("Browser tab focus control is excluded."),
  cancelPickLocator: undecided(),
  check: implemented(),
  clearConsoleMessages: implemented(),
  clearPageErrors: implemented(),
  click: partial("The action does not wait for navigation."),
  clock: undecided(),
  close: partial(
    `Disposes the \`Page\` object, not the document, and rejects \`runBeforeUnload: true\`; ${closingLink}.`
  ),
  consoleMessages: partial(consoleMessagesNote),
  content: implemented(),
  context: outOfScope(
    "Refers to the owning browser context, which does not exist in this adapter."
  ),
  coverage: outOfScope(
    "Collecting code coverage requires the browser process."
  ),
  dblclick: implemented(),
  dispatchEvent: implemented(),
  dragAndDrop: partial(dragNote),
  emulateMedia: outOfScope(
    "A document cannot change its own media type or `prefers-color-scheme`."
  ),
  evaluate: implemented(byValueNote),
  evaluateHandle: partial(handlePreviewNote),
  exposeBinding: partial(exposeBindingNote),
  exposeFunction: partial(exposeFunctionNote),
  fill: partial(`${emptyingNote} ${longTextNote}`),
  focus: implemented(),
  frame: outOfScope("Iframe realms are outside the single-document boundary."),
  frameLocator: outOfScope(
    "Iframe realms are outside the single-document boundary."
  ),
  frames: outOfScope("Iframe realms are outside the single-document boundary."),
  getAttribute: implemented(),
  getByAltText: implemented(),
  getByLabel: implemented(),
  getByPlaceholder: implemented(),
  getByRef: implemented(),
  getByRole: implemented(),
  getByTestId: implemented(),
  getByText: implemented(),
  getByTitle: implemented(),
  goBack: partial(historyTraversalNote),
  goForward: partial(historyTraversalNote),
  goto: partial(
    "Returns no `Response` (`null` only for same-document navigation, including one the page's own `navigate` listener intercepts where Playwright loads a new document; a navigation that listener cancels times out instead); relative URLs resolve against `document.baseURI`, with no `baseURL`; rejects `referer` and `signal`; [`networkidle`](#network-idle) resolves no sooner than 500 ms after the call, even when already idle."
  ),
  hideHighlight: implemented(
    "Clears this page's highlights; other pages' highlights stay."
  ),
  hover: implemented(),
  innerHTML: implemented(),
  innerText: implemented(),
  inputValue: implemented(),
  isChecked: implemented(),
  isClosed: partial(
    `Reports whether this \`Page\` object was closed; the document stays open; ${closingLink}.`
  ),
  isDisabled: implemented(),
  isEditable: implemented(),
  isEnabled: implemented(),
  isHidden: implemented(),
  isVisible: implemented(),
  keyboard: partial(`${keysNote} ${typingNote} ${enterNote}`),
  localStorage: implemented("Native current-window Storage only."),
  locator: implemented(),
  mainFrame: partial("Returns the same `Page` object, not a `Frame`."),
  mouse: partial(
    "No selection by dragging or context menu starts, and HTML drags are emulated; see [Mouse](#mouse)."
  ),
  off: partial(removalNote),
  on: partial(listenerNote),
  once: partial(listenerNote),
  opener: outOfScope(
    "Refers to another page, outside the single-document boundary."
  ),
  pageErrors: partial(
    '`filter: "all"` and the default `"since-navigation"` return the same errors: this single-document adapter never crosses documents within one page\'s lifetime, so nothing ever marks the buffer at a navigation.'
  ),
  pause: outOfScope(
    "Pausing for the Playwright Inspector requires the browser process."
  ),
  pdf: outOfScope("Generating a PDF requires the browser process."),
  pickLocator: undecided(),
  prependListener: partial(listenerNote),
  press: partial(`${keysNote} ${enterNote}`),
  reload: partial(
    "Does not resolve in the old document, which the reload destroys, and returns no `Response`, since the reload [ends execution](#limits); rejects with a timeout only if the document is not replaced."
  ),
  removeAllListeners: partial(removalNote),
  removeListener: partial(removalNote),
  removeLocatorHandler: implemented(),
  request: outOfScope(
    "Returns Playwright's Node-side API request context, which has no in-document counterpart."
  ),
  requestGC: outOfScope(
    "Forcing garbage collection requires the browser process."
  ),
  requests: partial(networkObservationNote),
  route: outOfScope("Browser-level network interception is excluded."),
  routeFromHAR: outOfScope("Browser-level network interception is excluded."),
  routeWebSocket: outOfScope("Browser-level network interception is excluded."),
  screencast: outOfScope(
    "Capturing a screencast requires the browser process."
  ),
  screenshot: partial(
    'Returns a `Uint8Array` rendered from the DOM, and rejects `path` and `animations: "disabled"`; see [Screenshots](#screenshots).'
  ),
  selectOption: implemented(),
  sessionStorage: implemented("Native current-window Storage only."),
  setChecked: implemented(),
  setContent: outOfScope("Document replacement is excluded."),
  setDefaultNavigationTimeout: implemented(),
  setDefaultTimeout: implemented(),
  setExtraHTTPHeaders: outOfScope(
    "Browser-level request header configuration is excluded."
  ),
  setInputFiles: partial(
    "Accepts only in-memory `{ name, mimeType, buffer }` objects; file paths and directory uploads are unsupported."
  ),
  setViewportSize: outOfScope("Browser viewport resizing is excluded."),
  tap: partial(tapNote),
  textContent: implemented(),
  title: implemented(),
  touchscreen: partial(
    "Taps only where the document reports touch points, and runs no gesture handling; see [Touchscreen](#touchscreen)."
  ),
  type: partial(`${typingNote} ${enterNote}`),
  uncheck: implemented(),
  unroute: outOfScope(
    "Removes handlers registered by `route()`, which is excluded."
  ),
  unrouteAll: outOfScope(
    "Removes handlers registered by `route()`, which is excluded."
  ),
  url: implemented(),
  video: outOfScope("Recording video requires the browser process."),
  viewportSize: partial(
    "Returns the window's current `innerWidth` and `innerHeight`, never `null`, where Playwright returns the configured viewport or `null` without one."
  ),
  waitForEvent: partial(waitForEventNote),
  waitForFunction: partial(handlePreviewNote),
  waitForLoadState: partial(networkIdleNote),
  waitForNavigation: partial(
    "Returns `null`, never a `Response`: only same-document URL changes resolve it, observed like [`framenavigated`](#events), so a `pushState` or `replaceState` to the current URL is not seen; a cancelled navigation, such as a `204`, times out instead of rejecting; [`networkidle`](#network-idle) resolves no sooner than 500 ms after the call; its [timeout error](#actions) has no navigation log."
  ),
  waitForRequest: partial(networkObservationNote),
  waitForResponse: partial(networkObservationNote),
  waitForSelector: partial(elementHandleNote),
  waitForTimeout: implemented(),
  waitForURL: partial(networkIdleNote),
  webmcp: partial(
    "Rejects when the document has no WebMCP entry point, whatever the browser was launched with; see [WebMCP](#webmcp)."
  ),
  workers: outOfScope(
    "Worker realms are outside the single-document boundary."
  ),
} as const satisfies Ledger<Page>;

export const locatorLedger = {
  all: implemented(
    "Captures the list length at call time and returns nth-index locators that re-query on use."
  ),
  allInnerTexts: implemented(),
  allTextContents: implemented(),
  and: implemented(),
  ariaSnapshot: implemented("Current document only; no iframe traversal."),
  ariaSnapshotJSON: implemented("Current document only; no iframe traversal."),
  blur: implemented(),
  boundingBox: implemented(),
  check: implemented(),
  clear: partial(emptyingNote),
  click: partial("The action does not wait for navigation."),
  contentFrame: outOfScope(
    "Iframe realms are outside the single-document boundary."
  ),
  count: implemented(),
  dblclick: implemented(),
  describe: implemented(),
  description: implemented(),
  dispatchEvent: implemented(),
  dragTo: partial(dragNote),
  drop: partial(
    "Accepts only in-memory `{ name, mimeType, buffer }` file payloads; file paths are unsupported."
  ),
  elementHandle: partial(elementHandleNote),
  elementHandles: partial(elementHandleNote),
  evaluate: implemented(byValueNote),
  evaluateAll: implemented(byValueNote),
  evaluateHandle: partial(handlePreviewNote),
  fill: partial(`${emptyingNote} ${longTextNote}`),
  filter: implemented(),
  first: implemented(),
  focus: implemented(),
  frameLocator: outOfScope(
    "Iframe realms are outside the single-document boundary."
  ),
  getAttribute: implemented(),
  getByAltText: implemented(),
  getByLabel: implemented(),
  getByPlaceholder: implemented(),
  getByRole: implemented(),
  getByTestId: implemented(),
  getByText: implemented(),
  getByTitle: implemented(),
  hideHighlight: implemented(
    "Removes this page's highlight of this locator; other pages' highlights stay."
  ),
  highlight: implemented(
    "Uses the pinned InjectedScript overlay in the current document; each page owns its highlights, and they go when it closes."
  ),
  hover: implemented(),
  innerHTML: implemented(),
  innerText: implemented(),
  inputValue: implemented(),
  isChecked: implemented(),
  isDisabled: implemented(),
  isEditable: implemented(),
  isEnabled: implemented(),
  isHidden: implemented(),
  isVisible: implemented(),
  last: implemented(),
  locator: implemented(),
  normalize: implemented(),
  nth: implemented(),
  or: implemented(),
  page: implemented("Returns the adapter Page facade."),
  press: partial(`${keysNote} ${enterNote}`),
  pressSequentially: partial(`${typingNote} ${enterNote}`),
  screenshot: partial(
    'Returns a `Uint8Array` rendered from the DOM, and rejects `path` and `animations: "disabled"`; see [Screenshots](#screenshots).'
  ),
  scrollIntoViewIfNeeded: implemented(),
  selectOption: implemented(),
  selectText: implemented(),
  setChecked: implemented(),
  setInputFiles: partial(
    "Accepts only in-memory `{ name, mimeType, buffer }` objects; file paths and directory uploads are unsupported."
  ),
  tap: partial(tapNote),
  textContent: implemented(),
  toString: implemented(),
  type: partial(`${typingNote} ${enterNote}`),
  uncheck: implemented(),
  visible: implemented(),
  waitFor: implemented(),
  waitForFunction: implemented(),
  within: implemented(),
} as const satisfies Ledger<Locator>;

export const keyboardLedger = {
  down: implemented("Synthetic current-document keyboard events only."),
  insertText: implemented("Synthetic editable insertion only."),
  press: partial(`${keysNote} ${enterNote}`),
  type: partial(`${typingNote} ${enterNote}`),
  up: implemented("Synthetic current-document keyboard events only."),
} as const satisfies Ledger<Keyboard>;

export const mouseLedger = {
  click: partial(
    "Runs `mouse.move()`, `down()` and `up()` with their differences."
  ),
  dblclick: partial(
    "Runs `mouse.move()` once, then `down()` and `up()` twice, with their differences."
  ),
  down: partial(mouseDifferences.down.lite),
  move: partial(mouseDifferences.move.lite),
  up: partial(mouseDifferences.up.lite),
  wheel: partial(mouseDifferences.wheel.lite),
} as const satisfies Ledger<Mouse>;

export const touchscreenLedger = {
  tap: partial(tapDifference.lite),
} as const satisfies Ledger<Touchscreen>;

/** The package's `selectors` export, Playwright's `selectors`. */
export const selectorsLedger = {
  register: partial(
    "A `script` of `{ path }` rejects, where Playwright reads the file; pass `content`. `contentScript: true` has no effect: the engine sees the page's JavaScript globals, where Playwright runs it in an isolated world. A function `script` runs as the function it is, where Playwright evaluates its source in the page, so it needs no `eval`, which a Content Security Policy may forbid, and keeps its closure; a string or `{ content }` is evaluated as in Playwright. An engine takes effect in pages already in use, where Playwright applies it to documents loaded afterwards, so a source that throws when evaluated, or a function that throws when called, fails the page's next selector, where Playwright fails the next document's selectors. Registering an engine clears any active `highlight()`, which Playwright keeps."
  ),
  setTestIdAttribute: partial(
    "Test ID selectors that [`locator.normalize()`](https://playwright.dev/docs/api/class-locator#locator-normalize) generates and the `aka getByTestId(...)` hints in strict-mode errors use the new attribute at once; Playwright keeps, until the next document loads, the attribute in effect when the document first resolved a selector."
  ),
} as const satisfies Ledger<Selectors>;

/**
 * Assertion names `expect(target)` offers for `T` in pinned Playwright, minus
 * the generic matchers every target shares.
 */
type AssertionName<T> = Exclude<
  keyof ReturnType<typeof expect<T>>,
  | "not"
  | "resolves"
  | "rejects"
  | "toBe"
  | "toBeDefined"
  | "toBeFalsy"
  | "toBeNull"
  | "toBeTruthy"
  | "toBeUndefined"
>;

const screenshotExcluded =
  "Comparing against a stored screenshot requires the filesystem and the test runner.";
const ariaSnapshotInlineOnly =
  "Inline string form only. The file form (`{ name }` or options only), which Playwright Test reads from a snapshot file, rejects; an empty string, which Playwright Test passes while suggesting a baseline, rejects; snapshot updates and a configured `children` default do not apply.";

/** `expect(locator)` matchers. */
export const locatorAssertionLedger = {
  toBeAttached: implemented(),
  toBeChecked: implemented(),
  toBeDisabled: implemented(),
  toBeEditable: implemented(),
  toBeEmpty: implemented(),
  toBeEnabled: implemented(),
  toBeFocused: implemented(),
  toBeHidden: implemented(),
  toBeInViewport: implemented(
    "While the tab is hidden, clipping by CSS transforms, `clip-path`, `contain: paint`, or inside a closed shadow root the element is slotted into, is not counted; see [Hidden tabs](#hidden-tabs)."
  ),
  toBeVisible: implemented(),
  toContainClass: implemented(),
  toContainText: implemented(),
  toHaveAccessibleDescription: implemented(),
  toHaveAccessibleErrorMessage: implemented(),
  toHaveAccessibleName: implemented(),
  toHaveAttribute: implemented(),
  toHaveClass: implemented(),
  toHaveCount: implemented(),
  toHaveCSS: implemented(),
  toHaveId: implemented(),
  toHaveJSProperty: implemented(),
  toHaveRole: implemented(),
  toHaveScreenshot: outOfScope(screenshotExcluded),
  toHaveText: implemented(),
  toHaveValue: implemented(),
  toHaveValues: implemented(),
  toMatchAriaSnapshot: partial(ariaSnapshotInlineOnly),
} as const satisfies Readonly<
  Record<AssertionName<Locator>, CompatibilityEntry>
>;

/** `expect(page)` matchers. */
export const pageAssertionLedger = {
  toHaveScreenshot: outOfScope(screenshotExcluded),
  toHaveTitle: implemented(
    "Also accepts `ignoreCase`, which Playwright's `toHaveTitle` does not."
  ),
  toHaveURL: partial(
    "String expectations are not resolved against a configured `baseURL`; this runtime has none."
  ),
  toMatchAriaSnapshot: partial(ariaSnapshotInlineOnly),
} as const satisfies Readonly<Record<AssertionName<Page>, CompatibilityEntry>>;

/** The generic `expect` API and assertion families with no in-document target. */
export const genericExpectLedger = {
  "expect(value)": implemented(
    "Generic value matchers, asymmetric matchers, `.not`, `.resolves`, `.rejects` and custom messages."
  ),
  "expect.configure()": partial(
    "Supports `timeout` and `message`; `soft: true` throws because there is no test runner to report soft failures."
  ),
  "expect.extend()": implemented(),
  "expect.poll()": implemented(),
  "expect.soft()": outOfScope(
    "Throws because there is no test runner to report soft failures."
  ),
  "toPass()": implemented(),
  "API response assertions": outOfScope(
    "`toBeOK()` operates on Playwright's Node-side API response objects, which have no in-document counterpart."
  ),
  "Filesystem-backed snapshot assertions": outOfScope(
    "`toMatchSnapshot()` requires filesystem and test-runner state that is unavailable in the browser document."
  ),
} as const satisfies Readonly<Record<string, CompatibilityEntry>>;

export const ledgers = {
  Page: pageLedger,
  Locator: locatorLedger,
  Keyboard: keyboardLedger,
  Mouse: mouseLedger,
  Touchscreen: touchscreenLedger,
  Selectors: selectorsLedger,
} as const;

export function statusFor(owner: keyof typeof ledgers, member: string) {
  const ledger = ledgers[owner] as Readonly<
    Record<string | symbol, CompatibilityEntry>
  >;
  return ledger[member]?.status;
}
