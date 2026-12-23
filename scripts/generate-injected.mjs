import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { delimiter, dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { corpus } from "../tests/upstream/corpus.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
assert.equal(corpus.source.repository, "microsoft/playwright");
assert.match(corpus.source.commit, /^[a-f0-9]{40}$/);
const temporary = mkdtempSync(resolve(tmpdir(), "playwright-lite-upstream-"));
const checkout = resolve(temporary, "playwright");
const run = (command, args, options = {}) =>
  execFileSync(command, args, { stdio: "inherit", ...options });

function output(path, bytes) {
  const target = resolve(root, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, bytes);
}

try {
  run("git", ["init", "--quiet", checkout]);
  run("git", [
    "-C",
    checkout,
    "remote",
    "add",
    "origin",
    "https://github.com/microsoft/playwright.git",
  ]);
  run("git", [
    "-C",
    checkout,
    "fetch",
    "--quiet",
    "--depth=1",
    "origin",
    corpus.source.commit,
  ]);
  run("git", ["-C", checkout, "checkout", "--quiet", "--detach", "FETCH_HEAD"]);
  const revision = execFileSync("git", ["-C", checkout, "rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim();
  assert.equal(revision, corpus.source.commit);
  const require = createRequire(import.meta.url);
  assert.equal(
    require(resolve(checkout, "packages/playwright-core/package.json")).version,
    require("../package.json").devDependencies.playwright,
    "The corpus commit and Playwright release must agree"
  );
  const { buildSync } = require("esbuild");
  const protocol = buildSync({
    entryPoints: [resolve(checkout, "packages/protocol/src/serializers.ts")],
    absWorkingDir: checkout,
    bundle: true,
    write: false,
    format: "cjs",
    platform: "browser",
    target: "es2019",
    legalComments: "inline",
  }).outputFiles[0].text;
  output(
    "build/generated/protocolSerializerSource.ts",
    `export const source = ${JSON.stringify(protocol)};`
  );
  const urlMatch = buildSync({
    entryPoints: [resolve(checkout, "packages/isomorphic/urlMatch.ts")],
    absWorkingDir: checkout,
    bundle: true,
    write: false,
    // An ES module, so the package's own bundle drops the exports it leaves unused.
    format: "esm",
    platform: "browser",
    target: "es2019",
    legalComments: "inline",
  }).outputFiles[0].text;
  output(
    "build/generated/urlMatchSource.ts",
    `export const source = ${JSON.stringify(urlMatch)};`
  );
  const modules = resolve(
    dirname(require.resolve("esbuild/package.json")),
    ".."
  );
  run(process.execPath, [resolve(checkout, "utils/generate_injected.js")], {
    cwd: checkout,
    env: {
      ...process.env,
      NODE_PATH: [modules, process.env.NODE_PATH]
        .filter(Boolean)
        .join(delimiter),
    },
  });
  const artifact = readFileSync(
    resolve(
      checkout,
      "packages/playwright-core/src/generated/injectedScriptSource.ts"
    )
  );
  output("build/generated/injectedScriptSource.ts", artifact);
  const utility = readFileSync(
    resolve(
      checkout,
      "packages/playwright-core/src/generated/utilityScriptSource.ts"
    )
  );
  output("build/generated/utilityScriptSource.ts", utility);
  console.log(
    `UtilityScript: ${utility.byteLength} bytes, sha256 ${createHash("sha256").update(utility).digest("hex")}`
  );
  const webMCP = readFileSync(
    resolve(checkout, "packages/playwright-core/src/generated/webMCPSource.ts")
  );
  output("build/generated/webMCPSource.ts", webMCP);
  console.log(
    `WebMCPScript: ${webMCP.byteLength} bytes, sha256 ${createHash("sha256").update(webMCP).digest("hex")}`
  );
  console.log(
    `InjectedScript: ${artifact.byteLength} bytes, sha256 ${createHash("sha256").update(artifact).digest("hex")}`
  );
  const localLayout = await import(
    pathToFileURL(resolve(root, "src/keyboardLayout.ts"))
  );
  const upstreamLayout = await import(
    pathToFileURL(
      resolve(
        checkout,
        "packages/playwright-core/src/server/usKeyboardLayout.ts"
      )
    )
  );
  assert.deepEqual(
    localLayout.USKeyboardLayout,
    upstreamLayout.USKeyboardLayout,
    "Keyboard layout differs from pinned Playwright"
  );
  assert.equal(localLayout.keypadLocation, upstreamLayout.keypadLocation);
  const localCallLog = await import(
    pathToFileURL(resolve(root, "src/callLog.ts"))
  );
  const upstreamCallLog = await import(
    pathToFileURL(
      resolve(checkout, "packages/playwright-core/src/server/callLog.ts")
    )
  );
  const repeated = (lines, count) => Array(count).fill(lines).flat();
  for (const log of [
    [],
    ["waiting for locator('a')", "  locator resolved to <a></a>"],
    [
      'Expect "toBeVisible" with timeout 5000ms',
      "waiting for locator('input')",
      ...repeated(
        ["  locator resolved to <input/>", '  unexpected value "hidden"'],
        12
      ),
    ],
    [
      "attempting click action",
      ...repeated(
        [
          "  waiting for element to be visible, enabled and stable",
          "  element is not visible",
          "retrying click action",
          "  waiting 500ms",
        ],
        3
      ),
      "  waiting for element to be visible, enabled and stable",
    ],
  ])
    assert.deepEqual(
      localCallLog.compressCallLog(log),
      upstreamCallLog.compressCallLog(log),
      "Call log compression differs from pinned Playwright"
    );
  output(
    "LICENSES/PLAYWRIGHT-LICENSE.txt",
    readFileSync(resolve(checkout, "LICENSE"))
  );
  for (const name of ["NOTICE", "ThirdPartyNotices.txt"]) {
    const source = resolve(checkout, name);
    if (existsSync(source))
      output(`LICENSES/PLAYWRIGHT-${name}`, readFileSync(source));
  }
  const yamlRoot = dirname(require.resolve("yaml/package.json"));
  output(
    "LICENSES/YAML-LICENSE.txt",
    readFileSync(resolve(yamlRoot, "LICENSE"))
  );
  const snapdomRoot = dirname(require.resolve("@zumer/snapdom/package.json"));
  output(
    "LICENSES/SNAPDOM-LICENSE.txt",
    readFileSync(resolve(snapdomRoot, "LICENSE"))
  );
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
