import type { CopilotSidebarProps } from "@copilotkit/react-core/v2";

/** The chat's header: what this is, and what powers the chat. */
export const header: CopilotSidebarProps["header"] = {
  children: ({ closeButton }) => (
    <header className="flex items-center gap-3 border-b py-3 pr-3 pl-5">
      <div className="min-w-0 flex-1">
        <h2 className="text-[15px] font-semibold">Playwright Lite</h2>
        <p className="text-muted-foreground truncate text-xs">
          In-app agent demo · Powered by{" "}
          <a
            href="https://www.copilotkit.ai"
            target="_blank"
            rel="noreferrer"
            className="text-foreground font-medium underline underline-offset-2"
          >
            CopilotKit
          </a>
        </p>
      </div>
      {closeButton}
    </header>
  ),
};

/** The suggested prompts, as things to try. Each runs a fixed script and never reaches Jev, and the label says so. */
export const thingsToTry: CopilotSidebarProps["suggestionView"] = {
  children: ({ container }) => (
    <div>
      <p className="mx-4 mb-2 text-xs font-semibold">
        Things to try{" "}
        <span className="text-muted-foreground font-normal">
          · scripted runs, free
        </span>
      </p>
      {container}
    </div>
  ),
};

/** What the chat shows before the first message. Its hint teaches that quoted words are what gets typed. */
export const startScreen: CopilotSidebarProps["welcomeScreen"] = {
  children: ({ input, suggestionView }) => (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex-1 overflow-y-auto pt-7 pb-4">
        <h2 className="mx-7 mb-1.5 text-lg font-semibold">
          Hi! I can use this app for you.
        </h2>
        <p className="text-muted-foreground mx-7 mb-7 text-sm">
          Ask me where something is and I’ll point to it. Ask me to do something
          and watch me click and type, right here in the page.
        </p>
        {suggestionView}
      </div>
      <p className="text-muted-foreground mx-12 mb-2 text-xs">
        Words in "quotes" get typed in.
      </p>
      {input}
    </div>
  ),
};
