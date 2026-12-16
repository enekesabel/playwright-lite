import "./telemetry-off.ts";
import {
  CopilotRuntime,
  createCopilotRuntimeHandler,
} from "@copilotkit/runtime/v2";
import { copilotKitAgent } from "./copilotkit-agent.ts";
import type { Jev } from "./jev.ts";
import { allow, clientKey, type RateLimiter } from "./limiter.ts";

export type DemoHandlerOptions = {
  /** The pages that may use the agent, such as `https://enekesabel.github.io`. */
  allowedOrigins: readonly string[];
  /** Undefined when the live agent is off: only suggested prompts then work. */
  jev: Jev | undefined;
  /** Counts each visitor's Jev steps; without one, as locally, there is no limit. */
  limiter?: RateLimiter;
  basePath?: string;
  maxBodyBytes?: number;
};

/** The origins in a comma-separated list, such as `ALLOWED_ORIGINS`. */
export function parseOrigins(list: string | undefined) {
  return (list ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
}

/** A chat run carries the whole conversation, each step's page snapshot included, about 13 KB a task; this bounds it. */
const defaultMaxBodyBytes = 1024 * 1024;

const allowedMethods = ["GET", "POST", "OPTIONS"];

/**
 * The demo's CopilotKit runtime as a fetch handler, so the same function
 * serves the local Node server and a Vercel function. It answers only pages
 * from `allowedOrigins`, the page being on another origin: the chat runs on a
 * static site and the runtime elsewhere. The browser enforces that for other
 * sites; a client that forges `Origin` still meets the rate limit and the
 * provider's spending cap.
 */
export function createDemoHandler({
  allowedOrigins,
  jev,
  limiter,
  basePath = "/api/copilotkit",
  maxBodyBytes = defaultMaxBodyBytes,
}: DemoHandlerOptions) {
  const copilot = createCopilotRuntimeHandler({
    runtime: new CopilotRuntime({
      // One agent per request: an agent refuses a second concurrent run.
      // Typed here because Vercel's type check resolves CopilotKit's types without it.
      agents: ({ request }: { request: Request }) => ({
        default: copilotKitAgent({
          jev,
          allowJev: async () =>
            !limiter || (await allow(limiter, clientKey(request))),
        }),
      }),
    }),
    basePath,
    // What CopilotKit's chat sends, found by the cross-origin spike: GET /info,
    // and POSTs of JSON, which need a preflight.
    cors: {
      origin: [...allowedOrigins],
      allowMethods: allowedMethods,
      allowHeaders: ["content-type"],
      maxAge: 600,
    },
    activateChannels: false,
  });

  return async (request: Request): Promise<Response> => {
    const origin = request.headers.get("origin");
    if (!origin || !allowedOrigins.includes(origin))
      return refusal(403, "This page may not use the demo agent.");
    if (!allowedMethods.includes(request.method))
      return refusal(405, "Method not allowed.", origin);
    if (request.method !== "POST") return copilot(request);
    // shortcut: reads the whole body before checking its size; Vercel caps bodies at 4.5 MB first.
    const body = await request.arrayBuffer();
    if (body.byteLength > maxBodyBytes)
      return refusal(413, "The request is too large.", origin);
    return copilot(
      new Request(request.url, {
        method: request.method,
        headers: request.headers,
        body,
        signal: request.signal,
      })
    );
  };
}

/** An error the browser can read when the page is allowed, and only then. */
function refusal(status: number, error: string, origin?: string) {
  const headers = new Headers({ "Content-Type": "application/json" });
  if (origin) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Vary", "Origin");
  }
  return new Response(JSON.stringify({ error }), { status, headers });
}
