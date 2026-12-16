import { tools, type Intent } from "../shared/protocol.ts";
import {
  isSuggestedMessage,
  quotedValues,
  type SuggestedMessage,
} from "../shared/suggested-prompts.ts";
import {
  call,
  latestPage,
  replies,
  reply,
  routeOf,
  shown,
  stopped,
  type Move,
  type Turn,
} from "./moves.ts";
import { describeElement, type PageElement, type PageState } from "./page.ts";

/** An element a script acts on, found on the page by its role and name. */
type Target = { role: string; name: string };

type ScriptStep =
  | { tool: typeof tools.goTo; link: string }
  | ({
      tool:
        | typeof tools.pointAt
        | typeof tools.click
        | typeof tools.check
        | typeof tools.uncheck;
    } & Target)
  | ({ tool: typeof tools.fill } & Target)
  | ({ tool: typeof tools.selectOption; option: string } & Target);

type Script = { intent: Intent; steps: ScriptStep[] };

/**
 * What each suggested prompt does, step by step. A fill types the prompt's
 * quoted text. A `go_to` is skipped when the page is already there.
 */
const scripts: Record<SuggestedMessage, Script> = {
  "Show me where to create a project": {
    intent: "show",
    steps: [
      { tool: tools.goTo, link: "Projects" },
      { tool: tools.pointAt, role: "textbox", name: "New project" },
    ],
  },
  "Open the Garden project": {
    intent: "do",
    steps: [
      { tool: tools.goTo, link: "Projects" },
      { tool: tools.click, role: "link", name: "Garden" },
    ],
  },
  'Add "Call the bank" to Work': {
    intent: "do",
    steps: [
      { tool: tools.goTo, link: "Inbox" },
      { tool: tools.fill, role: "textbox", name: "New task" },
      {
        tool: tools.selectOption,
        role: "combobox",
        name: "Project",
        option: "Work",
      },
      { tool: tools.click, role: "button", name: "Add task" },
    ],
  },
  "Mark the dentist task done": {
    intent: "do",
    steps: [
      { tool: tools.goTo, link: "Inbox" },
      { tool: tools.check, role: "checkbox", name: "Book the dentist" },
    ],
  },
  "Hide the done tasks": {
    intent: "do",
    steps: [
      { tool: tools.goTo, link: "Inbox" },
      {
        tool: tools.selectOption,
        role: "combobox",
        name: "Show",
        option: "Open",
      },
    ],
  },
  "Switch to the dark theme": {
    intent: "do",
    steps: [
      { tool: tools.goTo, link: "Settings" },
      {
        tool: tools.selectOption,
        role: "combobox",
        name: "Theme",
        option: "Dark",
      },
    ],
  },
};

export function scriptFor(message: string): Script | undefined {
  return isSuggestedMessage(message) ? scripts[message] : undefined;
}

function find(page: PageState, { role, name }: Target) {
  return page.elements.find(
    (element) => element.role === role && element.name === name
  );
}

function link(page: PageState, name: string): PageElement | undefined {
  return page.elements.find(
    (element) =>
      element.role === "link" && element.name === name && routeOf(element.url)
  );
}

/**
 * The script's next move, read from the steps the turn has taken: it starts by
 * reading the page, takes each step on the element the page now shows, and
 * stops at the first step that failed.
 */
export function scriptedMove(script: Script, turn: Turn): Move {
  const [read, ...actions] = turn.steps;
  if (!read) return call(tools.readPage, { intent: script.intent });
  const failed = turn.steps.find((step) => !step.result?.ok);
  if (failed)
    return reply(
      stopped(failed.result?.ok === false ? failed.result.error : "")
    );

  let taken = 0;
  for (const step of script.steps) {
    if (taken < actions.length) {
      if (actions[taken].tool === step.tool) taken += 1;
      // Any other mismatch is a `go_to` skipped because the page was already there.
      continue;
    }
    const page = latestPage(turn.steps)!;
    if (step.tool === tools.goTo) {
      const target = link(page, step.link);
      if (!target) return reply(stopped(`The page has no ${step.link} link.`));
      const url = routeOf(target.url);
      if (url === page.route) continue;
      return call(tools.goTo, {
        url,
        element: describeElement(target),
        ref: target.ref,
      });
    }
    const target = find(page, step);
    if (!target)
      return reply(stopped(`The page shows no ${describeElement(step)}.`));
    const args = { ref: target.ref, element: describeElement(target) };
    if (step.tool === tools.fill)
      return call(step.tool, { ...args, text: quotedValues(turn.goal)[0] });
    if (step.tool === tools.selectOption)
      return call(step.tool, { ...args, option: step.option });
    if (step.tool === tools.pointAt)
      return call(step.tool, { ...args, role: target.role, name: target.name });
    return call(step.tool, args);
  }
  const pointed = actions.findLast((step) => step.tool === tools.pointAt);
  return reply(
    script.intent === "show" ? shown(pointed?.args.element) : replies.done
  );
}
