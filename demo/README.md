# Playwright Lite in-app agent demo

A small task tracker with a CopilotKit chat. Ask it to show you something
("show me where the projects are") or to do something (`add a task "Call the
bank"`), and an agent does it inside the page with
[Playwright Lite](https://github.com/enekesabel/playwright-lite).

- The page operations (read the page, go to a page, point at, click, fill,
  tick, choose) are CopilotKit frontend tools that run on Playwright Lite in
  the browser: [`src/agent/page-tools.ts`](src/agent/page-tools.ts).
- The CopilotKit runtime has no chat model. For each step it asks Jev,
  TypeSafe's decision model, which operation to run and on which element, and
  answers in templated text: [`server/agent.ts`](server/agent.ts).
- Suggested prompts run fixed scripts with preset values, so they cost nothing
  and work without Jev: [`server/scripts.ts`](server/scripts.ts).

The demo installs on its own, outside the repository's pnpm workspace, and uses
the published package.

## Run it locally

Inside the repository's Devbox shell:

```sh
cd demo && pnpm install
JEV_STAND_IN=1 pnpm runtime   # the runtime on :4181, with the local Jev stand-in
pnpm dev                      # the app on http://localhost:5181
```

The runtime chooses how it decides, in this order:

| Setting              | Decisions come from                                          |
| -------------------- | ------------------------------------------------------------ |
| `JEV_STAND_IN=1`     | The deterministic local stand-in, for development and tests. |
| `OPENROUTER_API_KEY` | The live Jev on OpenRouter.                                  |
| Neither              | Nothing: the chat says so, and suggested prompts still work. |

`ALLOWED_ORIGINS` (comma-separated) lists the pages that may use the runtime,
`PORT` sets its port, and `VITE_RUNTIME_URL` tells an app build where the
runtime is.

## Tests

```sh
pnpm test       # the runtime's unit tests
pnpm test:e2e   # Playwright specs against the app and two runtimes, stand-in and off
```
