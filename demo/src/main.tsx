import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { AgentChat } from "./agent/AgentChat.tsx";
import { TaskTracker } from "./app/TaskTracker.tsx";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <p className="demo-banner">
      A sample app. The chat drives it from inside this page with{" "}
      <a href="https://github.com/enekesabel/playwright-lite">
        Playwright Lite
      </a>
      : no browser automation server, no extension.
    </p>
    <TaskTracker />
    <AgentChat />
  </StrictMode>
);
