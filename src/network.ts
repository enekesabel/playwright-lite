import { HostObservation, perWindow } from "./hostGlobals";
import { timersFor } from "./timers";
import {
  Map,
  Set,
  WeakMap,
  Promise,
  Error,
  RegExp,
  Object,
  URL,
  JSON,
  Array,
} from "virtual:playwright-lite-globals";

/**
 * The `fetch` and `XMLHttpRequest` calls the controlled document makes,
 * reported with Playwright's `Request`/`Response` surface.
 *
 * `Request` and `Response` carry only the members the current document can
 * fill from the Fetch API. Playwright fills the rest from the browser's
 * network layer, which no page script can read, so those members are absent
 * from these types instead of returning invented values.
 */

type NativeRequest = globalThis.Request;
type NativeResponse = globalThis.Response;
type NativeFetch = typeof globalThis.fetch;
type NativeRequestInit = Parameters<NativeFetch>[1];
type XhrOpen = typeof XMLHttpRequest.prototype.open;
type XhrSetRequestHeader = typeof XMLHttpRequest.prototype.setRequestHeader;
type XhrSend = typeof XMLHttpRequest.prototype.send;

/** What `open` recorded, until `send` turns it into an observed request. */
type OpenedXhr = {
  method: string;
  url: string;
  /** What `setRequestHeader` accepted, before the browser filtered it. */
  headers: Headers;
  /** Set once `send` reported the request this record describes. */
  sent?: SentXhr;
};

/**
 * Ends a reported request when its `XMLHttpRequest` is opened again. The
 * document's own `load` handler usually runs before this observation's
 * listener and may open the `XMLHttpRequest` for the next request, which
 * discards the body, so the request is settled from its state at that moment.
 */
type SentXhr = {
  /** Called before `open` runs: reports an end whose event was not seen yet. */
  settleIfDone(): void;
  /** Called after `open` succeeded, which cancelled a request in flight. */
  cancel(): void;
};

/** Pinned client/events.ts Page events this observation emits. */
export const NETWORK_EVENTS = [
  "request",
  "response",
  "requestfinished",
  "requestfailed",
] as const;

export type NetworkEventName = (typeof NETWORK_EVENTS)[number];

/** Pinned server/frames.ts `_startNetworkIdleTimer`: the quiet period. */
const NETWORK_IDLE_TIMEOUT = 500;

/** Pinned server/page.ts `addNetworkRequest`: the recent-request bound. */
const REQUEST_LOG_LIMIT = 100;

/**
 * How many bytes of finished response bodies the document keeps for `body()`,
 * and how many of each one still arriving. They live in the page's own memory,
 * where Playwright leaves them to the browser, which also drops the oldest ones
 * past a limit of its own.
 */
const BODY_LOG_LIMIT = 20 * 1024 * 1024;

export interface Request {
  /** The request URL, with the fragment stripped as the pinned server does. */
  url(): string;
  /** `"fetch"` or `"xhr"`: this observation sees only those two, by construction. */
  resourceType(): string;
  method(): string;
  /**
   * The request headers the caller set: `Request.headers` for a `fetch` call,
   * `setRequestHeader` for an `XMLHttpRequest`.
   */
  headers(): Record<string, string>;
  /** Reads `headers()`; a page never sees the headers that went on the wire. */
  allHeaders(): Promise<Record<string, string>>;
  /**
   * One entry per name in `headers()`: the page sees a repeated header only
   * as one value the browser joined with `, `.
   */
  headersArray(): Promise<{ name: string; value: string }[]>;
  /** Reads `headers()`; a page never sees the headers that went on the wire. */
  headerValue(name: string): Promise<string | null>;
  postData(): string | null;
  postDataBuffer(): Uint8Array | null;
  postDataJSON(): unknown;
  /** Always `false`: neither a `fetch` nor an XHR navigates the document. */
  isNavigationRequest(): boolean;
  failure(): { errorText: string } | null;
  /** Resolves with the response, or `null` once the request has failed. */
  response(): Promise<Response | null>;
}

export interface Response {
  /** The final URL after redirects, which never carries a fragment. */
  url(): string;
  status(): number;
  statusText(): string;
  ok(): boolean;
  /** The response headers the browser exposes to this document. */
  headers(): Record<string, string>;
  /** Reads `headers()`; a page never sees the headers received on the wire. */
  allHeaders(): Promise<Record<string, string>>;
  /**
   * One entry per name in `headers()`: the page sees a repeated header only
   * as one value the browser joined with `, `.
   */
  headersArray(): Promise<{ name: string; value: string }[]>;
  headerValue(name: string): Promise<string | null>;
  /** The one value `headerValue()` reads, or none. */
  headerValues(name: string): Promise<string[]>;
  body(): Promise<Uint8Array>;
  text(): Promise<string>;
  json(): Promise<unknown>;
  /** Resolves once the response body has ended. */
  finished(): Promise<null>;
  request(): Request;
}

type NetworkReport = (event: NetworkEventName, payload: unknown) => void;

/** Pinned client/page.ts `waitForRequest`/`waitForResponse` first argument. */
export type NetworkMatch<T> =
  string | RegExp | ((target: T) => boolean | Promise<boolean>);

type Deferred<T> = { promise: Promise<T>; resolve: (value: T) => void };

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => (resolve = settle));
  return { promise, resolve };
}

/** Pinned server/network.ts `stripFragmentFromUrl`. */
function stripFragmentFromUrl(url: string): string {
  if (!url.includes("#")) return url;
  return url.substring(0, url.indexOf("#"));
}

/** `XMLHttpRequest.open` uppercases these method names before they go out. */
function normalizeXhrMethod(method: string): string {
  return /^(delete|get|head|options|post|put)$/i.test(method)
    ? method.toUpperCase()
    : method;
}

/** Parses `getAllResponseHeaders()`, whose names the browser has lowercased. */
function parseRawHeaders(raw: string): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const line of raw.split("\r\n")) {
    const separator = line.indexOf(":");
    if (separator < 0) continue;
    headers[line.slice(0, separator).trim().toLowerCase()] = line
      .slice(separator + 1)
      .trim();
  }
  return headers;
}

/**
 * The bytes an `XMLHttpRequest` kept. A `responseType` of `"json"` or
 * `"document"` leaves only the value the browser parsed from the body, so the
 * body itself is gone and reading it reports that instead of inventing bytes.
 */
async function xhrResponseBody(xhr: XMLHttpRequest): Promise<Uint8Array> {
  if (xhr.responseType === "json" || xhr.responseType === "document")
    throw new Error(
      `Response body is not available: the request set responseType "${xhr.responseType}".`
    );
  const body: unknown = xhr.response;
  if (typeof body === "string") return new TextEncoder().encode(body);
  if (body === null) return new Uint8Array();
  if (body instanceof ArrayBuffer) return new Uint8Array(body);
  if (body instanceof Blob) return new Uint8Array(await body.arrayBuffer());
  throw new Error(
    `Response body is not available: the request set responseType "${xhr.responseType}".`
  );
}

/** The response bodies kept for `body()`, up to `BODY_LOG_LIMIT` in total. */
class BodyLog {
  /**
   * The size of each finished body, in the order they finished. One still
   * arriving is left out, because it may turn out too large to keep and should
   * not have pushed out the others by then. Held weakly, because the log
   * outlives every page: a body goes with the last `Response` that can read it.
   * Its size counts until it is dropped all the same, so garbage collection
   * never decides which bodies can still be read.
   */
  private readonly bodies = new Map<WeakRef<RecordedBody>, number>();
  private size = 0;

  /** Counts a body that has just finished, and drops the oldest ones past the limit. */
  add(body: RecordedBody) {
    // An empty body has nothing to drop, and the entries of a page that gets only
    // empty ones would never be removed.
    if (!body.size) return;
    this.bodies.set(body.ref, body.size);
    this.size += body.size;
    this.dropOldest();
  }

  /** Drops the oldest bodies past the limit that no `body()` call waits for. */
  dropOldest() {
    for (const ref of this.bodies.keys()) {
      if (this.size <= BODY_LOG_LIMIT) return;
      if (!ref.deref()?.awaited) this.drop(ref);
    }
  }

  drop(ref: WeakRef<RecordedBody>) {
    this.size -= this.bodies.get(ref) ?? 0;
    this.bodies.delete(ref);
    ref.deref()?.forget();
  }
}

/** One response body as it arrives. */
class RecordedBody {
  readonly ref = new WeakRef(this);
  size = 0;
  private chunks: Uint8Array[] | undefined = [];
  private readers = 0;
  private readonly ended = Promise.withResolvers<void>();

  constructor(private readonly log: BodyLog) {
    // A failure nobody reads the body of is not an unhandled rejection.
    this.ended.promise.catch(() => {});
  }

  /** Whether a `body()` call is waiting for the bytes, which are kept for it. */
  get awaited(): boolean {
    return this.readers > 0;
  }

  add(chunk: Uint8Array) {
    if (!this.chunks) return;
    this.chunks.push(chunk);
    this.size += chunk.length;
    this.forgetIfTooLarge();
  }

  end() {
    if (this.size <= BODY_LOG_LIMIT) this.log.add(this);
    this.ended.resolve();
  }

  fail(error: unknown) {
    this.ended.reject(error);
    this.log.drop(this.ref);
  }

  /** A body above the limit by itself is kept only for those waiting for it. */
  private forgetIfTooLarge() {
    if (this.size > BODY_LOG_LIMIT && !this.awaited) this.forget();
  }

  /** Lets go of the bytes; see `BodyLog.drop`. */
  forget() {
    this.chunks = undefined;
  }

  async read(): Promise<Uint8Array> {
    this.readers++;
    try {
      await this.ended.promise;
      if (!this.chunks)
        throw new Error(
          `Response body is not available: only the newest ${BODY_LOG_LIMIT / 1024 / 1024} MB of response bodies are kept, and this one was dropped.`
        );
      const body = new Uint8Array(this.size);
      let offset = 0;
      for (const chunk of this.chunks) {
        body.set(chunk, offset);
        offset += chunk.length;
      }
      return body;
    } finally {
      this.readers--;
      this.forgetIfTooLarge();
      // Bodies that finished meanwhile left this one alone.
      this.log.dropOldest();
    }
  }
}

/**
 * Calls `onCancel` once the page has canceled the body of `response`, and of
 * every clone it made of it.
 *
 * `response` shares its download with the observation's clone, and the browser
 * stops it only when both are canceled, but tells neither about the other. So
 * the page gets the body through a stream that sees the cancel, whichever way
 * it comes. The response's own members, such as `text()`, read the browser's
 * stream, which stays untouched until the page reads from this one.
 */
function watchBodyCancel(
  { ReadableStream }: Window & typeof globalThis,
  response: NativeResponse,
  onCancel: () => void
) {
  // A byte stream, as the browser's own body is, so the page can bring its own
  // buffer. Safari 26.0 had none, for its own bodies neither.
  let type: "bytes" | undefined = "bytes";
  try {
    new ReadableStream({ type });
  } catch {
    type = undefined;
  }
  let open = 0;
  const watch = (watched: NativeResponse) => {
    const prototype = Object.getPrototypeOf(watched) as NativeResponse;
    const nativeBody = () =>
      Reflect.get(prototype, "body", watched) as NativeResponse["body"];
    if (!nativeBody()) return;
    open++;
    let reader: ReadableStreamDefaultReader<Uint8Array<ArrayBuffer>>;
    // Read late, because cloning the response replaces its stream.
    const source = () => (reader ??= nativeBody()!.getReader());
    let body: ReadableStream | undefined;
    Object.defineProperty(watched, "body", {
      configurable: true,
      get: () =>
        (body ??= new ReadableStream(
          {
            type: type as "bytes",
            async pull(controller) {
              let done: boolean, value: Uint8Array<ArrayBuffer> | undefined;
              // A byte stream refuses an empty chunk.
              do ({ done, value } = await source().read());
              while (!done && !value!.length);
              // A copy, because enqueuing takes the bytes away from the clone,
              // which can share them.
              if (!done) return controller.enqueue(value!.slice());
              controller.close();
              controller.byobRequest?.respond(0);
            },
            async cancel(reason) {
              // Throws while one of the response's own members reads the body.
              const canceling = source();
              if (--open === 0) onCancel();
              await canceling.cancel(reason);
            },
          },
          { highWaterMark: 0 }
        )),
    });
    Object.defineProperty(watched, "clone", {
      configurable: true,
      writable: true,
      value: () => {
        const copy = Reflect.apply(
          prototype.clone,
          watched,
          []
        ) as NativeResponse;
        watch(copy);
        return copy;
      },
    });
  };
  watch(response);
}

/**
 * The value of header `name`, or `null`. Only own entries count, so a name
 * such as `constructor` never reads the object's prototype.
 */
function headerValue(
  headers: Record<string, string>,
  name: string
): string | null {
  const key = name.toLowerCase();
  return Object.hasOwn(headers, key) ? headers[key] : null;
}

/** One `{ name, value }` entry per header, in `headers()` order. */
function headersArray(
  headers: Record<string, string>
): { name: string; value: string }[] {
  return Object.entries(headers).map(([name, value]) => ({ name, value }));
}

function headersObject(headers: Headers): Record<string, string> {
  const result: Record<string, string> = {};
  headers.forEach((value, name) => {
    result[name.toLowerCase()] = value;
  });
  return result;
}

/**
 * The request body a `fetch` init or an `XMLHttpRequest.send` argument
 * carries, in the forms the caller can hand over synchronously. `postData()`
 * answers without waiting, as the pinned client's does, and the call must be
 * forwarded in the same turn; a `Blob`, `FormData` or `ReadableStream` body,
 * and a body carried by a `Request` argument, can only be read
 * asynchronously, so those report `null`.
 */
function readableBody(body: unknown): Uint8Array | null {
  if (typeof body === "string") return new TextEncoder().encode(body);
  if (body instanceof URLSearchParams)
    return new TextEncoder().encode(body.toString());
  if (body instanceof ArrayBuffer) return new Uint8Array(body.slice(0));
  if (ArrayBuffer.isView(body))
    return new Uint8Array(
      body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength)
    );
  return null;
}

/** What a `fetch` call or an `XMLHttpRequest` reports about its request. */
type ObservedRequestInit = {
  url: string;
  method: string;
  /** The headers the caller set, lowercased. */
  headers: Record<string, string>;
  resourceType: "fetch" | "xhr";
  postData: Uint8Array | null;
};

class ObservedRequest implements Request {
  private readonly _response = deferred<Response | null>();
  private _failureText: string | null = null;

  constructor(private readonly _init: ObservedRequestInit) {}

  url() {
    return stripFragmentFromUrl(this._init.url);
  }

  resourceType() {
    return this._init.resourceType;
  }

  method() {
    return this._init.method;
  }

  headers() {
    return { ...this._init.headers };
  }

  async allHeaders() {
    return this.headers();
  }

  async headersArray() {
    return headersArray(this._init.headers);
  }

  async headerValue(name: string) {
    return headerValue(this._init.headers, name);
  }

  postData() {
    return this._init.postData === null
      ? null
      : new TextDecoder().decode(this._init.postData);
  }

  postDataBuffer() {
    return this._init.postData;
  }

  /** Pinned client/network.ts Request.postDataJSON. */
  postDataJSON(): unknown {
    const postData = this.postData();
    if (!postData) return null;
    const contentType = this.headers()["content-type"];
    if (contentType?.includes("application/x-www-form-urlencoded")) {
      const entries: Record<string, string> = {};
      for (const [key, value] of new URLSearchParams(postData).entries())
        entries[key] = value;
      return entries;
    }
    try {
      return JSON.parse(postData);
    } catch {
      throw new Error("POST data is not a valid JSON object: " + postData);
    }
  }

  isNavigationRequest() {
    return false;
  }

  failure() {
    return this._failureText === null ? null : { errorText: this._failureText };
  }

  async response(): Promise<Response | null> {
    return await this._response.promise;
  }

  setResponse(response: Response) {
    this._response.resolve(response);
  }

  setFailure(errorText: string) {
    this._failureText = errorText;
    this._response.resolve(null);
  }
}

/** What a `fetch` response or an `XMLHttpRequest` reports about its answer. */
type ObservedResponseInit = {
  url: string;
  status: number;
  statusText: string;
  /** The response headers the browser exposed to this document, lowercased. */
  headers: Record<string, string>;
  body: RecordedBody;
};

class ObservedResponse implements Response {
  private readonly _finished = deferred<null>();

  constructor(
    private readonly _request: ObservedRequest,
    private readonly _init: ObservedResponseInit
  ) {}

  url() {
    return this._init.url;
  }

  status() {
    return this._init.status;
  }

  statusText() {
    return this._init.statusText;
  }

  /** Pinned client/network.ts Response.ok, which also counts status 0. */
  ok() {
    return (
      this._init.status === 0 ||
      (this._init.status >= 200 && this._init.status <= 299)
    );
  }

  headers() {
    return { ...this._init.headers };
  }

  async allHeaders() {
    return this.headers();
  }

  async headersArray() {
    return headersArray(this._init.headers);
  }

  async headerValue(name: string) {
    return headerValue(this._init.headers, name);
  }

  async headerValues(name: string) {
    const value = await this.headerValue(name);
    return value === null ? [] : [value];
  }

  async body(): Promise<Uint8Array> {
    return await this._init.body.read();
  }

  async text() {
    return new TextDecoder().decode(await this.body());
  }

  async json(): Promise<unknown> {
    return JSON.parse(await this.text());
  }

  async finished(): Promise<null> {
    return await this._finished.promise;
  }

  request(): Request {
    return this._request;
  }

  /** Reports that the body has ended, which is what `finished()` waits for. */
  markFinished(): void {
    this._finished.resolve(null);
  }
}

/**
 * The one observation of a window's `fetch` and `XMLHttpRequest`. Every `Page`
 * created for the same window shares it: a second wrapper would wrap the first
 * one's proxy, and unsubscribing in the order they were installed would then
 * leave that proxy behind for good.
 */
export const networkObservationFor = perWindow(
  (browserWindow) => new NetworkObservation(browserWindow)
);

/**
 * Reports the `fetch` and `XMLHttpRequest` calls the document makes as
 * Playwright's four network events, for as long as something is subscribed.
 *
 * Playwright observes requests in the browser process, so it sees every
 * resource and every realm. This observation replaces `window.fetch` and
 * `XMLHttpRequest.prototype.open`, `setRequestHeader` and `send`, so it sees
 * this realm's `fetch` calls made after the wrappers were installed and its
 * `XMLHttpRequest`s opened after that, and nothing else. A call is intercepted
 * once and reported to every subscriber.
 */
export class NetworkObservation {
  /**
   * The host functions this observation replaces. They are installed and
   * restored together, so one subscription is one decision about the document.
   */
  private readonly host: HostObservation<NetworkReport>;
  /** What `open` recorded for an `XMLHttpRequest` this observation saw. */
  private readonly openedRequests = new WeakMap<XMLHttpRequest, OpenedXhr>();
  /** Events not yet reported, while another one is being reported. */
  private readonly queued: [NetworkEventName, unknown][] = [];
  private reporting = false;
  /**
   * The reported requests that count for network idle and have not ended.
   * Kept while anything is subscribed, so a `networkidle` wait also sees the
   * requests reported to an earlier subscriber; emptied with the last one.
   */
  private readonly inflight = new Set<Request>();
  private readonly bodies = new BodyLog();

  constructor(private readonly window: Window & typeof globalThis) {
    const xhr = window.XMLHttpRequest.prototype as unknown as Record<
      string,
      unknown
    >;
    this.host = new HostObservation<NetworkReport>(
      [
        {
          holder: window as unknown as Record<string, unknown>,
          name: "fetch",
          intercept: (original: NativeFetch, thisArg, args) =>
            this.observeFetch(original, thisArg, args),
        },
        {
          holder: xhr,
          name: "open",
          intercept: (original: XhrOpen, thisArg, args) =>
            this.observeOpen(original, thisArg, args),
        },
        {
          holder: xhr,
          name: "setRequestHeader",
          intercept: (original: XhrSetRequestHeader, thisArg, args) =>
            this.observeSetRequestHeader(original, thisArg, args),
        },
        {
          holder: xhr,
          name: "send",
          intercept: (original: XhrSend, thisArg, args) =>
            this.observeSend(original, thisArg, args),
        },
      ],
      { onLastRelease: () => this.inflight.clear() }
    );
  }

  /** Reports to `report` until the returned release is called. */
  subscribe(report: NetworkReport): () => void {
    return this.host.subscribe(report);
  }

  /**
   * Calls `onIdle` after 500 ms with no observed request in flight, as pinned
   * server/frames.ts fires `networkidle`. Subscribes until the release is called.
   */
  observeIdle(onIdle: () => void): () => void {
    const timers = timersFor(this.window);
    let timer: number | undefined;
    const stopTimer = () => {
      timers.clearTimeout(timer);
      timer = undefined;
    };
    const startTimer = () => {
      timer = timers.setTimeout(() => {
        timer = undefined;
        onIdle();
      }, NETWORK_IDLE_TIMEOUT);
    };
    // Another resource's completion restarts a running timer but never holds
    // it; the fetch/XHR entries are already accounted for by the observation.
    const resources = new this.window.PerformanceObserver((list) => {
      const other = list
        .getEntriesByType("resource")
        .some(
          (entry) =>
            !["fetch", "xmlhttprequest"].includes(
              (entry as PerformanceResourceTiming).initiatorType
            )
        );
      if (!other || timer === undefined) return;
      stopTimer();
      startTimer();
    });
    // `emit` has updated the in-flight set before this runs.
    const release = this.subscribe(() => {
      if (this.inflight.size > 0) stopTimer();
      else if (timer === undefined) startTimer();
    });
    resources.observe({ type: "resource" });
    if (this.inflight.size === 0) startTimer();
    return () => {
      resources.disconnect();
      stopTimer();
      release();
    };
  }

  /**
   * Reports `event` once every subscriber has seen the ones before it. A
   * listener runs inside the call it hears of, so a request it makes itself
   * would otherwise reach the listeners after it first.
   */
  private emit(event: NetworkEventName, payload: unknown) {
    // Pinned server/network.ts `_isFavicon` excludes favicons from networkidle.
    if (event === "request") {
      const request = payload as Request;
      if (!request.url().endsWith("/favicon.ico")) this.inflight.add(request);
    } else if (event === "requestfinished" || event === "requestfailed")
      this.inflight.delete(payload as Request);
    this.queued.push([event, payload]);
    if (this.reporting) return;
    this.reporting = true;
    try {
      while (this.queued.length) this.host.report(...this.queued.shift()!);
    } finally {
      this.reporting = false;
    }
  }

  private observeFetch(
    original: NativeFetch,
    thisArg: unknown,
    args: unknown[]
  ): unknown {
    const input = args[0] as NativeRequest;
    let init = args[1] as NativeRequestInit;
    // Headers given as an iterator can be read only once, and both the
    // Request below and the call read them.
    if (typeof (init?.headers as { next?: unknown })?.next === "function") {
      const entries = init!.headers as Iterable<[string, string]>;
      init = { ...init, headers: Array.from(entries) };
      args = [input, init];
    }
    let request: NativeRequest;
    try {
      // Pinned Fetch: `fetch(input, init)` starts by constructing this same
      // Request, so it has the URL, method and headers that reach the network.
      // That uses up the body of a `Request` input, unless `init` has its own.
      const copied = typeof input?.clone === "function" && init?.body == null;
      request = new this.window.Request(copied ? input.clone() : input, init);
      // Unread, the copy would keep all that the call sends, and the page
      // could not cancel its stream.
      if (copied) request.body?.cancel().catch(() => {});
    } catch {
      // `fetch` reports a malformed input as a rejection, not as a throw.
      // Hand the call over untouched and report nothing.
      return Reflect.apply(original, thisArg, args);
    }

    const postData = readableBody(init?.body);
    // The page may have put a stub or wrapper over `fetch`, so the call goes
    // on as the page made it. A receiver the platform rejects still throws
    // here, before anything is reported, so a call that never reached the
    // network reports nothing.
    const result = Reflect.apply(
      original,
      thisArg,
      args
    ) as Promise<NativeResponse>;

    const observed = new ObservedRequest({
      url: request.url,
      method: request.method,
      headers: headersObject(request.headers),
      resourceType: "fetch",
      postData,
    });
    this.emit("request", observed);
    void this.follow(observed, result);
    return result;
  }

  private async follow(
    request: ObservedRequest,
    result: Promise<NativeResponse>
  ): Promise<void> {
    const fail = (error: unknown) => {
      body.fail(error);
      request.setFailure(failureText(error));
      this.emit("requestfailed", request);
    };
    const body = new RecordedBody(this.bodies);
    let response: ObservedResponse;
    let recording: ReadableStreamDefaultReader<Uint8Array> | undefined;
    let canceled = false;
    try {
      const native = await result;
      // Clone before the document can consume the body: the clone tees the
      // stream, so both branches still carry the whole body.
      recording = native.clone().body?.getReader();
      watchBodyCancel(this.window, native, () => {
        canceled = true;
        void recording!.cancel();
      });
      response = new ObservedResponse(request, {
        url: native.url,
        status: native.status,
        statusText: native.statusText,
        headers: headersObject(native.headers),
        body,
      });
    } catch (error) {
      fail(error);
      return;
    }
    request.setResponse(response);
    this.emit("response", response);
    // Read the recording to its end: an unread one would buffer the body
    // indefinitely, and reading it is the only way to learn when it ended.
    try {
      while (recording) {
        const { done, value } = await recording.read();
        if (done) break;
        body.add(value);
      }
      if (canceled)
        throw new this.window.DOMException(
          "The page canceled the response body.",
          "AbortError"
        );
    } catch (error) {
      fail(error);
      return;
    }
    body.end();
    response.markFinished();
    this.emit("requestfinished", request);
  }

  /**
   * Records what `open` accepted. Once the original has returned, the receiver
   * is an `XMLHttpRequest` and the URL resolves against the document base;
   * `open` has just discarded the headers set before it, which is why the
   * record starts with none.
   */
  private observeOpen(
    original: XhrOpen,
    thisArg: unknown,
    args: unknown[]
  ): unknown {
    const previous = this.openedRequests.get(thisArg as XMLHttpRequest)?.sent;
    previous?.settleIfDone();
    const result = Reflect.apply(original, thisArg, args);
    previous?.cancel();
    this.openedRequests.set(thisArg as XMLHttpRequest, {
      method: normalizeXhrMethod(String(args[0])),
      url: new URL(String(args[1]), this.window.document.baseURI).href,
      headers: new this.window.Headers(),
    });
    return result;
  }

  /** Records a header the original accepted, for `Request.headers`. */
  private observeSetRequestHeader(
    original: XhrSetRequestHeader,
    thisArg: unknown,
    args: unknown[]
  ): unknown {
    const result = Reflect.apply(original, thisArg, args);
    this.openedRequests
      .get(thisArg as XMLHttpRequest)
      ?.headers.append(String(args[0]), String(args[1]));
    return result;
  }

  /**
   * Reports the request this `send` starts and the events it produces.
   *
   * The `request` event is emitted before the original runs: a synchronous
   * `XMLHttpRequest` delivers its `load` while `send` is still on the stack,
   * so waiting for the original to return would report the response first.
   *
   * A `send` the platform is about to reject with `InvalidStateError`, and one
   * on an `XMLHttpRequest` opened before the wrappers were installed, is
   * forwarded untouched and reports nothing, so a call that never starts a
   * request leaves nothing of this observation behind.
   */
  private observeSend(
    original: XhrSend,
    thisArg: unknown,
    args: unknown[]
  ): unknown {
    const opened = this.openedRequests.get(thisArg as XMLHttpRequest);
    const xhr = thisArg as XMLHttpRequest;
    if (!opened || opened.sent || xhr.readyState !== xhr.OPENED)
      return Reflect.apply(original, thisArg, args);

    const request = new ObservedRequest({
      url: opened.url,
      method: opened.method,
      // The browser drops forbidden names such as `Cookie` from what is sent,
      // and a Request applies the same filter and joins repeated names.
      headers: headersObject(
        new this.window.Request(this.window.document.baseURI, {
          method: opened.method,
          headers: opened.headers,
        }).headers
      ),
      resourceType: "xhr",
      // `send` ignores its body for GET and HEAD, so nothing is sent.
      postData:
        opened.method === "GET" || opened.method === "HEAD"
          ? null
          : readableBody(args[0]),
    });
    let response: ObservedResponse | undefined;
    let ended = false;
    // `xhr.response` holds a partial body until the request is done, and the
    // next `open` discards it, so the body is taken once when it is done, as
    // fetch records its own. Reading waits for that, and rejects once the
    // request failed.
    const body = new RecordedBody(this.bodies);
    const respond = (): ObservedResponse => {
      if (!response) {
        response = new ObservedResponse(request, {
          url: xhr.responseURL,
          status: xhr.status,
          statusText: xhr.statusText,
          headers: parseRawHeaders(xhr.getAllResponseHeaders()),
          body,
        });
        request.setResponse(response);
        this.emit("response", response);
      }
      return response;
    };
    // Each send's listeners are removed once its request has ended, so a
    // reused XMLHttpRequest does not collect them.
    const listeners = new AbortController();
    const fail = (errorText: string) => {
      if (ended) return;
      ended = true;
      listeners.abort();
      body.fail(new Error(errorText));
      request.setFailure(errorText);
      this.emit("requestfailed", request);
    };
    const finish = () => {
      if (ended) return;
      ended = true;
      listeners.abort();
      xhrResponseBody(xhr)
        .then((bytes) => {
          body.add(bytes);
          body.end();
        })
        .catch((error: unknown) => body.fail(error));
      // A synchronous XMLHttpRequest reports no HEADERS_RECEIVED state, so its
      // response is reported here, still before the request has finished.
      respond().markFinished();
      this.emit("requestfinished", request);
    };
    opened.sent = {
      // A network error and a timeout both end with status 0, and only the
      // event not dispatched yet would tell them apart.
      settleIfDone: () => {
        if (xhr.readyState !== xhr.DONE) return;
        if (xhr.status === 0) fail("XMLHttpRequest: error");
        else finish();
      },
      cancel: () => fail("XMLHttpRequest: abort"),
    };
    const { signal } = listeners;
    xhr.addEventListener(
      "readystatechange",
      () => {
        if (xhr.readyState === xhr.HEADERS_RECEIVED) respond();
        // DONE comes before `load`, whose handlers commonly open the
        // XMLHttpRequest again; status 0 is a failure, told by its own event.
        if (xhr.readyState === xhr.DONE && xhr.status !== 0) finish();
      },
      { signal }
    );
    xhr.addEventListener("load", finish, { signal });
    for (const event of ["error", "timeout", "abort"] as const)
      xhr.addEventListener(event, () => fail(`XMLHttpRequest: ${event}`), {
        signal,
      });

    this.emit("request", request);
    try {
      return Reflect.apply(original, thisArg, args);
    } catch (error) {
      fail(failureText(error));
      throw error;
    }
  }
}

/**
 * Appends to a `Page`'s recent-request log, bounded as pinned server/page.ts
 * `addNetworkRequest` bounds it with `ensureArrayLimit`: once the log passes
 * the limit, its oldest tenth is dropped.
 */
export function recordRequest(log: Request[], request: Request): void {
  log.push(request);
  if (log.length > REQUEST_LOG_LIMIT) log.splice(0, REQUEST_LOG_LIMIT / 10);
}

/**
 * Pinned client/page.ts: a string or `RegExp` matches the observed URL, a
 * function is awaited with the `Request`/`Response` itself.
 */
export function networkPredicate<T extends { url(): string }>(
  urlOrPredicate: NetworkMatch<T>,
  urlMatches: (url: string, match: string | RegExp) => boolean
): (payload: unknown) => boolean | Promise<boolean> {
  return async (payload) => {
    const target = payload as T;
    if (typeof urlOrPredicate === "function")
      return await urlOrPredicate(target);
    return urlMatches(target.url(), urlOrPredicate);
  };
}

/** Pinned client/page.ts `trimUrl`, for the line the timeout reports. */
export function logLineFor(event: string, match: unknown): string {
  if (isRegExp(match))
    return `waiting for ${event} /${trimStringWithEllipsis(match.source, 50)}/${match.flags}`;
  if (typeof match === "string")
    return `waiting for ${event} "${trimStringWithEllipsis(match, 50)}"`;
  return `waiting for event "${event}"`;
}

function isRegExp(value: unknown): value is RegExp {
  return (
    value instanceof RegExp ||
    Object.prototype.toString.call(value) === "[object RegExp]"
  );
}

/** Pinned isomorphic/stringUtils.ts `trimStringWithEllipsis`. */
function trimStringWithEllipsis(input: string, cap: number): string {
  if (input.length <= cap) return input;
  const chars = [...input];
  if (chars.length > cap) return chars.slice(0, cap - 1).join("") + "…";
  return chars.join("");
}

/**
 * Playwright's `failure().errorText` is the browser's `net::ERR_*` code. A
 * page only sees what `fetch` rejected with: a `TypeError` whose message the
 * browser chooses, or the reason an `AbortSignal` carried. An
 * `XMLHttpRequest` carries no error at all, so it reports the name of the
 * event that ended it instead.
 */
function failureText(error: unknown): string {
  return error instanceof Error
    ? `${error.name}: ${error.message}`
    : String(error);
}
