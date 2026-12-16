# Playwright Lite in-app agent demo

A small task tracker with a CopilotKit chat. Ask it to show you something
("show me where to create a project") or to do something (`Add "Call the
bank" to Work`), and an agent does it inside the page with
[Playwright Lite](https://github.com/enekesabel/playwright-lite).

- The page operations (read the page, go to a page, point at, click, type,
  tick, choose) are CopilotKit frontend tools that run on Playwright Lite in
  the browser: [`src/agent/page-tools.ts`](src/agent/page-tools.ts). The app
  is built with [shadcn/ui](https://ui.shadcn.com), so choosing is two clicks,
  one on the Select's trigger and one on the option in the list it opens.
- Each step plays out at a person's pace, so a visitor can follow it: the
  pointer glides to the element and rests, a click cue plays before each
  click, and text types a character at a time. The timings are in
  [`src/agent/pacing.ts`](src/agent/pacing.ts); reduced motion shortens the
  animations and keeps the typing.
- The CopilotKit runtime has no chat model. For each step it asks Jev,
  TypeSafe's decision model, which operation to run and on which element, and
  answers in templated text: [`server/agent.ts`](server/agent.ts). The only
  text the agent types is what the visitor's message quotes.
- The chat's things to try run fixed scripts instead of asking Jev, so they
  cost nothing and work without Jev:
  [`server/scripts.ts`](server/scripts.ts).

The demo installs on its own, outside the repository's pnpm workspace, and uses
the published package. The app is a static site on GitHub Pages, which
[`pages.yml`](../.github/workflows/pages.yml) builds and deploys; the runtime
runs on another origin.

## Run it locally

Inside the repository's Devbox shell:

```sh
cd demo && pnpm install
JEV_STAND_IN=1 pnpm run runtime   # the runtime on :4181, with the local Jev stand-in
pnpm dev                          # the app on http://localhost:5181
```

`pnpm run runtime` also reads `demo/.env.local` when it exists, so an
`OPENROUTER_API_KEY` placed there makes local runs use the live Jev. Variables
set in the environment win over the file, even when empty.

The runtime chooses how it decides, in this order:

| Setting              | Decisions come from                                          |
| -------------------- | ------------------------------------------------------------ |
| `JEV_STAND_IN=1`     | The deterministic local stand-in, for development and tests. |
| `OPENROUTER_API_KEY` | The live Jev on OpenRouter.                                  |
| Neither              | Nothing: the chat says so, and the things to try still work. |

`ALLOWED_ORIGINS` (comma-separated) lists the pages that may use the runtime,
`PORT` sets its port, and `VITE_RUNTIME_URL` tells an app build where the
runtime is.

## The deployed runtime

On Vercel the runtime is one function,
[`api/copilotkit.ts`](api/copilotkit.ts), which
[`vercel.json`](vercel.json) routes every path under `/api/copilotkit` to.
It serves the same handler as the local server, never runs the stand-in, and
reads `OPENROUTER_API_KEY` and `ALLOWED_ORIGINS`.
[`.vercelignore`](.vercelignore) uploads only what the function needs.

It counts each visitor's Jev steps in an Upstash store, through the variables
the Vercel Marketplace store sets: `KV_REST_API_URL` and `KV_REST_API_TOKEN`,
or `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`. Without a store
it refuses every Jev step, except under `vercel dev`, where it counts in
memory: [`server/upstash-limiter.ts`](server/upstash-limiter.ts).

## Tests

```sh
pnpm test       # node --test: the runtime's unit tests and the page tools' locator choice
pnpm test:e2e   # Playwright specs against the app and two runtimes, stand-in and off
pnpm typecheck
```

`pnpm test` runs every `server/**/*.test.ts` and `src/**/*.test.ts` in Node,
without a browser. `pnpm test:e2e` starts the app and its runtimes itself on
ports 5181, 4181 and 4182, with the key blanked, so no spec reaches the live
Jev. Specs that do not judge the pacing open the app with `?pace=fast`, which
only a development build honours.

The Demo job in [`ci.yml`](../.github/workflows/ci.yml) runs all three on a
pull request that changes the demo.
