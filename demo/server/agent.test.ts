import assert from "node:assert/strict";
import test from "node:test";
import type { PageState, ToolResult } from "../shared/protocol.ts";
import { nextMove, readTurn, type AgentDeps } from "./agent.ts";
import type { DecisionBody, Jev } from "./jev.ts";
import { replies, type Step, type Turn } from "./moves.ts";

const inbox: PageState = {
  route: "#/inbox",
  elements: [
    { ref: "e4", role: "link", name: "Inbox", url: "/#/inbox" },
    { ref: "e5", role: "link", name: "Projects", url: "/#/projects" },
    { ref: "e9", role: "heading", name: "Inbox" },
    { ref: "e23", role: "textbox", name: "New task" },
    {
      ref: "e26",
      role: "combobox",
      name: "Project",
      options: ["Home", "Garden", "Work"],
      selected: "Home",
    },
    { ref: "e24", role: "button", name: "Add task" },
  ],
};

const ok = (changed = true): ToolResult => ({ ok: true, changed, page: inbox });
const failed: ToolResult = { ok: false, error: "Element is not visible" };

function step(
  tool: Step["tool"],
  args: Step["args"],
  result: ToolResult
): Step {
  return { tool, args, result };
}

/** A Jev that answers each question id with the given choice or score, and records what it was asked. */
function fakeJev(answers: Record<string, string | number>) {
  const asked: DecisionBody[] = [];
  const jev: Jev = async (body) => {
    asked.push(body);
    return {
      model: "fake",
      answers: Object.fromEntries(
        Object.keys(body.questions).map((id) => [
          id,
          typeof answers[id] === "number"
            ? { type: "noul", noul: answers[id] }
            : { type: "choice", choice: answers[id] },
        ])
      ),
    };
  };
  return { jev, asked };
}

const deps = (jev: Jev | undefined, allowed = true): AgentDeps => ({
  jev,
  allowJev: async () => allowed,
});

const read = step("read_page", { intent: "do" }, ok(false));

test("without Jev, a typed request is told the live agent is off, and a suggested prompt runs its script", async () => {
  assert.deepEqual(
    await nextMove({ goal: "Add a task", steps: [] }, deps(undefined)),
    {
      kind: "reply",
      text: replies.unavailable,
    }
  );
  assert.deepEqual(
    await nextMove(
      { goal: 'Add "Call the bank" to Work', steps: [] },
      deps(undefined)
    ),
    { kind: "call", tool: "read_page", args: { intent: "do" } }
  );
});

test("with Jev live, a suggested prompt still runs its script and never asks Jev or spends the budget", async () => {
  const { jev, asked } = fakeJev({ intent: "show", operation: "none" });
  let spent = 0;
  const live: AgentDeps = {
    jev,
    allowJev: async () => {
      spent += 1;
      return true;
    },
  };
  const turn: Turn = { goal: 'Add "Call the bank" to Work', steps: [] };
  const moves = [];
  for (;;) {
    const move = await nextMove(turn, live);
    moves.push(move);
    if (move.kind === "reply") break;
    turn.steps.push(step(move.tool, move.args, ok()));
  }
  assert.deepEqual(
    moves.map((move) => (move.kind === "call" ? move.tool : move.text)),
    ["read_page", "fill", "select_option", "click", replies.done]
  );
  assert.deepEqual(turn.steps[1].args, {
    ref: "e23",
    element: 'textbox "New task"',
    text: "Call the bank",
  });
  assert.deepEqual(turn.steps[2].args, {
    ref: "e26",
    element: 'combobox "Project"',
    option: "Work",
  });
  assert.equal(asked.length, 0);
  assert.equal(spent, 0);
});

test("a visitor past their budget is told so before Jev is asked", async () => {
  const { jev, asked } = fakeJev({ intent: "do" });
  const move = await nextMove(
    { goal: "Add a task", steps: [] },
    deps(jev, false)
  );
  assert.deepEqual(move, { kind: "reply", text: replies.limited });
  assert.equal(asked.length, 0);
});

test("a fill types only quoted text, and asks for it when there is none", async () => {
  const { jev } = fakeJev({
    operation: "fill",
    goal_met: 0,
    goal_remaining: 1,
    target: "e23",
  });
  assert.deepEqual(
    await nextMove({ goal: "Add a task", steps: [read] }, deps(jev)),
    {
      kind: "reply",
      text: replies.needText,
    }
  );
  assert.deepEqual(
    await nextMove({ goal: 'Add a task "Call mum"', steps: [read] }, deps(jev)),
    {
      kind: "call",
      tool: "fill",
      args: { ref: "e23", element: 'textbox "New task"', text: "Call mum" },
    }
  );
});

test("a show request offers only showing operations and ends on its highlight", async () => {
  const { jev, asked } = fakeJev({
    operation: "point_at",
    goal_met: 0,
    goal_remaining: 1,
    target: "e9",
  });
  const showRead = step("read_page", { intent: "show" }, ok(false));
  const turn: Turn = { goal: "Where is the inbox?", steps: [showRead] };
  const move = await nextMove(turn, deps(jev));
  assert.deepEqual(move, {
    kind: "call",
    tool: "point_at",
    args: { ref: "e9", element: 'heading "Inbox"' },
  });
  const operation = asked[0].questions.operation;
  assert.equal(operation.type, "choice");
  assert.deepEqual(
    Object.keys(operation.type === "choice" ? operation.criteria : {}),
    ["go_to", "point_at", "none"]
  );

  turn.steps.push(
    step("point_at", { ref: "e9", element: 'heading "Inbox"' }, ok(false))
  );
  assert.deepEqual(await nextMove(turn, deps(jev)), {
    kind: "reply",
    text: 'Here it is: heading "Inbox".',
  });
});

test("a closed dropdown is opened first, then only its option is asked", async () => {
  const { jev, asked } = fakeJev({
    operation: "select_option",
    goal_met: 0,
    goal_remaining: 1,
    target: "e26",
    option: "Garden",
  });
  // shadcn's Select lists its options only while open.
  const closed: PageState = {
    ...inbox,
    elements: inbox.elements.map((element) =>
      element.ref === "e26" ? { ...element, options: undefined } : element
    ),
  };
  const turn: Turn = {
    goal: "Choose Garden as the project",
    steps: [step("read_page", { intent: "do" }, ok(false))],
  };
  turn.steps[0].result = { ok: true, changed: false, page: closed };
  const element = 'combobox "Project"';
  assert.deepEqual(await nextMove(turn, deps(jev)), {
    kind: "call",
    tool: "select_option",
    args: { ref: "e26", element },
  });

  const open: PageState = {
    route: "#/inbox",
    elements: [
      {
        ref: "e50",
        role: "listbox",
        name: "",
        options: ["Home", "Garden", "Work"],
        selected: "Home",
      },
    ],
  };
  turn.steps.push(
    step(
      "select_option",
      { ref: "e26", element },
      { ok: true, changed: true, page: open }
    )
  );
  asked.length = 0;
  assert.deepEqual(await nextMove(turn, deps(jev)), {
    kind: "call",
    tool: "select_option",
    args: { ref: "e50", element, option: "Garden" },
  });
  assert.deepEqual(
    asked.map((body) => Object.keys(body.questions)),
    [["option"]]
  );
});

test("the turn stops after two failed actions in a row", async () => {
  const { jev, asked } = fakeJev({});
  const click = step(
    "click",
    { ref: "e24", element: 'button "Add task"' },
    failed
  );
  const move = await nextMove(
    { goal: "Add a task", steps: [read, click, click] },
    deps(jev)
  );
  assert.deepEqual(move, {
    kind: "reply",
    text: "That step didn't work, so I stopped. Element is not visible",
  });
  assert.equal(asked.length, 0);
});

test("a step that changed nothing is not repeated", async () => {
  const { jev } = fakeJev({
    operation: "click",
    goal_met: 0,
    goal_remaining: 1,
    target: "e24",
  });
  const click = step(
    "click",
    { ref: "e24", element: 'button "Add task"' },
    ok(false)
  );
  assert.deepEqual(
    await nextMove({ goal: "Click add task", steps: [read, click] }, deps(jev)),
    { kind: "reply", text: replies.noChange }
  );
});

test("Jev choosing nothing ends the turn by the Goal Loop's bars", async () => {
  const fill = step(
    "fill",
    { ref: "e23", element: 'textbox "New task"' },
    ok()
  );
  const ask = (goal_met: number, goal_remaining: number) =>
    nextMove(
      { goal: 'Add "x"', steps: [read, fill] },
      deps(fakeJev({ operation: "none", goal_met, goal_remaining }).jev)
    );
  assert.deepEqual(await ask(0.9, 0.9), { kind: "reply", text: replies.done });
  assert.deepEqual(await ask(0.1, 0.2), { kind: "reply", text: replies.done });
  assert.deepEqual(await ask(0.5, 0.9), {
    kind: "reply",
    text: replies.unverified,
  });
  assert.deepEqual(await ask(0.1, 0.9), { kind: "reply", text: replies.stuck });
});

test("the turn is read from the conversation CopilotKit sends", () => {
  const turn = readTurn([
    { role: "system", content: "ignored" },
    { role: "user", content: [{ type: "text", text: "Earlier" }] },
    {
      role: "user",
      content: [{ type: "text", text: ' Add a task "Buy milk" ' }],
    },
    {
      role: "assistant",
      content: [
        {
          type: "tool-call",
          toolCallId: "1",
          toolName: "read_page",
          input: { intent: "do" },
        },
      ],
    },
    {
      role: "tool",
      content: [
        {
          type: "tool-result",
          toolCallId: "1",
          toolName: "read_page",
          output: { type: "text", value: JSON.stringify(ok(false)) },
        },
      ],
    },
    {
      role: "assistant",
      content: [
        {
          type: "tool-call",
          toolCallId: "2",
          toolName: "fill",
          input: '{"ref":"e23"}',
        },
      ],
    },
    {
      role: "tool",
      content: [
        {
          type: "tool-result",
          toolCallId: "2",
          toolName: "fill",
          output: {
            type: "json",
            value: { ok: true, changed: true, page: { route: 7 } },
          },
        },
      ],
    },
  ]);
  assert.equal(turn.goal, 'Add a task "Buy milk"');
  assert.deepEqual(turn.steps[0], {
    tool: "read_page",
    args: { intent: "do" },
    result: ok(false),
  });
  assert.deepEqual(turn.steps[1].args, { ref: "e23" });
  // A result that does not parse as a page state counts as a failure.
  assert.equal(turn.steps[1].result?.ok, false);
});
