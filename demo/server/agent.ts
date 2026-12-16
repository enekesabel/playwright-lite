import type {
  LanguageModelV3Prompt,
  LanguageModelV3ToolResultOutput,
} from "@ai-sdk/provider";
import {
  describeElement,
  isToolName,
  parseToolResult,
  tools,
  type Intent,
  type PageElement,
  type PageState,
  type ToolName,
} from "../shared/protocol.ts";
import { quotedValues } from "../shared/suggested-prompts.ts";
import {
  decide,
  JevError,
  type Answers,
  type DecisionRequest,
  type Jev,
} from "./jev.ts";
import {
  call,
  DONE_BAR,
  latestPage,
  LOWER_BAR,
  replies,
  reply,
  routeOf,
  shown,
  stopped,
  type Move,
  type Step,
  type Turn,
} from "./moves.ts";
import { scriptFor, scriptedMove } from "./scripts.ts";

const maxSteps = 10;
const maxGoalLength = 300;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function jsonRecord(value: unknown): Record<string, unknown> {
  if (isRecord(value)) return value;
  if (typeof value !== "string") return {};
  try {
    const parsed: unknown = JSON.parse(value);
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function outputValue(output: LanguageModelV3ToolResultOutput): unknown {
  switch (output.type) {
    case "text":
    case "json":
      return output.value;
    case "error-text":
      return { ok: false, error: output.value };
    default:
      return undefined;
  }
}

/** Reads the turn from the conversation CopilotKit sends: the latest user message and the tool calls after it. */
export function readTurn(prompt: LanguageModelV3Prompt): Turn {
  const start = prompt.findLastIndex((message) => message.role === "user");
  const visitor = prompt[start];
  const goal =
    visitor?.role === "user"
      ? visitor.content
          .map((part) => (part.type === "text" ? part.text : ""))
          .join("")
          .trim()
      : "";
  const steps: Step[] = [];
  const byCallId = new Map<string, Step>();
  for (const message of prompt.slice(start + 1)) {
    if (message.role !== "assistant" && message.role !== "tool") continue;
    for (const part of message.content) {
      if (part.type === "tool-call" && isToolName(part.toolName)) {
        const step: Step = {
          tool: part.toolName,
          args: jsonRecord(part.input),
          result: undefined,
        };
        steps.push(step);
        byCallId.set(part.toolCallId, step);
      }
      if (part.type === "tool-result") {
        const step = byCallId.get(part.toolCallId);
        if (step)
          step.result = parseToolResult(outputValue(part.output)) ?? {
            ok: false,
            error: "The step gave back no page state.",
          };
      }
    }
  }
  return { goal, steps };
}

export type AgentDeps = {
  /** Undefined when neither the live Jev nor the stand-in is configured. */
  jev: Jev | undefined;
  /** Spends one step of the visitor's budget; false when it is used up. */
  allowJev: () => Promise<boolean>;
};

/**
 * The agent's next move: a suggested prompt follows its script; anything else
 * asks Jev, step by step, which operation to run next and on what.
 */
export async function nextMove(turn: Turn, deps: AgentDeps): Promise<Move> {
  if (!turn.goal) return reply(replies.empty);
  const script = scriptFor(turn.goal);
  if (script) return scriptedMove(script, turn);
  if (!deps.jev) return reply(replies.unavailable);
  if (turn.goal.length > maxGoalLength) return reply(replies.tooLong);
  try {
    return await decidedMove(turn, deps.jev, deps.allowJev);
  } catch (error) {
    console.error(
      "Jev step failed:",
      error instanceof JevError ? error.message : error
    );
    return reply(replies.jevFailed);
  }
}

type ElementOperation = Exclude<ToolName, "read_page" | "go_to">;

/** What each element operation can act on. */
const targetRoles: Record<ElementOperation, readonly string[]> = {
  point_at: [
    "heading",
    "link",
    "button",
    "textbox",
    "searchbox",
    "checkbox",
    "switch",
    "radio",
    "combobox",
    "listbox",
    "tab",
    "img",
  ],
  click: ["button", "link", "tab", "menuitem"],
  fill: ["textbox", "searchbox", "spinbutton"],
  check: ["checkbox", "switch", "radio"],
  uncheck: ["checkbox", "switch"],
  select_option: ["combobox", "listbox"],
};

const operationLabels: Record<Exclude<ToolName, "read_page">, string> = {
  go_to: "Go to another page of the app, as its navigation links do.",
  point_at:
    "Point the visitor at one element: highlight it and draw a pointer at it. It shows where something is and changes nothing.",
  click: "Click a button or a link.",
  fill: "Type the text the visitor quoted into a text field.",
  check: "Tick a checkbox that is not ticked.",
  uncheck: "Untick a checkbox that is ticked.",
  select_option:
    "Choose an option in a dropdown. A closed dropdown is opened first, so its options can be read.",
};

export function candidatesFor(
  operation: ElementOperation,
  page: PageState
): PageElement[] {
  return page.elements
    .filter((element) => targetRoles[operation].includes(element.role))
    .filter((element) =>
      operation === "check"
        ? element.checked !== true
        : operation === "uncheck"
          ? element.checked === true
          : true
    )
    .slice(0, 100);
}

/** The links to other pages of the app, one per route. */
export function pageLinks(page: PageState): PageElement[] {
  const seen = new Set([page.route]);
  return page.elements.filter((element) => {
    const route = element.role === "link" ? routeOf(element.url) : undefined;
    if (!route || seen.has(route)) return false;
    seen.add(route);
    return true;
  });
}

function describeCandidate(element: PageElement) {
  return [
    describeElement(element),
    element.heading && `under "${element.heading}"`,
    element.near && `after "${element.near}"`,
    element.checked !== undefined &&
      (element.checked ? "ticked" : "not ticked"),
    element.value && `value "${element.value}"`,
    element.options?.length && `options: ${element.options.join(", ")}`,
    element.selected && `selected "${element.selected}"`,
  ]
    .filter(Boolean)
    .join("; ");
}

/** The steps as Jev reads them, newest last. The page read that starts each turn is left out. */
function historyOf(steps: readonly Step[]) {
  return steps
    .filter((step) => step.tool !== tools.readPage)
    .map((step) => ({
      operation: step.tool,
      ...(typeof step.args.element === "string"
        ? { element: step.args.element }
        : {}),
      ...(typeof step.args.option === "string"
        ? { option: step.args.option }
        : {}),
      result: step.result?.ok ? "ok" : "failed",
      ...(step.result?.ok ? { changed: step.result.changed } : {}),
    }));
}

function choiceOf(answers: Answers, id: string) {
  const answer = answers[id];
  if (answer?.type !== "choice") throw new JevError(`No choice for "${id}".`);
  return answer.choice;
}

function scoreOf(answers: Answers, id: string) {
  const answer = answers[id];
  if (answer?.type !== "noul") throw new JevError(`No score for "${id}".`);
  return answer.noul;
}

export function intentRequest(goal: string): DecisionRequest {
  return {
    state: { goal },
    questions: {
      intent: {
        type: "choice",
        instructions:
          "The goal is what a visitor asked an assistant on a web page. Does the visitor want to be shown where something is, or to have it done for them?",
        criteria: {
          show: "Show: the visitor wants to see where something is, or to be taken to it, and nothing on the page should change.",
          do: "Do: the visitor wants something on the page done for them, such as adding, changing, ticking or choosing something.",
        },
      },
    },
  };
}

export function operationRequest(
  goal: string,
  intent: Intent,
  page: PageState,
  steps: readonly Step[],
  offered: readonly Exclude<ToolName, "read_page">[]
): DecisionRequest {
  return {
    state: { goal, intent, page, history: historyOf(steps) },
    questions: {
      operation: {
        type: "choice",
        instructions:
          'Which operation moves closest to the goal? `history` lists the steps already taken, newest last. A step that changed the page has taken effect; do not choose it again unless the goal needs it a second time. Choose "none" when nothing fits or nothing is left to do.',
        criteria: {
          ...Object.fromEntries(
            offered.map((operation) => [operation, operationLabels[operation]])
          ),
          none: "No available operation fits the goal right now.",
        },
      },
      goal_met: {
        type: "noul",
        instructions:
          "Has the goal been fully achieved on the current page? Judge from `page` and `history`.",
      },
      goal_remaining: {
        type: "noul",
        instructions:
          "Does the goal still need a step that has not run yet? Judge from `history` and `page`.",
      },
    },
  };
}

function elementRequest(
  goal: string,
  steps: readonly Step[],
  operation: ElementOperation,
  candidates: readonly PageElement[]
): DecisionRequest {
  return {
    state: { goal, history: historyOf(steps), elements: candidates },
    questions: {
      target: {
        type: "choice",
        instructions: `Which element should the next step act on? The step: ${operationLabels[operation]} Each option is an element of \`elements\` in the state, matched by its \`ref\`.`,
        criteria: Object.fromEntries(
          candidates.map((element) => [element.ref, describeCandidate(element)])
        ),
      },
    },
  };
}

function pageRequest(
  goal: string,
  steps: readonly Step[],
  links: readonly PageElement[]
): DecisionRequest {
  return {
    state: { goal, history: historyOf(steps) },
    questions: {
      page: {
        type: "choice",
        instructions: "Which page of the app should the visitor go to next?",
        criteria: Object.fromEntries(
          links.map((link) => [link.ref, `${link.name} (${routeOf(link.url)})`])
        ),
      },
    },
  };
}

/** Which of `element`'s options to choose; `dropdown` is how the dropdown reads. */
function optionRequest(
  goal: string,
  steps: readonly Step[],
  element: PageElement,
  dropdown = describeElement(element)
): DecisionRequest {
  return {
    state: { goal, history: historyOf(steps), element },
    questions: {
      option: {
        type: "choice",
        instructions: `Which option of ${dropdown} should be chosen?`,
        criteria: Object.fromEntries(
          (element.options ?? []).map((option) => [option, option])
        ),
      },
    },
  };
}

/** The operations Jev may choose: those with something to act on, and only showing ones for a "show" request. */
export function offeredOperations(intent: Intent, page: PageState) {
  const operations =
    intent === "show"
      ? ([tools.goTo, tools.pointAt] as const)
      : ([
          tools.goTo,
          tools.click,
          tools.fill,
          tools.check,
          tools.uncheck,
          tools.selectOption,
        ] as const);
  return operations.filter((operation) =>
    operation === tools.goTo
      ? pageLinks(page).length > 0
      : candidatesFor(operation, page).length > 0
  );
}

function actionsOf(steps: readonly Step[]) {
  return steps.filter((step) => step.tool !== tools.readPage);
}

/** A reply that ends the turn before Jev is asked again, if one is due. */
function stopBeforeDeciding(turn: Turn, intent: Intent): Move | undefined {
  const last = turn.steps.at(-1);
  if (!last?.result?.ok) {
    const error =
      last?.result?.ok === false
        ? last.result.error
        : "The page did not answer.";
    if (last?.tool === tools.readPage) return reply(stopped(error));
    const previous = actionsOf(turn.steps).at(-2);
    if (previous && !previous.result?.ok) return reply(stopped(error));
  }
  if (intent === "show" && last?.tool === tools.pointAt && last.result?.ok)
    return reply(shown(last.args.element));
  if (turn.steps.length >= maxSteps) return reply(replies.maxSteps);
  return undefined;
}

/**
 * The dropdown the last step opened to read its options, as the page now lists
 * it: shadcn's Select shows its options only while open, in a listbox.
 */
function openedDropdown(steps: readonly Step[], page: PageState) {
  const last = steps.at(-1);
  if (
    last?.tool !== tools.selectOption ||
    last.args.option !== undefined ||
    !last.result?.ok
  )
    return undefined;
  const list = page.elements.find(
    (element) => element.role === "listbox" && element.options?.length
  );
  return list && { list, element: String(last.args.element) };
}

/** Why the turn ends when Jev chose no operation, by the Goal Loop's bars. */
function whyNone(answers: Answers, steps: readonly Step[], intent: Intent) {
  const met = scoreOf(answers, "goal_met");
  const remaining = scoreOf(answers, "goal_remaining");
  const actions = actionsOf(steps);
  const lastRan = actions.at(-1)?.result?.ok === true;
  if ((lastRan && remaining <= LOWER_BAR) || met >= DONE_BAR)
    return intent === "show"
      ? shown(
          actions.findLast((step) => step.tool === tools.pointAt)?.args.element
        )
      : replies.done;
  if (met >= LOWER_BAR) return replies.unverified;
  return actions.length === 0 ? replies.noWay : replies.stuck;
}

function sameArgs(a: Record<string, unknown>, b: Record<string, unknown>) {
  return JSON.stringify(a) === JSON.stringify(b);
}

async function decidedMove(
  turn: Turn,
  jev: Jev,
  allowJev: () => Promise<boolean>
): Promise<Move> {
  const { goal, steps } = turn;
  if (steps.length === 0) {
    if (!(await allowJev())) return reply(replies.limited);
    const intent = choiceOf(await decide(jev, intentRequest(goal)), "intent");
    return call(tools.readPage, { intent });
  }
  const intent: Intent = steps[0].args.intent === "show" ? "show" : "do";
  const stop = stopBeforeDeciding(turn, intent);
  if (stop) return stop;
  const page = latestPage(steps);
  if (!page) return reply(stopped("The page did not answer."));
  if (!(await allowJev())) return reply(replies.limited);

  // A dropdown opened to read its options: only which option is left to ask.
  const opened = openedDropdown(steps, page);
  if (opened) {
    const option = choiceOf(
      await decide(
        jev,
        optionRequest(goal, steps, opened.list, opened.element)
      ),
      "option"
    );
    return call(tools.selectOption, {
      ref: opened.list.ref,
      element: opened.element,
      option,
    });
  }

  const offered = offeredOperations(intent, page);
  const stage1 = await decide(
    jev,
    operationRequest(goal, intent, page, steps, offered)
  );
  const operation = choiceOf(stage1, "operation");
  if (operation === "none") return reply(whyNone(stage1, steps, intent));
  const move = await argumentsFor(
    operation as (typeof offered)[number],
    turn,
    page,
    jev
  );
  const last = steps.at(-1);
  if (
    move.kind === "call" &&
    last?.tool === move.tool &&
    sameArgs(last.args, move.args) &&
    last.result?.ok &&
    !last.result.changed
  )
    return reply(replies.noChange);
  return move;
}

/** The second stage: what the chosen operation acts on, and with which value. */
async function argumentsFor(
  operation: Exclude<ToolName, "read_page">,
  { goal, steps }: Turn,
  page: PageState,
  jev: Jev
): Promise<Move> {
  if (operation === tools.goTo) {
    const links = pageLinks(page);
    const ref = choiceOf(
      await decide(jev, pageRequest(goal, steps, links)),
      "page"
    );
    const link = links.find((element) => element.ref === ref)!;
    return call(tools.goTo, {
      url: routeOf(link.url),
      element: describeElement(link),
      ref: link.ref,
    });
  }

  let text: string | undefined;
  if (operation === tools.fill) {
    const values = quotedValues(goal);
    if (values.length === 0) return reply(replies.needText);
    text = values[steps.filter((step) => step.tool === tools.fill).length];
    if (text === undefined) return reply(replies.textUsed);
  }

  const candidates = candidatesFor(operation, page);
  const ref = choiceOf(
    await decide(jev, elementRequest(goal, steps, operation, candidates)),
    "target"
  );
  const element = candidates.find((candidate) => candidate.ref === ref)!;
  const args = { ref, element: describeElement(element) };
  if (operation === tools.fill) return call(operation, { ...args, text });
  if (operation === tools.selectOption) {
    // A closed shadcn Select lists no options: open it, and choose on the next step.
    if (!element.options?.length) return call(operation, args);
    const option = choiceOf(
      await decide(jev, optionRequest(goal, steps, element)),
      "option"
    );
    return call(operation, { ...args, option });
  }
  return call(operation, args);
}
