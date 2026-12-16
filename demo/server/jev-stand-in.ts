import type { PageState } from "../shared/protocol.ts";
import type { DecisionBody, Jev } from "./jev.ts";

/**
 * A local stand-in for Jev, for development and tests only: it answers the
 * same requests deterministically, by matching the goal's words against the
 * options, so the agent runs with no key and no cost. The runtime uses it only
 * when configured to (`JEV_STAND_IN=1` on the local server), never in place
 * of a missing key.
 */
export const standInJev: Jev = async ({ state, questions }: DecisionBody) => {
  const goal = String(state.goal ?? "");
  const answers: Record<string, unknown> = {};
  for (const [id, question] of Object.entries(questions)) {
    if (question.type === "noul") {
      answers[id] = { type: "noul", noul: score(id, state) };
      continue;
    }
    const options = Object.keys(question.criteria);
    const choice =
      id === "intent"
        ? intentOf(goal)
        : id === "operation"
          ? operationFor(state, options)
          : bestMatch(goal, question.criteria);
    answers[id] = { type: "choice", choice };
  }
  return { model: "local-stand-in", answers };
};

const ignoredWords = new Set(
  "a an the to me my i on in of for and is it this that please page can you do what where with as at be show".split(
    " "
  )
);

function words(text: string) {
  return (text.toLowerCase().match(/[a-z0-9]+/g) ?? [])
    .filter((word) => !ignoredWords.has(word))
    .map((word) => (word.length > 3 ? word.replace(/s$/, "") : word));
}

/** The goal without the text it quotes, which is typed, not looked for. */
function unquoted(goal: string) {
  return goal.replace(/"[^"]*"|“[^”]*”/g, " ");
}

function overlap(goal: string, text: string) {
  const wanted = new Set(words(unquoted(goal)));
  return words(text).filter((word) => wanted.has(word)).length;
}

function intentOf(goal: string) {
  return /^\s*(show|where|find|point|highlight)\b|\bwhere\b/i.test(goal)
    ? "show"
    : "do";
}

/** Roles a tie goes to, first to last. */
const preferredRoles = [
  "heading",
  "button",
  "textbox",
  "checkbox",
  "combobox",
  "link",
];

function rank(description: string) {
  const role = description.split(/[ ;]/)[0];
  const index = preferredRoles.indexOf(role);
  return index < 0 ? preferredRoles.length : index;
}

/**
 * The option whose name best matches the goal: words it shares count, words
 * the goal lacks count against it, and the words around it count a little.
 */
function bestMatch(goal: string, criteria: Record<string, string>) {
  let best = Object.keys(criteria)[0];
  let bestScore = -Infinity;
  for (const [key, description] of Object.entries(criteria)) {
    const [own, ...context] = description.split(";");
    const name = /"([^"]*)"/.exec(own)?.[1] ?? own;
    const hits = overlap(goal, name);
    const points =
      3 * hits -
      Math.max(0, words(name).length - hits) +
      0.5 * overlap(goal, context.join(" "));
    if (
      points > bestScore ||
      (points === bestScore && rank(description) < rank(criteria[best]))
    ) {
      best = key;
      bestScore = points;
    }
  }
  return best;
}

type HistoryEntry = { operation?: string; result?: string };

function history(state: Record<string, unknown>): HistoryEntry[] {
  return Array.isArray(state.history) ? state.history : [];
}

function done(state: Record<string, unknown>, operation: string) {
  return history(state).some(
    (step) => step.operation === operation && step.result === "ok"
  );
}

/** The operation a goal's verb asks for. */
function verbOperation(goal: string) {
  const text = unquoted(goal).toLowerCase();
  if (/\b(add|create|new|type|write|enter|rename)\b/.test(text)) return "fill";
  if (/\b(uncheck|untick|turn off|disable|unmark)\b/.test(text))
    return "uncheck";
  if (/\b(check|tick|mark|complete|finish|turn on|enable)\b/.test(text))
    return "check";
  if (/\b(select|choose|switch|set|change|pick)\b/.test(text))
    return "select_option";
  if (/\b(click|press)\b/.test(text)) return "click";
  if (/\b(go|open|navigate|visit)\b/.test(text)) return "go_to";
  return undefined;
}

/** The operation that finishes the goal. */
function finalOperation(state: Record<string, unknown>) {
  if (state.intent === "show") return "point_at";
  const verb = verbOperation(String(state.goal ?? ""));
  return verb === "fill" ? "click" : verb;
}

function score(id: string, state: Record<string, unknown>) {
  const final = finalOperation(state);
  const met = final !== undefined && done(state, final) ? 1 : 0;
  return id === "goal_remaining" ? 1 - met : met;
}

/** Whether the page names the goal's page among its links, and it is not the current one. */
function namesAnotherPage(goal: string, page: PageState | undefined) {
  return (page?.elements ?? []).some(
    (element) =>
      element.role === "link" &&
      element.url?.includes("#") &&
      !element.url.endsWith(page!.route) &&
      overlap(goal, element.name) > 0
  );
}

/** The roles each operation acts on, as the agent offers them. */
const operationRoles: Record<string, readonly string[]> = {
  click: ["button", "link"],
  fill: ["textbox", "searchbox"],
  check: ["checkbox"],
  uncheck: ["checkbox"],
  select_option: ["combobox"],
};

function operationFor(state: Record<string, unknown>, offered: string[]) {
  const goal = String(state.goal ?? "");
  const page = state.page as PageState | undefined;
  // An operation fits when the page has an element for it that the goal names.
  const can = (operation: string) =>
    offered.includes(operation) &&
    (operationRoles[operation] === undefined ||
      (page?.elements ?? []).some(
        (element) =>
          operationRoles[operation].includes(element.role) &&
          overlap(goal, element.name) > 0
      ));
  const goElsewhere = can("go_to") && !done(state, "go_to") ? "go_to" : "none";
  const verb = state.intent === "show" ? undefined : verbOperation(goal);
  const next = verb === "fill" && done(state, "fill") ? "click" : verb;
  // A goal done here, or one this page has the element for, stays on this page,
  // even when its words also name another page, as "the project" names Projects.
  if (next !== undefined && next !== "go_to") {
    if (done(state, next)) return "none";
    if (can(next)) return next;
  }
  if (namesAnotherPage(goal, page) && goElsewhere === "go_to") return "go_to";
  if (state.intent === "show")
    return can("point_at") && !done(state, "point_at") ? "point_at" : "none";
  if (next === undefined || next === "go_to") return "none";
  return goElsewhere;
}
