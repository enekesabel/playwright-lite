import assert from "node:assert/strict";
import test from "node:test";
import { createDemoHandler } from "./handler.ts";
import { memoryLimiter } from "./limiter.ts";

const page = "https://demo.example";
const handler = createDemoHandler({
  allowedOrigins: [page],
  jev: undefined,
  limiter: memoryLimiter({ limit: 10, windowMs: 1000 }),
  maxBodyBytes: 1024,
});

function request(
  path: string,
  init: RequestInit & { origin?: string | null } = {}
) {
  const headers = new Headers(init.headers);
  const origin = init.origin === undefined ? page : init.origin;
  if (origin) headers.set("origin", origin);
  return handler(
    new Request(`https://runtime.example/api/copilotkit${path}`, {
      ...init,
      headers,
    })
  );
}

test("an allowed page gets the runtime's answer with CORS headers", async () => {
  const response = await request("/info");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), page);
});

test("a preflight from an allowed page allows POSTs of JSON", async () => {
  const response = await request("/agent/default/run", {
    method: "OPTIONS",
    headers: {
      "access-control-request-method": "POST",
      "access-control-request-headers": "content-type",
    },
  });
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("access-control-allow-origin"), page);
  assert.match(response.headers.get("access-control-allow-methods")!, /POST/);
  assert.equal(
    response.headers.get("access-control-allow-headers"),
    "content-type"
  );
});

test("another origin, or none, is refused without CORS headers", async () => {
  for (const origin of ["https://elsewhere.example", null]) {
    for (const method of ["GET", "OPTIONS"]) {
      const response = await request("/info", { method, origin });
      assert.equal(response.status, 403, `${method} from ${origin}`);
      assert.equal(response.headers.get("access-control-allow-origin"), null);
    }
  }
});

test("a method the chat never uses is refused", async () => {
  const response = await request("/info", { method: "DELETE" });
  assert.equal(response.status, 405);
});

test("a body over the limit is refused before the runtime reads it", async () => {
  const body = JSON.stringify({ padding: "x".repeat(2048) });
  const declared = await request("/agent/default/run", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
  });
  assert.equal(declared.status, 413);
  assert.equal(declared.headers.get("access-control-allow-origin"), page);

  const streamed = await request("/agent/default/run", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: new Blob([body]).stream(),
    // @ts-expect-error Node's fetch needs this for a streamed body.
    duplex: "half",
  });
  assert.equal(streamed.status, 413);
});
