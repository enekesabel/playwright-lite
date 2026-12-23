import type { WebMCP } from "@playwright/test";
import { WebMCPScript } from "virtual:playwright-lite-webmcp";
import { Error, Object, Promise } from "virtual:playwright-lite-globals";

import { deadlineDelay, deadlineExpiry, expiresAtOnce } from "./deadline";
import { AdapterTimeoutError } from "./errors";
import {
  guardLifetimeCalls,
  isTargetClosedError,
  type LifetimeCalls,
} from "./lifetime";
import type { PageImpl } from "./page";
import { validateString } from "./protocolValidation";
import { now } from "./timers";

type WebMCPTool = Awaited<ReturnType<WebMCP["tools"]>>[number];
type WebMCPToolDescription = Awaited<ReturnType<WebMCPScript["tools"]>>[number];
type TimeoutOptions = { timeout?: number };

/** Refused once the page has closed; see `guardLifetimeCalls`. */
const WEBMCP_LIFETIME_CALLS: Record<LifetimeCalls<PageWebMCP, WebMCP>, true> = {
  tools: true,
  callTool: true,
};

/**
 * `page.webmcp`: pinned server/webmcp.ts `WebMCP` for the main frame. The
 * pinned `WebMCPScript` runs in the document, through the by-value
 * evaluation `page.evaluate()` uses, where Playwright runs it in a utility
 * world. Playwright checks the browser's launch arguments for WebMCP; a
 * document cannot see them, so this checks for the entry point the script
 * reads.
 */
export class PageWebMCP implements WebMCP {
  static {
    guardLifetimeCalls(
      PageWebMCP.prototype,
      WEBMCP_LIFETIME_CALLS,
      "webMCP",
      (webmcp) => webmcp.page.lifetime
    );
  }

  constructor(
    private readonly page: PageImpl,
    /** The page's timeout for an explicit `timeout`, as the protocol checks it. */
    private readonly inputTimeout: (timeout: number | undefined) => number
  ) {}

  async tools(options: TimeoutOptions = {}): Promise<WebMCPTool[]> {
    return this.run("webMCP.tools", options, () => this.listTools());
  }

  async callTool(
    name: string,
    input?: unknown,
    options: TimeoutOptions = {}
  ): Promise<unknown> {
    // Pinned client/webmcp.ts serializes the input before the call starts,
    // so an input it cannot serialize fails first, without the API name, and
    // the tool gets the input as it was at the call.
    const sent = this.page.evaluation.snapshot(input);
    return this.run(
      "webMCP.callTool",
      options,
      async (checkpoint) => {
        const tools = await this.listTools();
        if (!tools.some((tool) => tool.name === name)) {
          const available = tools.map((tool) => tool.name);
          throw new Error(
            `No WebMCP tool named "${name}".` +
              (available.length
                ? ` Available tools: ${available.join(", ")}.`
                : " The frame does not register any WebMCP tools.")
          );
        }
        checkpoint();
        return this.page.evaluation.byValue(
          (params: { name: string; input: object }) =>
            new WebMCPScript(this.page.window).callTool(
              params.name,
              params.input
            ),
          true,
          { name, input: sent ?? {} }
        );
      },
      // The pinned client checks `name` before the server checks the timeout.
      () => (name = validateString(name, "name"))
    );
  }

  /** Pinned `assertBrowserSupport`, which each call runs first. */
  private assertSupport(): void {
    const document = this.page.window.document as { modelContext?: unknown };
    const navigator = this.page.window.navigator as { modelContext?: unknown };
    if (!(document.modelContext ?? navigator.modelContext))
      throw new Error(
        'WebMCP is not enabled. Launch the browser with the "--enable-features=WebMCP" argument.'
      );
  }

  private async listTools(): Promise<WebMCPTool[]> {
    const tools = await this.page.evaluation.byValue(
      () => new WebMCPScript(this.page.window).tools(),
      true
    );
    return tools.map(normalizeTool);
  }

  /**
   * Runs `work` against the input timeout, as the pinned progress races the
   * evaluations it awaits: a tool still running when the time is up keeps
   * running, and `checkpoint` throws once it is up, as the pinned progress
   * refuses to start an evaluation after its deadline. A result that arrives
   * after the deadline loses the race too. `validate` checks
   * the parameters first. Every error carries the API name, as the pinned
   * client adds it.
   */
  private async run<T>(
    apiName: string,
    options: TimeoutOptions,
    work: (checkpoint: () => void) => Promise<T>,
    validate?: () => void
  ): Promise<T> {
    try {
      validate?.();
      const timeout = this.inputTimeout(options.timeout);
      // The pinned task checks support at once, before its timer can fire.
      this.assertSupport();
      if (expiresAtOnce(timeout))
        throw new AdapterTimeoutError(`Timeout ${timeout}ms exceeded.`);
      // The deadline starts before the work does: synchronous work in the
      // document runs before any timer here can fire, where the pinned
      // timer runs alongside the browser's work.
      const expiresAt = deadlineExpiry(timeout);
      const timedOut = () =>
        new AdapterTimeoutError(`Timeout ${timeout}ms exceeded.`);
      let expired: AdapterTimeoutError | undefined;
      const checkExpired = () => {
        if (!expired && now() >= expiresAt) expired = timedOut();
        if (expired) throw expired;
      };
      const result = work(checkExpired);
      const delay = deadlineDelay(timeout);
      if (!delay) return await result;
      const timers = this.page.timers;
      return await new Promise<T>((resolve, reject) => {
        const timer = timers.setTimeout(() => {
          expired ??= timedOut();
          reject(expired);
        }, delay);
        result.then(
          (value) => {
            timers.clearTimeout(timer);
            try {
              checkExpired();
              resolve(value);
            } catch (error) {
              reject(error);
            }
          },
          (error: unknown) => {
            timers.clearTimeout(timer);
            reject(error);
          }
        );
      });
    } catch (error) {
      // guardLifetimeCalls names a timeout from its reason, once.
      if (
        error instanceof Error &&
        !isTargetClosedError(error) &&
        !(error instanceof AdapterTimeoutError)
      )
        error.message = `${apiName}: ${error.message}`;
      throw error;
    }
  }
}

/** Pinned server/webmcp.ts `normalizeTool`: drops `false` annotations. */
function normalizeTool(tool: WebMCPToolDescription): WebMCPTool {
  const annotations: NonNullable<WebMCPTool["annotations"]> = {};
  if (tool.annotations?.readOnly) annotations.readOnly = true;
  if (tool.annotations?.untrustedContent) annotations.untrustedContent = true;
  if (tool.annotations?.consequential) annotations.consequential = true;
  return {
    name: tool.name,
    description: tool.description,
    ...(tool.inputSchema !== undefined
      ? { inputSchema: tool.inputSchema as WebMCPTool["inputSchema"] }
      : {}),
    ...(Object.keys(annotations).length ? { annotations } : {}),
  };
}
