import "@copilotkit/react-core/v2/styles.css";
import {
  CopilotKitProvider,
  CopilotSidebar,
  useConfigureSuggestions,
  useDefaultRenderTool,
  useFrontendTools,
  type ReactFrontendTool,
} from "@copilotkit/react-core/v2";
import { useEffect } from "react";
import { z } from "zod";
import { tools } from "../../shared/protocol.ts";
import { suggestedPrompts } from "../../shared/suggested-prompts.ts";
import { clearHighlightOnVisitorAction, pageTools } from "./page-tools.ts";
import { ToolCallCard } from "./ToolCallCard.tsx";

/**
 * Where the runtime is. It runs on another origin than this static page. A
 * development build also takes `?runtime=` so tests can point it at a second
 * runtime.
 */
const runtimeUrl =
  (import.meta.env.DEV &&
    new URLSearchParams(location.search).get("runtime")) ||
  import.meta.env.VITE_RUNTIME_URL ||
  "http://localhost:4181/api/copilotkit";

const ref = z.string().describe("The element's ref in the page snapshot.");
const element = z.string().describe("How the element reads, for the visitor.");

/**
 * The page operations, as CopilotKit frontend tools: the runtime decides
 * which to call, and each runs here, on Playwright Lite.
 */
const frontendTools: ReactFrontendTool<any>[] = [
  {
    name: tools.readPage,
    description: "Read the app's elements from its aria snapshot.",
    parameters: z.object({ intent: z.enum(["show", "do"]).optional() }),
    handler: () => pageTools.read_page(),
  },
  {
    name: tools.goTo,
    description: "Go to another page of the app.",
    parameters: z.object({ url: z.string(), element }),
    handler: async (args: { url: string }) => pageTools.go_to(args),
  },
  {
    name: tools.pointAt,
    description: "Highlight an element and point at it.",
    parameters: z.object({ ref, element }),
    handler: async (args: { ref: string }) => pageTools.point_at(args),
  },
  {
    name: tools.click,
    description: "Click an element.",
    parameters: z.object({ ref, element }),
    handler: async (args: { ref: string }) => pageTools.click(args),
  },
  {
    name: tools.fill,
    description: "Type text into a field.",
    parameters: z.object({ ref, element, text: z.string() }),
    handler: async (args: { ref: string; text: string }) =>
      pageTools.fill(args),
  },
  {
    name: tools.check,
    description: "Tick a checkbox.",
    parameters: z.object({ ref, element }),
    handler: async (args: { ref: string }) => pageTools.check(args),
  },
  {
    name: tools.uncheck,
    description: "Untick a checkbox.",
    parameters: z.object({ ref, element }),
    handler: async (args: { ref: string }) => pageTools.uncheck(args),
  },
  {
    name: tools.selectOption,
    description: "Choose an option in a dropdown.",
    parameters: z.object({ ref, element, option: z.string() }),
    handler: async (args: { ref: string; option: string }) =>
      pageTools.select_option(args),
  },
];

/** Suggested prompts, with preset text labelled as such. */
const suggestions = suggestedPrompts.map((prompt) => ({
  title:
    "preset" in prompt ? `${prompt.message} (preset text)` : prompt.message,
  message: prompt.message,
}));

function AgentSetup() {
  useFrontendTools(frontendTools);
  useDefaultRenderTool({ render: ToolCallCard });
  useConfigureSuggestions({ suggestions, available: "always" });
  useEffect(clearHighlightOnVisitorAction, []);
  return null;
}

/** CopilotKit's chat, docked beside the app, with the agent's page tools. */
export function AgentChat() {
  return (
    <CopilotKitProvider runtimeUrl={runtimeUrl} enableInspector={false}>
      <AgentSetup />
      <CopilotSidebar
        defaultOpen
        labels={{
          modalHeaderTitle: "Playwright Lite agent",
          welcomeMessageText:
            "I work this app for you, inside this page, with Playwright Lite. Ask me to show you something or to do something. Text I type comes from what you put in double quotes.",
          chatInputPlaceholder: 'Try: add a task "Call the bank"',
          chatDisclaimerText:
            "Your messages and this page's contents go to OpenRouter for TypeSafe's Jev model. Please don't share personal information.",
        }}
      />
    </CopilotKitProvider>
  );
}
