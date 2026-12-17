import "@copilotkit/react-core/v2/styles.css";
import {
  CopilotKitProvider,
  CopilotSidebar,
  useConfigureSuggestions,
  useDefaultRenderTool,
  useFrontendTools,
} from "@copilotkit/react-core/v2";
import { useEffect } from "react";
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

const suggestions = suggestedPrompts.map((message) => ({
  title: message,
  message,
}));

function AgentSetup() {
  useFrontendTools(pageTools);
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
        // Nothing to attach here.
        input={{ addMenuButton: "hidden" }}
        labels={{
          chatInputPlaceholder: "Ask me to show or do something",
          chatDisclaimerText:
            "Your messages and this page's contents go to OpenRouter for TypeSafe's Jev model. Please don't share personal information.",
        }}
      />
    </CopilotKitProvider>
  );
}
