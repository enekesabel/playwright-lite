import type {
  LanguageModelV3,
  LanguageModelV3StreamPart,
  LanguageModelV3Usage,
} from "@ai-sdk/provider";
import { nextMove, readTurn, type AgentDeps } from "./agent.ts";
import type { Move } from "./moves.ts";

/** The pause between a reply's words, so they arrive apart as a model's would. */
const deltaPaceMs = 25;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const noUsage: LanguageModelV3Usage = {
  inputTokens: { total: 0, noCache: 0, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 0, text: 0, reasoning: 0 },
};

/** A reply's text in the pieces it streams in: each word with the space before it. */
export function replyDeltas(text: string) {
  return text.match(/\s*\S+/g) ?? [text];
}

/** A move as one model step: a reply streams word by word. */
export function streamParts(move: Move): LanguageModelV3StreamPart[] {
  if (move.kind === "reply") {
    const id = crypto.randomUUID();
    return [
      { type: "text-start", id },
      ...replyDeltas(move.text).map((delta): LanguageModelV3StreamPart => ({
        type: "text-delta",
        id,
        delta,
      })),
      { type: "text-end", id },
      {
        type: "finish",
        finishReason: { unified: "stop", raw: "stop" },
        usage: noUsage,
      },
    ];
  }
  return [
    {
      type: "tool-call",
      toolCallId: crypto.randomUUID(),
      toolName: move.tool,
      input: JSON.stringify(move.args),
    },
    {
      type: "finish",
      finishReason: { unified: "tool-calls", raw: "tool_calls" },
      usage: noUsage,
    },
  ];
}

/**
 * The language model CopilotKit's agent runs: no chat model, just the demo
 * agent's next move for the conversation, as a tool call the browser runs or
 * a templated reply.
 */
export function demoModel(deps: AgentDeps): LanguageModelV3 {
  return {
    specificationVersion: "v3",
    provider: "playwright-lite-demo",
    modelId: "demo-agent",
    supportedUrls: {},
    doGenerate: async () => {
      throw new Error("The demo agent only streams.");
    },
    doStream: async ({ prompt }) => {
      const parts: LanguageModelV3StreamPart[] = [
        { type: "stream-start", warnings: [] },
        ...streamParts(await nextMove(readTurn(prompt), deps)),
      ];
      return {
        stream: new ReadableStream({
          async start(controller) {
            for (const part of parts) {
              controller.enqueue(part);
              if (part.type === "text-delta") await sleep(deltaPaceMs);
            }
            controller.close();
          },
        }),
      };
    },
  };
}
