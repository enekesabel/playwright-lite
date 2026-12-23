declare module "virtual:playwright-lite-injected" {
  type InjectedScriptOptions = {
    browserName: string;
    customEngines: Array<{ name: string; source: string }>;
    frameSeq: number;
    isUnderTest: boolean;
    isUtilityWorld: boolean;
    sdkLanguage: string;
    shouldPrependErrorPrefix: boolean;
    stableRafCount: number;
    testIdAttributeName: string;
  };

  export type ParsedSelector = {
    parts: Array<{ name: string; body: unknown }>;
    capture?: number;
  };

  export function parseAriaSnapshot(text: string): unknown;

  /** Pinned isomorphic/selectorParser.ts `parseSelector`; throws on invalid input. */
  export function parseSelector(selector: string): ParsedSelector;

  /** Pinned isomorphic/locatorGenerators.ts `asLocator`; returns the selector itself for invalid input. */
  export function asLocator(lang: "javascript", selector: string): string;

  export function getByTestIdSelector(
    testIdAttributeName: string,
    testId: string | RegExp
  ): string;

  export type ElementStateResult =
    | { matches: true; received: string }
    | { matches: false; received: string }
    | { matches: false; received: "error:notconnected" };

  export class InjectedScript {
    constructor(browserWindow: Window, options: InjectedScriptOptions);
    ariaSnapshot(
      node: Element,
      options: {
        boxes?: boolean;
        depth?: number;
        mode: "ai" | "default";
      }
    ): string;
    ariaSnapshotJSON(
      node: Element,
      options: Parameters<InjectedScript["ariaSnapshot"]>[1]
    ): { json: unknown[] };
    documentContent(includeShadow: boolean): string;
    parseSelector(selector: string): ParsedSelector;
    querySelector(
      selector: ParsedSelector,
      root: Node,
      strict?: boolean
    ): Element | undefined;
    querySelectorAll(selector: ParsedSelector, root: Node): Element[];
    strictModeViolationError(
      selector: ParsedSelector,
      matches: Element[]
    ): Error;
    setInputFiles(
      node: Node,
      payloads: { name: string; mimeType: string; buffer: string }[]
    ): string | undefined;
    elementState(
      node: Element,
      state: "visible" | "hidden" | "enabled" | "disabled" | "editable",
      frameVisible: boolean
    ): ElementStateResult;
    previewNode(node: Node): string;
    generateSelectorSimple(targetElement: Element): string;
    setHighlights(
      highlights: { selector: ParsedSelector; cssStyle?: string }[]
    ): void;
    hideHighlight(): void;
    /** Pinned `viewportRatio`: one IntersectionObserver report for `element`. */
    viewportRatio(element: Element): Promise<number>;
    /** Pinned `_engines`: the selector engines by name, the custom ones evaluated by the constructor. */
    _engines: Map<string, unknown>;
    /** Pinned `UtilityScript.builtins`, read by the InjectedScript at each call. */
    utils: {
      builtins: {
        requestAnimationFrame(callback: (time: number) => void): number;
        cancelAnimationFrame(id: number): void;
      };
    };
  }
}

declare module "virtual:playwright-lite-evaluation" {
  /** Pinned `HandleOrValue`: `{ fn }` registers a value as a page binding by
   * name instead of copying it (protocol/serializers.ts,
   * isomorphic/utilityScriptSerializers.ts). */
  type HandleOrValue =
    { h: number } | { fn: string } | { fallThrough: unknown };
  export function serializeValue(
    value: unknown,
    handleSerializer: (value: unknown) => HandleOrValue
  ): unknown;
  export function parseSerializedValue(
    value: unknown,
    handles?: unknown[]
  ): unknown;
  export function serializeAsCallArgument(
    value: unknown,
    handleSerializer: (value: unknown) => HandleOrValue
  ): unknown;
  export function parseEvaluationResultValue(
    value: unknown,
    handles?: unknown[]
  ): unknown;
  /** Pinned isomorphic/utilityScriptSerializers.ts `kBindingsControllerProperty`, moved off
   * Playwright's own name by the injected plugin, and `kFunctionBindingPrefix`. */
  export const kBindingsControllerProperty: symbol;
  export const kFunctionBindingPrefix: string;
  export function isThenable(value: unknown): boolean;
  export class UtilityScript {
    constructor(global: Window & typeof globalThis, isUnderTest: boolean);
    evaluate(
      isFunction: boolean,
      returnByValue: boolean,
      expression: string,
      args: unknown[],
      handles: unknown[]
    ): unknown;
    jsonValue(value: unknown): unknown;
    /** Pinned: `jsonValue(value)`, or `undefined` for a value it cannot serialize. */
    _jsonValueNoThrow(value: unknown): unknown;
  }
}

declare module "virtual:playwright-lite-mime" {
  /** Pinned mime@4.1.0 extension (lowercase, no dot) to MIME type table. */
  export const extensionToType: ReadonlyMap<string, string>;
}

/** Pinned isomorphic/urlMatch.ts. */
declare module "virtual:playwright-lite-url-match" {
  type URLMatch = Parameters<import("@playwright/test").Page["waitForURL"]>[0];
  /** Reads a string as a glob; `undefined` and `""` match every URL. */
  export function urlMatches(
    baseURL: string | undefined,
    url: string,
    match: URLMatch | undefined
  ): boolean;
  /** Returns `url` itself when it does not resolve to a URL. */
  export function constructURLBasedOnBaseURL(
    baseURL: string | undefined,
    url: string
  ): string;
  export function isURLPattern(
    value: unknown
  ): value is Exclude<URLMatch, string | RegExp | ((url: URL) => boolean)>;
}

declare module "virtual:playwright-lite-webmcp" {
  /** Pinned injected/webMCP.ts `WebMCPScript`. */
  export class WebMCPScript {
    constructor(global: typeof globalThis);
    tools(): Promise<
      {
        name: string;
        description: string;
        inputSchema?: unknown;
        annotations?: {
          readOnly?: boolean;
          untrustedContent?: boolean;
          consequential?: boolean;
        };
      }[]
    >;
    callTool(name: string, input: object): Promise<unknown>;
  }
}

/**
 * The page globals the adapter keeps (build/playwrightInjectedPlugin.ts
 * `pageGlobalsModule`): each binding is the page's global as it was when the
 * adapter loaded, or, from `resolvePageGlobals()` on, the page's current one
 * while that is still valid. A module that uses one of these names imports it
 * from here; `eslint.config.js` rejects the bare global in `src/`. Only the
 * values are declared, so a type annotation naming one of them still means the
 * global type, and the published declarations never name this module.
 */
declare module "virtual:playwright-lite-globals" {
  export const pageGlobalNames: readonly string[];
  export function resolvePageGlobals(): void;
  /** Every binding below by name, as it is now. */
  export function pageGlobals(): Record<string, unknown>;
  export const Node: typeof globalThis.Node;
  export const Element: typeof globalThis.Element;
  export const NodeFilter: typeof globalThis.NodeFilter;
  export const HTMLElement: typeof globalThis.HTMLElement;
  export const Document: typeof globalThis.Document;
  export const ShadowRoot: typeof globalThis.ShadowRoot;
  export const MutationObserver: typeof globalThis.MutationObserver;
  export const Event: typeof globalThis.Event;
  export const CustomEvent: typeof globalThis.CustomEvent;
  export const EventTarget: typeof globalThis.EventTarget;
  export const Map: typeof globalThis.Map;
  export const Set: typeof globalThis.Set;
  export const WeakMap: typeof globalThis.WeakMap;
  export const WeakSet: typeof globalThis.WeakSet;
  export const Promise: typeof globalThis.Promise;
  export const Symbol: typeof globalThis.Symbol;
  export const Error: typeof globalThis.Error;
  export const TypeError: typeof globalThis.TypeError;
  export const RegExp: typeof globalThis.RegExp;
  export const Array: typeof globalThis.Array;
  export const Object: typeof globalThis.Object;
  export const URL: typeof globalThis.URL;
  export const Date: typeof globalThis.Date;
  export const JSON: typeof globalThis.JSON;
  export const Math: typeof globalThis.Math;
}
