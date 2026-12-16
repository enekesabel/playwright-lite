import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { TaskTracker } from "./app/TaskTracker.tsx";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <TaskTracker />
  </StrictMode>
);
