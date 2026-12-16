import assert from "node:assert/strict";
import test from "node:test";
import { allow, jevStepsPerHour } from "./limiter.ts";
import {
  deployedLimiter,
  upstashLimiter,
  type Counter,
} from "./upstash-limiter.ts";

/** A store that answers each `limit` call with the next of `answers`, and records the keys it was asked for. */
function fakeStore(
  ...answers: (Awaited<ReturnType<Counter["limit"]>> | Error)[]
) {
  const keys: string[] = [];
  const counter: Counter = {
    async limit(key) {
      keys.push(key);
      const answer = answers.shift();
      if (!answer) throw new Error("The fake store has no more answers.");
      if (answer instanceof Error) throw answer;
      return answer;
    },
  };
  return { counter, keys };
}

test("a step is allowed while the store counts it within the budget", async () => {
  const { counter, keys } = fakeStore({ success: true }, { success: false });
  const limiter = upstashLimiter(counter);
  assert.equal(await allow(limiter, "visitor"), true);
  assert.equal(await allow(limiter, "visitor"), false);
  assert.deepEqual(keys, ["visitor", "visitor"]);
});

test("a store that fails refuses the step, its fail-open timeout included", async () => {
  const unreachable = fakeStore(new Error("fetch failed"));
  assert.equal(await allow(upstashLimiter(unreachable.counter), "a"), false);
  const timedOut = fakeStore({ success: true, reason: "timeout" });
  assert.equal(await allow(upstashLimiter(timedOut.counter), "a"), false);
});

test("the deployed limiter counts in the store the Marketplace variables name", async () => {
  for (const [url, token] of [
    ["KV_REST_API_URL", "KV_REST_API_TOKEN"],
    ["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN"],
  ]) {
    const opened: string[][] = [];
    const { counter } = fakeStore({ success: true });
    const limiter = deployedLimiter(
      { [url]: "https://store.example", [token]: "store-token" },
      (...args) => {
        opened.push(args);
        return counter;
      }
    );
    assert.equal(await allow(limiter, "a"), true, url);
    assert.deepEqual(opened, [["https://store.example", "store-token"]], url);
  }
});

test("without a store, the deployed limiter refuses, except under vercel dev", async () => {
  const neverOpened = () => assert.fail("No store is configured.");
  for (const env of [
    {},
    { VERCEL_ENV: "production" },
    { VERCEL_ENV: "preview" },
  ])
    assert.equal(
      await allow(deployedLimiter(env, neverOpened), "a"),
      false,
      JSON.stringify(env)
    );

  const local = deployedLimiter({ VERCEL_ENV: "development" }, neverOpened);
  for (let step = 0; step < jevStepsPerHour; step += 1)
    assert.equal(await allow(local, "a"), true);
  assert.equal(await allow(local, "a"), false);
});
