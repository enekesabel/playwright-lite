import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";

/**
 * Serves a fetch handler from Node's HTTP server, streaming the response as
 * it is produced. It sets `x-forwarded-for` from the socket, overwriting any
 * the client sent, so the rate limit keys on the real address.
 */
export function nodeListener(handler: (request: Request) => Promise<Response>) {
  return async (incoming: IncomingMessage, outgoing: ServerResponse) => {
    const headers = new Headers();
    for (const [name, value] of Object.entries(incoming.headers)) {
      if (value === undefined) continue;
      for (const item of Array.isArray(value) ? value : [value])
        headers.append(name, item);
    }
    headers.set("x-forwarded-for", incoming.socket.remoteAddress ?? "unknown");
    const aborted = new AbortController();
    outgoing.on("close", () => aborted.abort());
    const hasBody = incoming.method !== "GET" && incoming.method !== "HEAD";
    const request = new Request(
      `http://${incoming.headers.host}${incoming.url}`,
      {
        method: incoming.method,
        headers,
        body: hasBody
          ? (Readable.toWeb(incoming) as ReadableStream)
          : undefined,
        signal: aborted.signal,
        // @ts-expect-error Node's fetch needs this for a streamed request body.
        duplex: "half",
      }
    );
    try {
      const response = await handler(request);
      outgoing.writeHead(response.status, [...response.headers]);
      if (!response.body) return outgoing.end();
      for await (const chunk of response.body) outgoing.write(chunk);
      outgoing.end();
    } catch (error) {
      console.error(error);
      if (!outgoing.headersSent) outgoing.writeHead(500);
      outgoing.end();
    }
  };
}
