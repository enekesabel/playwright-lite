import type { CopilotSidebarProps } from "@copilotkit/react-core/v2";
import "./chat.css";

/** The chat's header: what this is, and what powers the chat. */
export const header: CopilotSidebarProps["header"] = {
  children: ({ closeButton }) => (
    <header className="chat-header">
      <div className="chat-heading">
        <h2 className="chat-title">Playwright Lite</h2>
        <p className="chat-subtitle">
          In-app agent demo · Powered by{" "}
          <a href="https://www.copilotkit.ai" target="_blank" rel="noreferrer">
            CopilotKit
          </a>
        </p>
      </div>
      {closeButton}
    </header>
  ),
};

/**
 * The suggested prompts, as things to try. Each runs a fixed script and
 * never reaches Jev, and the label says so.
 */
export const thingsToTry: CopilotSidebarProps["suggestionView"] = {
  container: "try-list",
  suggestion: "try-item",
  children: ({ container }) => (
    <div className="try">
      <p className="try-label">
        Things to try <span>· scripted runs, free</span>
      </p>
      {container}
    </div>
  ),
};

/** What the chat shows before the first message. Its examples teach that quoted words are what gets typed. */
export const startScreen: CopilotSidebarProps["welcomeScreen"] = {
  children: ({ input, suggestionView }) => (
    <div className="start">
      <div className="start-body">
        <h2 className="start-title">Hi! I can use this app for you.</h2>
        <p className="start-text">
          Ask me where something is and I’ll point to it. Ask me to do something
          and watch me click and type, right here in the page.
        </p>
        {suggestionView}
      </div>
      <div>
        <p className="start-hint">Words in "quotes" get typed in.</p>
        {input}
      </div>
    </div>
  ),
};
