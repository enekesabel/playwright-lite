/**
 * Jev, TypeSafe's decision model, reached through OpenRouter's System One
 * endpoint. Jev only chooses: every question is a choice over options the
 * runtime offers, or a score from 0 to 1. The wire format follows the Goal
 * Loop's decision endpoint it was tuned on.
 */

export const jevModel = "typesafe/jev-1.13";
export const jevUrl = "https://openrouter.ai/api/v1/systemone";

export type ChoiceQuestion = {
  type: "choice";
  instructions: string;
  criteria: Record<string, string>;
};
export type NoulQuestion = { type: "noul"; instructions: string };
export type Question = ChoiceQuestion | NoulQuestion;

export type DecisionRequest = {
  state: Record<string, unknown>;
  questions: Record<string, Question>;
};

/** The body every Jev call sends, live or stand-in: the model is fixed here. */
export type DecisionBody = DecisionRequest & { model: typeof jevModel };

export type Answers = Record<
  string,
  { type: "choice"; choice: string } | { type: "noul"; noul: number }
>;

/** Asks Jev one request and resolves to its raw response, which `readAnswers` checks. */
export type Jev = (body: DecisionBody) => Promise<unknown>;

/** Caps on what one decision request may carry, so a visitor cannot make one costly. */
export const decisionLimits = {
  questions: 4,
  options: 255,
  bodyBytes: 64_000,
} as const;

export class JevError extends Error {
  override readonly name = "JevError";
}

/** The body to send for `request`, refused when it breaks a cap. */
export function decisionBody(request: DecisionRequest): DecisionBody {
  const questions = Object.values(request.questions);
  if (questions.length === 0 || questions.length > decisionLimits.questions)
    throw new JevError(
      `A decision asks 1 to ${decisionLimits.questions} questions.`
    );
  for (const question of questions) {
    if (question.type !== "choice") continue;
    const count = Object.keys(question.criteria).length;
    if (count === 0 || count > decisionLimits.options)
      throw new JevError(
        `A choice offers 1 to ${decisionLimits.options} options.`
      );
  }
  const body: DecisionBody = {
    model: jevModel,
    state: request.state,
    questions: request.questions,
  };
  if (JSON.stringify(body).length > decisionLimits.bodyBytes)
    throw new JevError("The decision request is too large.");
  return body;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * The answers in `response`, checked against what `request` asked: every
 * question answered, a choice naming one of its options, a score in 0 to 1.
 */
export function readAnswers(
  request: DecisionRequest,
  response: unknown
): Answers {
  if (
    !isRecord(response) ||
    typeof response.model !== "string" ||
    !isRecord(response.answers)
  )
    throw new JevError("Jev answered with something that is not a decision.");
  const answers: Answers = {};
  for (const [id, question] of Object.entries(request.questions)) {
    const answer = response.answers[id];
    if (!isRecord(answer) || answer.type !== question.type)
      throw new JevError(`Jev did not answer "${id}".`);
    if (question.type === "choice") {
      if (
        typeof answer.choice !== "string" ||
        !Object.hasOwn(question.criteria, answer.choice)
      )
        throw new JevError(`Jev chose an option "${id}" did not offer.`);
      answers[id] = { type: "choice", choice: answer.choice };
    } else {
      const score = answer.noul;
      if (typeof score !== "number" || !(score >= 0 && score <= 1))
        throw new JevError(`Jev gave "${id}" a score outside 0 to 1.`);
      answers[id] = { type: "noul", noul: score };
    }
  }
  return answers;
}

/** Asks `jev` and checks its answers. */
export async function decide(
  jev: Jev,
  request: DecisionRequest
): Promise<Answers> {
  return readAnswers(request, await jev(decisionBody(request)));
}

/** Jev through OpenRouter, with `apiKey` as the bearer token. The key never appears in an error. */
export function liveJev(
  apiKey: string,
  { fetch: fetchJev = fetch, timeoutMs = 15_000 } = {}
): Jev {
  return async (body) => {
    let response: Response;
    try {
      response = await fetchJev(jevUrl, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw new JevError("Jev could not be reached.");
    }
    if (!response.ok)
      throw new JevError(`Jev answered with status ${response.status}.`);
    try {
      return await response.json();
    } catch {
      throw new JevError("Jev answered with something that is not JSON.");
    }
  };
}
