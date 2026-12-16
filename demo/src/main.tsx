import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { AgentChat } from "./agent/AgentChat.tsx";
import { TaskTracker } from "./app/TaskTracker.tsx";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <p className="demo-banner">
      <span className="demo-tag">Demo</span>
      <span>
        A sample app. The chat drives it from inside this page with{" "}
        <a href="https://github.com/enekesabel/playwright-lite">
          Playwright Lite
        </a>
        : no automation server, no extension.
      </span>
    </p>
    <TaskTracker />
    <AgentChat />
  </StrictMode>
);
