import "./telemetry-off.ts";
import {
  BuiltInAgent,
  CopilotRuntime,
  createCopilotRuntimeHandler,
} from "@copilotkit/runtime/v2";
import type { Jev } from "./jev.ts";
import { allow, clientKey, type RateLimiter } from "./limiter.ts";
import { demoModel } from "./model.ts";

export type DemoHandlerOptions = {
  /** The pages that may use the agent, such as `https://enekesabel.github.io`. */
  allowedOrigins: readonly string[];
  /** Undefined when the live agent is off: only suggested prompts then work. */
  jev: Jev | undefined;
  limiter: RateLimiter;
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

/** A chat run carries the whole conversation, page states included; this bounds it. */
const defaultMaxBodyBytes = 256 * 1024;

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
        default: new BuiltInAgent({
          model: demoModel({
            jev,
            allowJev: () => allow(limiter, clientKey(request)),
          }),
          // Each run is one move; the browser starts the next run after a tool call.
          maxSteps: 1,
          maxRetries: 0,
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
    const body = await readBody(request, maxBodyBytes);
    if (!body) return refusal(413, "The request is too large.", origin);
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

/** The body, or undefined once it passes `limit` bytes, read no further. */
async function readBody(request: Request, limit: number) {
  if (Number(request.headers.get("content-length") ?? 0) > limit)
    return undefined;
  if (!request.body) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = request.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      return undefined;
    }
    chunks.push(value);
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}
