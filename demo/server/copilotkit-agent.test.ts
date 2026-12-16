import assert from "node:assert/strict";
import test from "node:test";
import { readTurn } from "./copilotkit-agent.ts";

const snapshot = [
  { role: "heading", name: "Inbox", ref: "e9" },
  { role: "textbox", name: "New task", ref: "e23" },
];

const toolCall = (id: string, name: string, args: string) => ({
  id: `assistant-${id}`,
  role: "assistant" as const,
  toolCalls: [
    { id, type: "function" as const, function: { name, arguments: args } },
  ],
});

const toolResult = (id: string, content: unknown) => ({
  id: `tool-${id}`,
  role: "tool" as const,
  toolCallId: id,
  content: typeof content === "string" ? content : JSON.stringify(content),
});

test("the turn is read from the conversation CopilotKit sends", () => {
  const page = { ok: true, route: "#/inbox", snapshot, calls: [] };
  const turn = readTurn([
    { id: "s", role: "system", content: "ignored" },
    { id: "u1", role: "user", content: "Earlier" },
    { id: "u2", role: "user", content: ' Add a task "Buy milk" ' },
    toolCall("1", "read_page", '{"intent":"do"}'),
    toolResult("1", page),
    toolCall("2", "fill", '{"ref":"e23"}'),
    toolResult("2", page),
    toolCall("3", "click", "not json"),
    toolResult("3", "not json"),
    toolCall("4", "not_a_tool", "{}"),
  ]);
  assert.equal(turn.goal, 'Add a task "Buy milk"');
  assert.deepEqual(
    turn.steps.map(({ tool, args }) => [tool, args]),
    [
      ["read_page", { intent: "do" }],
      ["fill", { ref: "e23" }],
      ["click", {}],
    ]
  );
  assert.deepEqual(turn.steps[0].result, {
    ok: true,
    changed: false,
    page: {
      route: "#/inbox",
      elements: [
        { ref: "e9", role: "heading", name: "Inbox" },
        { ref: "e23", role: "textbox", name: "New task", heading: "Inbox" },
      ],
    },
  });
  // The same page as before the step: it changed nothing.
  assert.equal(turn.steps[1].result?.ok && turn.steps[1].result.changed, false);
  // A result that is not a tool result counts as a failure.
  assert.equal(turn.steps[2].result?.ok, false);
});

test("a step that changed the page says so, and a failed step keeps its error", () => {
  const turn = readTurn([
    { id: "u", role: "user", content: "Tick it" },
    toolCall("1", "read_page", "{}"),
    toolResult("1", { ok: true, route: "#/", snapshot, calls: [] }),
    toolCall("2", "go_to", "{}"),
    toolResult("2", { ok: true, route: "#/projects", snapshot, calls: [] }),
    toolCall("3", "check", "{}"),
    toolResult("3", { ok: false, error: "Element is not visible" }),
  ]);
  assert.equal(turn.steps[1].result?.ok && turn.steps[1].result.changed, true);
  assert.deepEqual(turn.steps[2].result, {
    ok: false,
    error: "Element is not visible",
  });
});
