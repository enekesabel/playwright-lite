import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";

const expectedArtifactBytes = 348499;
const expectedArtifactSha256 =
  "c240b93d45f030a7c1c16c2d9b5428a20938cea757ecd69fb6f737f82ba8cb6b";
const injectedId = "virtual:playwright-lite-injected";
const resolvedInjectedId = `\0${injectedId}`;
const evaluationId = "virtual:playwright-lite-evaluation";
const resolvedEvaluationId = `\0${evaluationId}`;
const expectedUtilitySha256 =
  "4552b4fed9afe6263ef02ff796d65831f8a84e76cf12d121cf75ed065e6dab6a";
const expectedUtilityBytes = 13445;
const expectedProtocolBytes = 7709;
const expectedProtocolSha256 =
  "4fb41bac369fe1202927bf0afb21bc558e6cc123166626d60f21fafd82e58949";
const mimeId = "virtual:playwright-lite-mime";
const resolvedMimeId = `\0${mimeId}`;
const expectedMimeTypesSha256 =
  "fa27e7587fa87945e8afee7402ccdbc8463bc6cf0fc9c85f907f884402571986";
const webMCPId = "virtual:playwright-lite-webmcp";
const resolvedWebMCPId = `\0${webMCPId}`;
const expectedWebMCPBytes = 3407;
const expectedWebMCPSha256 =
  "7d56d7afdc2f064e38dca30c86f140ce7faef2faaa52678a1f068427a0ce3921";
const urlMatchId = "virtual:playwright-lite-url-match";
const resolvedURLMatchId = `\0${urlMatchId}`;
const expectedURLMatchBytes = 7971;
const expectedURLMatchSha256 =
  "dbb63050a065ddbc1617897e3b05d3a08133cdd9be1ad391895574848c23a4ac";
const globalsId = "virtual:playwright-lite-globals";
const resolvedGlobalsId = `\0${globalsId}`;
/** SnapDOM's module, as tsdown and Vite (which leaves it unoptimized) load it. */
const snapdomModule =
  /[/\\]@zumer[/\\]snapdom[/\\]dist[/\\]snapdom\.mjs(?:\?|$)/;
const expectedSnapshotNamesSha256 =
  "c7886655860636f469af6e7a681cd049264e60819e4a56590f03025815353191";
/**
 * Read by the pinned protocol serializer's `isURL`/`isDate` and value parser.
 * Pinned Playwright runs that serializer in Node, where the page cannot reach
 * them; here it runs in the page, so they join the pinned snapshot.
 */
const protocolSerializerGlobals = ["URL", "Date"];

/** The page globals the adapter keeps: the pinned snapshot plus `URL` and `Date`. */
export function pageGlobalNames(): string[] {
  const pinned = readPinnedSnapshotNames();
  return [...pinned.functions, ...protocolSerializerGlobals, ...pinned.objects];
}

export function playwrightInjectedPlugin() {
  const pinned = readPinnedSnapshotNames();
  const functionGlobals = [...pinned.functions, ...protocolSerializerGlobals];
  const globals = [...functionGlobals, ...pinned.objects];
  // Rebinds each captured name for the pinned source that follows, as pinned
  // `mainWorldGlobalsSnapshotSource` does in front of the same sources.
  const snapshotBindings = `import { ${globals.join(", ")} } from ${JSON.stringify(globalsId)};`;
  return {
    name: "playwright-lite-injected",
    resolveId(id: string) {
      if (id === injectedId) return resolvedInjectedId;
      if (id === evaluationId) return resolvedEvaluationId;
      if (id === mimeId) return resolvedMimeId;
      if (id === globalsId) return resolvedGlobalsId;
      if (id === webMCPId) return resolvedWebMCPId;
      if (id === urlMatchId) return resolvedURLMatchId;
    },
    // The screenshot renderer reads builtins by bare name like the pinned
    // sources, so it gets the same values: a page that deletes or replaces
    // one still gets captured. Importing the bindings would split them into a
    // chunk the entry imports statically, so its module becomes a function
    // that takes them when the first capture loads it.
    transform(code: string, id: string) {
      if (snapdomModule.test(id)) return rendererFactory(code, globals);
    },
    load(id: string) {
      if (id === resolvedMimeId)
        return `export const extensionToType = new Map(Object.entries(${readPinnedMimeTypes()}));`;
      if (id === resolvedGlobalsId)
        return pageGlobalsModule(functionGlobals, pinned.objects);
      if (id === resolvedEvaluationId) {
        return [
          snapshotBindings,
          "const protocol = (() => {",
          "const module = { exports: {} }; const exports = module.exports;",
          // The pinned protocol serializer uses only Buffer.from(ArrayBuffer, offset, length).
          // Uint8Array supplies that byte view in the browser without a Node Buffer polyfill.
          "const Buffer = { from: (buffer, byteOffset, length) => new Uint8Array(buffer, byteOffset, length).slice() };",
          readScriptSource(
            "protocolSerializerSource.ts",
            expectedProtocolBytes,
            expectedProtocolSha256
          ),
          "return module.exports; })();",
          "const { serializeValue, parseSerializedValue } = protocol;",
          "const module = { exports: {} };",
          "const exports = module.exports;",
          readScriptSource(
            "utilityScriptSource.ts",
            expectedUtilityBytes,
            expectedUtilitySha256
          ),
          // Playwright installs its own bindings controller only where the
          // pinned name is empty, so the adapter keeps its controller elsewhere:
          // a Playwright client on the same page would lose its bindings.
          'kBindingsControllerProperty = Symbol.for("playwright-lite:bindingsController");',
          "const LiteUtilityScript = module.exports.UtilityScript();",
          "export { LiteUtilityScript as UtilityScript, isThenable, serializeAsCallArgument, parseEvaluationResultValue, serializeValue, parseSerializedValue, kBindingsControllerProperty, kFunctionBindingPrefix };",
        ].join("\n");
      }
      if (id === resolvedWebMCPId)
        return [
          snapshotBindings,
          "const module = { exports: {} };",
          readScriptSource(
            "webMCPSource.ts",
            expectedWebMCPBytes,
            expectedWebMCPSha256
          ),
          "const LiteWebMCPScript = module.exports.WebMCPScript();",
          "export { LiteWebMCPScript as WebMCPScript };",
        ].join("\n");
      if (id === resolvedURLMatchId)
        return [
          snapshotBindings,
          readScriptSource(
            "urlMatchSource.ts",
            expectedURLMatchBytes,
            expectedURLMatchSha256
          ),
        ].join("\n");
      if (id !== resolvedInjectedId) return;
      const require = createRequire(import.meta.url);
      const yamlPath = resolve(
        dirname(require.resolve("yaml/package.json")),
        "browser/index.js"
      );
      return [
        `import yaml from ${JSON.stringify(yamlPath)};`,
        snapshotBindings,
        "const module = { exports: {} };",
        "const exports = module.exports;",
        readScriptSource(
          "injectedScriptSource.ts",
          expectedArtifactBytes,
          expectedArtifactSha256
        ),
        "const LiteInjectedScript = module.exports.InjectedScript();",
        "const liteGetByTestIdSelector = getByTestIdSelector;",
        "const liteParseAriaSnapshot = (text) => { const result = parseAriaSnapshot(yaml, text); if (result.errors.length) throw new Error(result.errors[0].message); return result.fragment; };",
        // The pinned client's `asLocatorDescription` and `locatorCustomDescription`
        // are tree-shaken from this bundle; the primitives they call are not.
        "export { LiteInjectedScript as InjectedScript, liteGetByTestIdSelector as getByTestIdSelector, liteParseAriaSnapshot as parseAriaSnapshot, asLocator, parseSelector };",
      ].join("\n");
    },
  };
}

function readScriptSource(
  name: string,
  expectedBytes: number,
  expectedSha256: string
): string {
  const artifact = readFileSync(
    new URL(`./generated/${name}`, import.meta.url)
  );
  const sha256 = createHash("sha256").update(artifact).digest("hex");
  if (artifact.byteLength !== expectedBytes || sha256 !== expectedSha256) {
    throw new Error(
      `The pinned Playwright ${name} artifact does not match the reviewed build.`
    );
  }
  const text = artifact.toString("utf8");
  const prefix = "export const source = ";
  if (!text.startsWith(prefix) || !text.endsWith(";"))
    throw new Error("Unsupported InjectedScript artifact format.");
  const source: unknown = JSON.parse(text.slice(prefix.length, -1));
  if (typeof source !== "string")
    throw new Error("InjectedScript source must be a string.");
  return source;
}

/**
 * SnapDOM's module as `createRenderer(globals)`, which runs the module with
 * each kept global bound to the value `globals` gives it and returns its
 * exports.
 */
function rendererFactory(code: string, globals: readonly string[]): string {
  const exports = /export\s*\{([^}]*)\};?\s*$/.exec(code);
  if (!exports) throw new Error("Unsupported SnapDOM module format.");
  const returned = exports[1].split(",").map((specifier) => {
    const [local, name = local] = specifier.trim().split(/\s+as\s+/);
    return `${name}: ${local}`;
  });
  return [
    `export function createRenderer({ ${globals.join(", ")} }) {`,
    code.slice(0, exports.index),
    `return { ${returned.join(", ")} };`,
    "}",
  ].join("\n");
}

/**
 * `virtual:playwright-lite-globals`: one live binding per global, which the
 * pinned sources and this package's own modules import in place of the page's
 * global of that name.
 *
 * The snapshot is taken once, when the adapter module evaluates, the way
 * pinned `saveGlobalsSnapshotSource` takes `__pwSnapshotGlobals` at page start.
 * `resolvePageGlobals()` applies pinned `mainWorldGlobalsSnapshotSource`: each
 * binding takes the page's current global while that is still a function (a
 * non-null object for the object builtins), and the snapshot otherwise. This
 * module never reads a global by its bare name, since each such name is one
 * of the bindings it declares. `pageGlobals()` returns the bindings' current
 * values by name.
 */
function pageGlobalsModule(
  functions: readonly string[],
  objects: readonly string[]
): string {
  const names = [...functions, ...objects];
  const valid = (name: string) =>
    objects.includes(name)
      ? `typeof globalThis.${name} === "object" && globalThis.${name}`
      : `typeof globalThis.${name} === "function"`;
  return [
    `const snapshot = { ${names.map((name) => `${name}: globalThis.${name}`).join(", ")} };`,
    `export const pageGlobalNames = ${JSON.stringify(names)};`,
    `export let ${names.map((name) => `${name} = snapshot.${name}`).join(", ")};`,
    `export function pageGlobals() { return { ${names.join(", ")} }; }`,
    "export function resolvePageGlobals() {",
    ...names.map(
      (name) =>
        `  ${name} = ${valid(name)} ? globalThis.${name} : snapshot.${name};`
    ),
    "}",
  ].join("\n");
}

/**
 * The globals pinned server/javascript.ts rebinds in front of the injected and
 * utility sources when a browser has no isolated utility world
 * (`snapshottedFunctionBuiltins` and `snapshottedObjectBuiltins`, read by
 * `mainWorldGlobalsSnapshotSource`), taken from the playwright-core
 * bundle of the pinned commit. Chromium runs those sources in the utility
 * world instead; this adapter shares the page's realm, so it takes the same
 * snapshot.
 */
function readPinnedSnapshotNames(): { functions: string[]; objects: string[] } {
  const require = createRequire(import.meta.url);
  const bundle = readFileSync(
    require.resolve("playwright-core/lib/coreBundle"),
    "utf8"
  );
  const [functions, objects] = [
    "snapshottedFunctionBuiltins",
    "snapshottedObjectBuiltins",
  ].map((list) => {
    const match = new RegExp(`${list} = \\[([^\\]]*)\\];`).exec(bundle);
    if (!match)
      throw new Error(`The pinned Playwright bundle has no ${list} list.`);
    return [
      ...match[1].replace(/\/\/.*$/gm, "").matchAll(/"([A-Za-z]+)"/g),
    ].map(([, name]) => name);
  });
  const sha256 = createHash("sha256")
    .update(JSON.stringify([...functions, ...objects]))
    .digest("hex");
  if (sha256 !== expectedSnapshotNamesSha256)
    throw new Error(
      `The pinned Playwright globals snapshot (sha256 ${sha256}) does not match the reviewed build.`
    );
  return { functions, objects };
}

/**
 * The extension table pinned server/fileUploadUtils.ts consults through
 * `mime.getType(name)`: the instance that pinned playwright-core bundles as utilsBundle's `mime`. Mime has
 * no public enumeration, so the table comes from its `_getTestState()` hook.
 */
function readPinnedMimeTypes(): string {
  const require = createRequire(import.meta.url);
  const { mime } = require("playwright-core/lib/utilsBundle") as {
    mime: { _getTestState(): { types: Map<string, string> } };
  };
  const json = JSON.stringify(Object.fromEntries(mime._getTestState().types));
  const sha256 = createHash("sha256").update(json).digest("hex");
  if (sha256 !== expectedMimeTypesSha256)
    throw new Error(
      `The pinned Playwright mime table (sha256 ${sha256}) does not match the reviewed build.`
    );
  return json;
}
