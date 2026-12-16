import assert from "node:assert/strict";
import test from "node:test";
import { allow, clientKey, memoryLimiter } from "./limiter.ts";

test("a key gets its budget once per window", async () => {
  let now = 0;
  const limiter = memoryLimiter({ limit: 2, windowMs: 1000, now: () => now });
  assert.deepEqual(
    [await limiter.take("a"), await limiter.take("a"), await limiter.take("a")],
    [true, true, false]
  );
  assert.equal(await limiter.take("b"), true);
  now = 1000;
  assert.equal(await limiter.take("a"), true);
});

test("a limiter that fails refuses", async () => {
  const broken = {
    take: async () => {
      throw new Error("store unreachable");
    },
  };
  assert.equal(await allow(broken, "a"), false);
});

test("the key is the first forwarded address, hashed", () => {
  const key = (forwarded?: string) =>
    clientKey(
      new Request("https://runtime.example", {
        headers: forwarded ? { "x-forwarded-for": forwarded } : {},
      })
    );
  assert.equal(key("203.0.113.7, 10.0.0.1"), key("203.0.113.7"));
  assert.notEqual(key("203.0.113.7"), key("203.0.113.8"));
  assert.match(key("203.0.113.7"), /^[0-9a-f]{64}$/);
  assert.equal(key(), key("unknown"));
});
