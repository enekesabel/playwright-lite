import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const demo = fileURLToPath(new URL("..", import.meta.url));
const runtimeScript: string = JSON.parse(
  readFileSync(join(demo, "package.json"), "utf8")
).scripts.runtime;

/**
 * Runs `pnpm runtime`'s command in `cwd`, which holds the `.env.local` it may
 * load, and returns the Jev mode the runtime logs once it listens. The real
 * `demo/.env.local` is never read, and no key from the shell is passed on.
 */
async function startedMode(cwd: string, env: Record<string, string>) {
  const [command, ...args] = runtimeScript.split(" ");
  assert.equal(command, "node");
  const { OPENROUTER_API_KEY, JEV_STAND_IN, ...shell } = process.env;
  const child = spawn(
    process.execPath,
    args.map((arg) => (arg.startsWith("-") ? arg : join(demo, arg))),
    { cwd, env: { ...shell, PORT: "0", ...env } }
  );
  try {
    let output = "";
    for await (const chunk of child.stdout) {
      output += chunk;
      const mode = /\(Jev: ([^;]+);/.exec(output)?.[1];
      if (mode) return mode;
    }
    throw new Error(`The runtime stopped before listening: ${output}`);
  } finally {
    child.kill();
  }
}

test("pnpm runtime takes the key from .env.local, unless the environment sets one, even empty", async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "demo-runtime-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  writeFileSync(join(cwd, ".env.local"), "OPENROUTER_API_KEY=not-a-real-key\n");

  assert.equal(await startedMode(cwd, {}), "live");
  assert.equal(await startedMode(cwd, { OPENROUTER_API_KEY: "" }), "off");
  assert.equal(
    await startedMode(cwd, { OPENROUTER_API_KEY: "", JEV_STAND_IN: "1" }),
    "local stand-in"
  );
});
