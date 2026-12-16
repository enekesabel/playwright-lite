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
import { header, startScreen, thingsToTry } from "./chat-layout.tsx";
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
    description:
      "Go to another page of the app, pointing at the link it follows.",
    parameters: z.object({
      url: z.string(),
      element,
      ref: ref.optional(),
    }),
    handler: async (args: { url: string; ref?: string }) =>
      pageTools.go_to(args),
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
    description: "Type text into a field, a character at a time.",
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
    description:
      "Choose an option in a dropdown: click it open, then click the option. Without an option, only open it.",
    parameters: z.object({ ref, element, option: z.string().optional() }),
    handler: async (args: { ref: string; option?: string }) =>
      pageTools.select_option(args),
  },
];

const suggestions = suggestedPrompts.map((message) => ({
  title: message,
  message,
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
        header={header}
        welcomeScreen={startScreen}
        suggestionView={thingsToTry}
        input={{ addMenuButton: "chat-no-add" }}
        labels={{
          chatInputPlaceholder: "Ask me to show or do something",
          chatDisclaimerText:
            "Your messages and this page's contents go to OpenRouter for TypeSafe's Jev model. Please don't share personal information.",
        }}
      />
    </CopilotKitProvider>
  );
}
