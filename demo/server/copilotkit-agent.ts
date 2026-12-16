import { randomUUID } from "node:crypto";
import {
  BuiltInAgent,
  type BuiltInAgentFactoryContext,
} from "@copilotkit/runtime/v2";
import { isToolName } from "../shared/protocol.ts";
import { nextMove, type AgentDeps } from "./agent.ts";
import type { Move, Step, StepResult, Turn } from "./moves.ts";
import { readPage, type PageState } from "./page.ts";

type Message = BuiltInAgentFactoryContext["input"]["messages"][number];

/** The pause between a reply's words, so they arrive apart as a chat model's would. */
const wordPaceMs = 25;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The demo's agent for CopilotKit's runtime. It has no chat model: each run
 * makes one move, either a tool call the browser runs on Playwright Lite or a
 * templated reply, and CopilotKit starts the next run once the browser has
 * sent the tool's result.
 */
export function copilotKitAgent(deps: AgentDeps) {
  return new BuiltInAgent({
    type: "custom",
    factory: async ({ input }) =>
      // CopilotKit types events with AG-UI's `EventType` enum, whose values are these strings.
      events(
        await nextMove(readTurn(input.messages), deps)
      ) as AsyncIterable<never>,
  });
}

/** A move as AG-UI events: a tool call, or a reply streamed word by word. */
async function* events(move: Move) {
  const messageId = randomUUID();
  if (move.kind === "call") {
    const toolCallId = randomUUID();
    yield {
      type: "TOOL_CALL_START",
      parentMessageId: messageId,
      toolCallId,
      toolCallName: move.tool,
    };
    yield {
      type: "TOOL_CALL_ARGS",
      toolCallId,
      delta: JSON.stringify(move.args),
    };
    yield { type: "TOOL_CALL_END", toolCallId };
    return;
  }
  yield { type: "TEXT_MESSAGE_START", messageId, role: "assistant" };
  for (const delta of replyWords(move.text)) {
    yield { type: "TEXT_MESSAGE_CONTENT", messageId, delta };
    await sleep(wordPaceMs);
  }
  yield { type: "TEXT_MESSAGE_END", messageId };
}

/** A reply's text in the pieces it streams in: each word with the space before it. */
export function replyWords(text: string) {
  return text.match(/\s*\S+/g) ?? [text];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/**
 * A step's result, as the browser sent it, with the page read from its
 * snapshot. `previous` is the page before the step, to tell whether it
 * changed anything.
 */
function stepResult(
  content: string,
  previous: PageState | undefined
): StepResult {
  // What the browser's page tools send back (`ToolResult`), checked, since a client could send anything.
  const result = parseJson(content);
  if (!isRecord(result) || typeof result.ok !== "boolean")
    return { ok: false, error: "The step gave back no page state." };
  if (!result.ok)
    return {
      ok: false,
      error: String(result.error ?? "The step failed.").slice(0, 200),
    };
  const page = readPage(String(result.route ?? ""), result.snapshot);
  const changed = JSON.stringify(page) !== JSON.stringify(previous);
  return { ok: true, changed: previous !== undefined && changed, page };
}

type Content = Extract<Message, { role: "user" }>["content"];

/** A message's text, from its text parts when it has several. */
function textOf(content: Content) {
  return typeof content === "string"
    ? content
    : content.map((part) => (part.type === "text" ? part.text : "")).join("");
}

/**
 * The turn, read from the conversation CopilotKit sends: the latest user
 * message, and the tool calls after it with their results.
 */
export function readTurn(messages: readonly Message[]): Turn {
  const start = messages.findLastIndex((message) => message.role === "user");
  const visitor = messages[start];
  const goal = visitor?.role === "user" ? textOf(visitor.content).trim() : "";
  const steps: Step[] = [];
  const byCallId = new Map<string, Step>();
  let page: PageState | undefined;
  for (const message of messages.slice(start + 1)) {
    if (message.role === "assistant")
      for (const { id, function: call } of message.toolCalls ?? []) {
        if (!isToolName(call.name)) continue;
        const args = parseJson(call.arguments);
        const step: Step = {
          tool: call.name,
          args: isRecord(args) ? args : {},
          result: undefined,
        };
        steps.push(step);
        byCallId.set(id, step);
      }
    if (message.role === "tool") {
      const step = byCallId.get(message.toolCallId);
      if (!step) continue;
      step.result = stepResult(textOf(message.content), page);
      if (step.result.ok) page = step.result.page;
    }
  }
  return { goal, steps };
}
