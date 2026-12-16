import type {
  LanguageModelV3,
  LanguageModelV3StreamPart,
  LanguageModelV3Usage,
} from "@ai-sdk/provider";
import { nextMove, readTurn, type AgentDeps } from "./agent.ts";
import type { Move } from "./moves.ts";

const noUsage: LanguageModelV3Usage = {
  inputTokens: { total: 0, noCache: 0, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 0, text: 0, reasoning: 0 },
};

/**
 * A move as one model step. A reply goes out as a single text delta:
 * CopilotKit 1.79.1's chat shows only the first delta of a message whose
 * deltas arrive apart, though its agent state holds them all.
 */
export function streamParts(move: Move): LanguageModelV3StreamPart[] {
  if (move.kind === "reply") {
    const id = crypto.randomUUID();
    return [
      { type: "text-start", id },
      { type: "text-delta", id, delta: move.text },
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
          start(controller) {
            for (const part of parts) controller.enqueue(part);
            controller.close();
          },
        }),
      };
    },
  };
}
