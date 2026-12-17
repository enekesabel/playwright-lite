import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { AgentChat } from "./agent/AgentChat.tsx";
import { TaskTracker } from "./app/TaskTracker.tsx";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <div className="flex min-h-screen flex-col">
      <p className="text-muted-foreground flex items-center gap-2.5 border-b px-8 py-2 text-[12.5px]">
        <span className="bg-primary/10 text-primary rounded px-1.5 py-px text-[11px] font-semibold tracking-wide uppercase">
          Demo
        </span>
        <span>
          A sample app. The chat drives it from inside this page with{" "}
          <a
            href="https://github.com/enekesabel/playwright-lite"
            className="text-foreground decoration-input font-medium underline underline-offset-2"
          >
            Playwright Lite
          </a>
          : no automation server, no extension.
        </span>
      </p>
      <TaskTracker />
    </div>
    <AgentChat />
  </StrictMode>
);
