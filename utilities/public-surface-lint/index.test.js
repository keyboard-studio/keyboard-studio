// Tests for public-surface-lint parsers and the unused-name judgement.
// Run: `pnpm test:public-surface-lint` (node --test).

const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  parsePublicNames,
  parseStarExports,
  resolvePublicNames,
  parseUsedNames,
  isTestFile,
  findUnused,
} = require("./index.js");

const PKG = "@keyboard-studio/engine";

test("parsePublicNames: brace exports, aliases, type blocks, declarations", () => {
  const src = `
    // export { CommentedOut } from "./x.js";
    export { alpha, beta as gamma } from "./index.js";
    export type { Delta, type Epsilon } from "./index.js";
    export const zeta = 1;
    export interface Eta { x: number }
  `;
  assert.deepEqual(parsePublicNames(src).sort(), [
    "Delta",
    "Epsilon",
    "Eta",
    "alpha",
    "gamma",
    "zeta",
  ]);
});

test("star exports resolve into sibling modules (no gate bypass)", () => {
  const fs = require("node:fs");
  const os = require("node:os");
  const path = require("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "psl-"));
  fs.writeFileSync(path.join(dir, "public.ts"), 'export * from "./index.js";\n');
  fs.writeFileSync(
    path.join(dir, "index.ts"),
    'export { alpha } from "./a.js";\nexport type { Beta } from "./b.js";\n',
  );
  assert.deepEqual(parseStarExports('export * from "./index.js";'), ["./index.js"]);
  assert.deepEqual(resolvePublicNames(path.join(dir, "public.ts")).sort(), ["Beta", "alpha"]);
});

test("parseUsedNames: named, type, aliased and re-export imports", () => {
  const src = `
    import { alpha, type Beta, gamma as g } from "${PKG}";
    import type { Delta } from "${PKG}";
    export { epsilon } from "${PKG}";
    import { zeta } from "${PKG}/simulator";
    import { eta } from "./local.js";
  `;
  assert.deepEqual([...parseUsedNames(src, PKG)].sort(), [
    "Beta",
    "Delta",
    "alpha",
    "epsilon",
    "gamma",
  ]);
});

test("parseUsedNames: dynamic import destructure", () => {
  const src = `
    const { alpha, beta: b } = await import("${PKG}");
    const { gamma } = await import("${PKG}/caps");
  `;
  assert.deepEqual([...parseUsedNames(src, PKG)].sort(), ["alpha", "beta"]);
});

test("parseUsedNames: namespace member access, static and dynamic", () => {
  const src = `
    import * as engine from "${PKG}";
    const other = await import("${PKG}");
    engine.alpha();
    const x: other.Beta = make();
    unrelated.gamma();
  `;
  assert.deepEqual([...parseUsedNames(src, PKG)].sort(), ["Beta", "alpha"]);
});

test("parseUsedNames: lazy-import wrapper seam (services.ts pattern)", () => {
  const src = `
    type EngineModule = typeof import("${PKG}");
    function importEngine(): Promise<EngineModule> {
      return importOrReload(() => import(/* @vite-ignore */ "${PKG}"));
    }
    type Ldml = Pick<EngineModule, "buildLdmlExport" | "parseKmn">;
    async function f(): Promise<EngineModule["toZip"]> {
      const { buildKmp } = await importEngine();
      const e = await importEngine();
      return e.toZip ?? buildKmp;
    }
  `;
  assert.deepEqual([...parseUsedNames(src, PKG)].sort(), [
    "buildKmp",
    "buildLdmlExport",
    "parseKmn",
    "toZip",
  ]);
});

test("parseUsedNames: hand-written module interface cast (useKeyboardArtifact pattern)", () => {
  const src = `
    interface EngineModule {
      compile: () => Promise<void>;
      stripDanglingAssetStores?: (kmn: string) => string;
    }
    async function loadEngine(): Promise<EngineModule | null> {
      const mod = await import(/* @vite-ignore */ "${PKG}");
      return mod as EngineModule;
    }
  `;
  assert.deepEqual([...parseUsedNames(src, PKG)].sort(), [
    "compile",
    "stripDanglingAssetStores",
  ]);
});

test("parseUsedNames: comments and same-named locals do not count", () => {
  const src = `
    // import { alpha } from "${PKG}";
    const beta = 1;
    /* import { gamma } from "${PKG}"; */
  `;
  assert.deepEqual([...parseUsedNames(src, PKG)], []);
});

test("isTestFile: test/spec files and test-support trees", () => {
  assert.equal(isTestFile("packages/studio/src/a.test.ts"), true);
  assert.equal(isTestFile("packages/studio/e2e/a.spec.ts"), true);
  assert.equal(isTestFile("packages/studio/src/test/harness.ts"), true);
  assert.equal(isTestFile("packages/studio/src/lib/a.ts"), false);
  assert.equal(isTestFile("utilities/corpus-eval/evaluate.ts"), false);
});

test("findUnused: used passes, test-only and unused fail with area named", () => {
  const byArea = new Map([
    ["marks", ["alpha", "beta"]],
    ["codec", ["gamma"]],
  ]);
  const unused = findUnused(byArea, new Set(["alpha"]), new Set(["beta"]));
  assert.deepEqual(unused, [
    { area: "codec", name: "gamma", testOnly: false },
    { area: "marks", name: "beta", testOnly: true },
  ]);
});
