import assert from "node:assert/strict";
import test from "node:test";
import {
  choosePacing,
  fastPacing,
  pacing,
  reducedMotionPacing,
  typingTimeout,
} from "./pacing.ts";

const choose = (options: Partial<Parameters<typeof choosePacing>[0]>) =>
  choosePacing({ reducedMotion: false, dev: false, search: "", ...options });

test("the demo paces every step, typing a character at a time like a person", () => {
  assert.equal(choose({}), pacing);
  for (const [name, ms] of Object.entries(pacing))
    assert.ok(ms > 0, `${name} is paced`);
  assert.ok(pacing.typeDelay >= 40 && pacing.typeDelay <= 150);
});

test("reduced motion shortens the pointer's glide and the click cue, and keeps the typing and the pauses", () => {
  assert.equal(choose({ reducedMotion: true }), reducedMotionPacing);
  assert.ok(reducedMotionPacing.pointerMove < pacing.pointerMove);
  assert.ok(reducedMotionPacing.clickCue < pacing.clickCue);
  assert.equal(reducedMotionPacing.typeDelay, pacing.typeDelay);
  assert.equal(reducedMotionPacing.pointerRest, pacing.pointerRest);
  assert.equal(reducedMotionPacing.afterCue, pacing.afterCue);
  assert.equal(reducedMotionPacing.betweenSteps, pacing.betweenSteps);
});

test("only a development build runs fast, and only when the page asks", () => {
  assert.equal(choose({ dev: true, search: "?pace=fast" }), fastPacing);
  assert.equal(
    choose({ dev: true, search: "?runtime=x&pace=fast", reducedMotion: true }),
    fastPacing
  );
  assert.equal(choose({ dev: false, search: "?pace=fast" }), pacing);
  assert.equal(choose({ dev: true, search: "?pace=slow" }), pacing);
});

test("typing gets the action timeout on top of its own delays", () => {
  assert.equal(
    typingTimeout("Call the bank", pacing, 5_000),
    5_000 + 13 * pacing.typeDelay
  );
  assert.equal(typingTimeout("Call the bank", fastPacing, 5_000), 5_000);
});
