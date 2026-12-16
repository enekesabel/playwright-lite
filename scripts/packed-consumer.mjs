import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const temporary = mkdtempSync(resolve(tmpdir(), "playwright-lite-consumer-"));
const env = { ...process.env, PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: "1" };
const pin = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"))
  .devDependencies.playwright;
const playwrightVersion = process.env.PLAYWRIGHT_VERSION ?? pin;
const runtimeCheck = playwrightVersion === pin;
let browser;
try {
  assert.ok(
    process.argv.length <= 3,
    "Usage: node scripts/packed-consumer.mjs [package.tgz]"
  );
  let tarball = process.argv[2] && resolve(process.argv[2]);
  if (!tarball) {
    assert.ok(
      existsSync(resolve(root, "dist/index.mjs")),
      "Run pnpm build before the consumer check."
    );
    const [packed] = JSON.parse(
      execFileSync(
        "npm",
        ["pack", "--ignore-scripts", "--json", "--pack-destination", temporary],
        { cwd: root, encoding: "utf8", env }
      )
    );
    tarball = resolve(temporary, packed.filename);
  }
  assert.ok(existsSync(tarball), "Package tarball does not exist.");
  // Keep consumer tools outside the repository so Node compatibility does not depend on development tooling.
  writeFileSync(
    resolve(temporary, "package.json"),
    JSON.stringify(
      {
        name: "standalone-consumer-check",
        private: true,
        type: "module",
        dependencies: {
          "@enekesabel/playwright-lite": `file:${tarball}`,
          "@playwright/test": playwrightVersion,
          "@types/node": "24.13.4",
          esbuild: "0.28.1",
          typescript: runtimeCheck ? "6.0.3" : "5.9.3",
        },
      },
      null,
      2
    )
  );
  execFileSync(
    "npm",
    [
      "install",
      "--engine-strict",
      "--strict-peer-deps",
      "--ignore-scripts",
      "--no-audit",
      "--no-fund",
      "--registry=https://registry.npmjs.org",
    ],
    { cwd: temporary, stdio: "inherit", env }
  );
  const consumerRequire = createRequire(resolve(temporary, "package.json"));
  const installedRoot = resolve(
    temporary,
    "node_modules/@enekesabel/playwright-lite"
  );
  const [packed] = JSON.parse(
    execFileSync("npm", ["pack", "--dry-run", "--ignore-scripts", "--json"], {
      cwd: installedRoot,
      encoding: "utf8",
      env,
    })
  );
  const files = new Set(packed.files.map((file) => file.path));
  for (const file of [
    "dist/index.mjs",
    "dist/index.d.mts",
    "LICENSE",
    "README.md",
    "THIRD_PARTY_NOTICES.txt",
    "LICENSES/PLAYWRIGHT-LICENSE.txt",
    "LICENSES/PLAYWRIGHT-NOTICE",
    "LICENSES/JEST-EXPECT-BUNDLE-LICENSES.txt",
    "LICENSES/YAML-LICENSE.txt",
    "LICENSES/MIME-LICENSE.txt",
    "LICENSES/SNAPDOM-LICENSE.txt",
  ]) {
    assert.ok(files.has(file), `Missing package file: ${file}`);
  }
  for (const file of files) {
    assert.ok(
      /^(dist\/|LICENSES\/|LICENSE$|README\.md$|THIRD_PARTY_NOTICES\.txt$|package\.json$)/.test(
        file
      ),
      `Unexpected package file: ${file}`
    );
  }
  const installedPackage = JSON.parse(
    readFileSync(resolve(installedRoot, "package.json"), "utf8")
  );
  assert.deepEqual(Object.keys(installedPackage.exports), ["."]);
  assert.equal(installedPackage.dependencies?.yaml, undefined);
  assert.equal(installedPackage.devDependencies.yaml, "2.9.0");
  assert.throws(() => consumerRequire.resolve("yaml"), {
    code: "MODULE_NOT_FOUND",
  });
  // SnapDOM is bundled as a chunk of its own, which only a capture imports.
  assert.equal(installedPackage.dependencies?.["@zumer/snapdom"], undefined);
  assert.equal(installedPackage.devDependencies["@zumer/snapdom"], "3.4.0");
  assert.throws(() => consumerRequire.resolve("@zumer/snapdom"), {
    code: "MODULE_NOT_FOUND",
  });
  const rendererChunks = [...files].filter((file) =>
    /^dist\/snapdom-[\w-]+\.mjs$/.test(file)
  );
  assert.equal(rendererChunks.length, 1, "Expected one renderer chunk.");
  const rendererChunk = rendererChunks[0].slice("dist/".length);
  const entrySource = readFileSync(
    resolve(installedRoot, "dist/index.mjs"),
    "utf8"
  );
  assert.ok(
    entrySource.includes(`import("./${rendererChunk}")`),
    "The renderer must load through a dynamic import."
  );
  assert.doesNotMatch(
    entrySource,
    new RegExp(
      `^import[^(]*["']\\./${rendererChunk.replace(".", "\\.")}["']`,
      "m"
    ),
    "The entry must not import the renderer statically."
  );
  assert.throws(
    () => consumerRequire.resolve("@enekesabel/playwright-lite/dom"),
    { code: "ERR_PACKAGE_PATH_NOT_EXPORTED" }
  );
  const declarations = readFileSync(
    resolve(installedRoot, "dist/index.d.mts"),
    "utf8"
  );
  assert.doesNotMatch(
    declarations,
    /\b(?:AdapterJSHandle|LOCATOR_BRAND|isPlaywrightLiteLocator|resolveLocatorElements)\b/
  );
  assert.doesNotMatch(declarations, /snapdom/i);

  if (runtimeCheck) {
    copyFileSync(
      resolve(root, "tests/consumer.ts"),
      resolve(temporary, "consumer.ts")
    );
  } else {
    writeFileSync(
      resolve(temporary, "consumer.ts"),
      'import type { Locator, Page } from "@playwright/test";\nimport { createPage, type CreatePageOptions } from "@enekesabel/playwright-lite";\n\nconst options: CreatePageOptions = { testIdAttribute: "data-test" };\nconst page: Page = createPage(options);\nconst locator: Locator = page.getByTestId("name");\nvoid locator;\n'
    );
  }
  writeFileSync(
    resolve(temporary, "tsconfig.json"),
    JSON.stringify(
      {
        compilerOptions: {
          strict: true,
          skipLibCheck: false,
          noEmit: true,
          module: "NodeNext",
          moduleResolution: "NodeNext",
          target: "ES2024",
          verbatimModuleSyntax: true,
          types: ["node"],
        },
        include: ["consumer.ts"],
      },
      null,
      2
    )
  );
  execFileSync(
    process.execPath,
    [
      consumerRequire.resolve("typescript/bin/tsc"),
      "--project",
      resolve(temporary, "tsconfig.json"),
    ],
    { cwd: temporary, stdio: "inherit" }
  );

  if (runtimeCheck) {
    const { build } = consumerRequire("esbuild");
    const { chromium } = consumerRequire("@playwright/test");
    const bundlePath = resolve(temporary, "consumer.js");
    const result = await build({
      absWorkingDir: temporary,
      entryPoints: ["consumer.ts"],
      outfile: bundlePath,
      bundle: true,
      platform: "browser",
      format: "iife",
      globalName: "consumer",
      metafile: true,
    });
    assert.ok(
      Object.keys(result.metafile.inputs).some((path) =>
        path.includes("node_modules/@enekesabel/playwright-lite/dist/index.mjs")
      ),
      "Consumer must import the installed artifact."
    );
    for (const output of Object.values(result.metafile.outputs))
      assert.equal(
        output.imports.length,
        0,
        "Browser bundle must be self-contained."
      );
    browser = await chromium.launch({ headless: true });
    const driver = await browser.newPage();
    await driver.setContent(
      '<label>Name<input data-test="name"></label><button>Save</button><output></output><span data-testid="default">Default</span>'
    );
    await driver.addScriptTag({ path: bundlePath });
    const observed = await driver.evaluate(() => window.consumer.runConsumer());
    assert.deepEqual(observed.exports, ["createPage", "expect", "selectors"]);
    assert.equal(observed.value, "Ada!");
    assert.equal(observed.saved, "Ada!");
    assert.equal(observed.clicks, 1);
    assert.equal(observed.trustedClick, false);
    assert.equal(observed.defaultCount, 1);
    assert.match(observed.snapshot, /button "Save"/);
    assert.match(observed.locatorSnapshot, /button "Save"/);
    assert.equal(observed.expectObserved, 2);
    // location() is reconstructed from a fixed stack-frame offset past this
    // package's own call chain. The consumer bundle also contains the
    // package's own bundled code at some other line, so a same-file check
    // alone cannot tell a correct call site from the package's own frame;
    // this instead locates the probe call's actual line in the built bundle
    // and requires an exact match.
    const bundleLines = readFileSync(bundlePath, "utf8").split("\n");
    const probeLine = bundleLines.findIndex((line) =>
      line.includes('console.log("consumer-console-probe")')
    );
    assert.ok(probeLine >= 0, "probe call not found in the built bundle");
    assert.equal(observed.consoleLocation?.url, bundlePath);
    assert.equal(observed.consoleLocation?.lineNumber, probeLine);
    assert.deepEqual(observed.screenshotSignature, [0xff, 0xd8, 0xff]);

    // The installed ES modules, served as they are: the renderer chunk is
    // requested by the first capture only, and once.
    const esm = await browser.newPage();
    const requested = [];
    await esm.route("http://consumer.test/**", (route) => {
      const path = new URL(route.request().url()).pathname;
      requested.push(path);
      if (path === "/")
        return route.fulfill({
          contentType: "text/html",
          body: "<!doctype html><p>Lazy renderer</p>",
        });
      const file = resolve(installedRoot, path.slice(1));
      if (!existsSync(file)) return route.fulfill({ status: 404 });
      return route.fulfill({
        contentType: "text/javascript",
        body: readFileSync(file),
      });
    });
    // Listening from the start, so a warning from the first copy counts too.
    const warnings = [];
    esm.on("console", (message) => {
      if (message.type() === "warning") warnings.push(message.text());
    });
    await esm.goto("http://consumer.test/");
    await esm.evaluate(async () => {
      const { createPage } = await import("/dist/index.mjs");
      window.litePage = createPage();
      await window.litePage.title();
    });
    const rendererPath = `/dist/${rendererChunk}`;
    assert.ok(requested.includes("/dist/index.mjs"));
    assert.ok(
      !requested.includes(rendererPath),
      "The renderer loaded before any capture."
    );
    const signatures = await esm
      .evaluate(async () => {
        // The first capture also loads the renderer chunk; a generous timeout
        // keeps this a packaging check rather than a timing one.
        const png = await window.litePage.screenshot({ timeout: 30_000 });
        const webp = await window.litePage.screenshot({
          type: "webp",
          timeout: 30_000,
        });
        return [
          String.fromCharCode(...png.subarray(1, 4)),
          String.fromCharCode(...webp.subarray(8, 12)),
        ];
      })
      .catch((error) => {
        error.message += `\nRequested: ${requested.join(", ")}`;
        throw error;
      });
    assert.deepEqual(signatures, ["PNG", "WEBP"]);
    assert.equal(
      requested.filter((path) => path === rendererPath).length,
      1,
      "The renderer must load once and be reused."
    );

    // Two copies loaded separately in one document, as when an app and an
    // embedded assistant each bundle the package; the query string makes the
    // browser evaluate the module again. Both store refs on the same
    // elements, so the second copy's snapshot once repeated a ref the first
    // copy gave another element. Only the second copy warns that one copy
    // per document is supported.
    const copies = await esm.evaluate(async () => {
      document.body.innerHTML =
        '<button>Expand sidebar</button><button id="other">Other</button>';
      const first = (await import("/dist/index.mjs")).createPage();
      const second = (await import("/dist/index.mjs?copy=2")).createPage();
      await first.ariaSnapshot({ mode: "ai" });
      await second.ariaSnapshot({ mode: "ai" });
      document.querySelector("#other").textContent = "Collapse sidebar";
      const capture = async (page) => {
        const snapshot = await page.ariaSnapshot({ mode: "ai" });
        const refs = [...snapshot.matchAll(/\[ref=(\w+)\]/g)].map((m) => m[1]);
        const buttons = [];
        for (const [, name, ref] of snapshot.matchAll(
          /button "([^"]+)" \[ref=(\w+)\]/g
        ))
          buttons.push([name, await page.getByRef(ref).textContent()]);
        return { snapshot, refs, buttons };
      };
      return { second: await capture(second), first: await capture(first) };
    });
    for (const [copy, { snapshot, refs, buttons }] of Object.entries(copies)) {
      assert.equal(
        new Set(refs).size,
        refs.length,
        `The ${copy} copy repeated a ref:\n${snapshot}`
      );
      assert.equal(buttons.length, 2, snapshot);
      for (const [name, resolved] of buttons)
        assert.equal(resolved, name, `The ${copy} copy:\n${snapshot}`);
    }
    assert.equal(warnings.length, 1, warnings.join("\n"));
    assert.match(warnings[0], /loaded more than once in this document/);
  }

  console.log(
    `PASS packed consumer on Node ${process.version} with Playwright ${playwrightVersion}: strict isolated install and declarations${runtimeCheck ? ", browser bundle and runtime" : ""}`
  );
} finally {
  await browser?.close();
  rmSync(temporary, { recursive: true, force: true });
}
