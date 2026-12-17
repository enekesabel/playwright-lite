import assert from "node:assert/strict";
import test from "node:test";
import {
  decisionBody,
  decisionLimits,
  jevModel,
  jevUrl,
  JevError,
  liveJev,
  readAnswers,
  type DecisionRequest,
} from "./jev.ts";

const request: DecisionRequest = {
  state: { goal: "Add a task" },
  questions: {
    operation: {
      type: "choice",
      instructions: "Which operation?",
      criteria: { fill: "Type", none: "Nothing" },
    },
    goal_met: { type: "noul", instructions: "Met?" },
  },
};

test("every body names the fixed model and only the request's state and questions", () => {
  const body = decisionBody({
    ...request,
    model: "someone/else",
  } as DecisionRequest);
  assert.deepEqual(Object.keys(body).sort(), ["model", "questions", "state"]);
  assert.equal(body.model, jevModel);
});

test("a request past a cap is never sent", () => {
  const choice = (count: number) => ({
    type: "choice" as const,
    instructions: "Pick",
    criteria: Object.fromEntries(
      Array.from({ length: count }, (_, i) => [`o${i}`, "option"])
    ),
  });
  const questions = (count: number) =>
    Object.fromEntries(
      Array.from({ length: count }, (_, i) => [`q${i}`, choice(2)])
    );
  assert.throws(
    () =>
      decisionBody({
        state: {},
        questions: questions(decisionLimits.questions + 1),
      }),
    JevError
  );
  assert.throws(() => decisionBody({ state: {}, questions: {} }), JevError);
  assert.throws(
    () =>
      decisionBody({
        state: {},
        questions: { q: choice(decisionLimits.options + 1) },
      }),
    JevError
  );
  assert.throws(
    () =>
      decisionBody({
        state: { page: "x".repeat(decisionLimits.bodyBytes) },
        questions: questions(1),
      }),
    JevError
  );
});

test("answers are read only when they answer what was asked", () => {
  const answer = (answers: unknown) =>
    readAnswers(request, { model: jevModel, answers });
  assert.deepEqual(
    answer({
      operation: { type: "choice", choice: "fill", confidence: 0.9 },
      goal_met: { type: "noul", noul: 0.2 },
    }),
    {
      operation: { type: "choice", choice: "fill" },
      goal_met: { type: "noul", noul: 0.2 },
    }
  );
  for (const answers of [
    { operation: { type: "choice", choice: "click" } },
    {
      operation: { type: "choice", choice: "toString" },
      goal_met: { type: "noul", noul: 0 },
    },
    {
      operation: { type: "choice", choice: "fill" },
      goal_met: { type: "noul", noul: 1.5 },
    },
    {
      operation: { type: "noul", noul: 1 },
      goal_met: { type: "noul", noul: 1 },
    },
  ])
    assert.throws(() => answer(answers), JevError, JSON.stringify(answers));
  assert.throws(() => readAnswers(request, "not json"), JevError);
});

test("the live client posts the body with the key as bearer, and keeps the key out of errors", async () => {
  const sent: { url: string; init: RequestInit }[] = [];
  const key = "sk-test-key";
  const jev = liveJev(key, {
    fetch: async (url, init) => {
      sent.push({ url: String(url), init: init! });
      return new Response("upstream says no " + key, { status: 402 });
    },
  });
  const body = decisionBody(request);
  await assert.rejects(jev(body), (error: Error) => {
    assert.ok(error instanceof JevError);
    assert.ok(!error.message.includes(key));
    return true;
  });
  assert.equal(sent[0].url, jevUrl);
  assert.equal(
    new Headers(sent[0].init.headers).get("authorization"),
    `Bearer ${key}`
  );
  assert.deepEqual(JSON.parse(String(sent[0].init.body)), body);
});
