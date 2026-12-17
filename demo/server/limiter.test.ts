import assert from "node:assert/strict";
import test from "node:test";
import { allow, clientKey, deployedLimiter, type Counter } from "./limiter.ts";

/** A store that answers each `limit` call with the next of `answers`, and records the keys it was asked for. */
function fakeStore(
  ...answers: (Awaited<ReturnType<Counter["limit"]>> | Error)[]
) {
  const keys: string[] = [];
  const opened: string[][] = [];
  const counter = (...args: string[]): Counter => {
    opened.push(args);
    return {
      async limit(key) {
        keys.push(key);
        const answer = answers.shift();
        if (!answer) throw new Error("The fake store has no more answers.");
        if (answer instanceof Error) throw answer;
        return answer;
      },
    };
  };
  return { counter, keys, opened };
}

const store = {
  KV_REST_API_URL: "https://store.example",
  KV_REST_API_TOKEN: "store-token",
};

test("a step is allowed while the store the Marketplace variables name counts it within the budget", async () => {
  const { counter, keys, opened } = fakeStore(
    { success: true },
    { success: false }
  );
  const limiter = deployedLimiter(store, counter);
  assert.equal(await allow(limiter, "visitor"), true);
  assert.equal(await allow(limiter, "visitor"), false);
  assert.deepEqual(keys, ["visitor", "visitor"]);
  assert.deepEqual(opened, [["https://store.example", "store-token"]]);
});

test("a store that fails refuses the step, its fail-open timeout included", async () => {
  const unreachable = fakeStore(new Error("fetch failed"));
  assert.equal(
    await allow(deployedLimiter(store, unreachable.counter), "a"),
    false
  );
  const timedOut = fakeStore({ success: true, reason: "timeout" });
  assert.equal(
    await allow(deployedLimiter(store, timedOut.counter), "a"),
    false
  );
});

test("without a store, every step is refused", async () => {
  const limiter = deployedLimiter({}, () =>
    assert.fail("No store is configured.")
  );
  assert.equal(await allow(limiter, "a"), false);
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
