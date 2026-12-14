#!/usr/bin/env node
// public-surface-lint — every name on a package's public surface must earn
// its place (GitHub issue #3063; rulings by Matthew, 2026-12-13).
//
// A public name is "used" only if it has a production (non-test) caller
// OUTSIDE its own package, importing from the package root. Test-only use
// and same-package cross-area use do not justify a root export: tests import
// module files directly, and internal code imports the area internally.
// There is no allowlist and no baseline — an unused name is demoted from
// the area's public.ts (the implementation and internal barrel stay), and
// re-adding it when a caller lands is a one-line edit.
//
// v1 scope: the engine root only. PACKAGES is a list so contracts /
// keyboard-lint / glottolog slot in later by adding an entry.
//
// The scan parses import statements (named, type-only, re-export, dynamic
// import() destructure, namespace member access) — never text search, so a
// same-named local cannot fake a caller.
//
// Run: `pnpm public-surface-lint` (== `node utilities/public-surface-lint/index.js`)
// Wired into `pnpm lint`. Must stay GREEN.
// Dependency-free CommonJS, matching utilities/crew-lint.

const { readFileSync, readdirSync, existsSync, statSync } = require("node:fs");
const path = require("node:path");

const REPO_ROOT = path.resolve(__dirname, "../..");

// One entry per gated package. `publicDir` holds one `<area>/public.ts` per
// area (the engine convention); `consumerRoots` are scanned for callers and
// `excludeDir` (the package itself) is skipped within them.
const PACKAGES = [
  {
    name: "@keyboard-studio/engine",
    publicDir: "packages/engine/src",
    excludeDir: "packages/engine",
    consumerRoots: ["packages", "utilities", "api", "scripts"],
  },
];

const SKIP_DIRS = new Set(["node_modules", "dist", ".git", "worktrees"]);
const SOURCE_EXT = /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;

// ---------------------------------------------------------------------------
// Source handling
// ---------------------------------------------------------------------------

/** Remove // and block comments, respecting string/template literals. */
function stripComments(src) {
  let out = "";
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    const next = src[i + 1] ?? "";
    if (c === '"' || c === "'" || c === "`") {
      // Copy the literal verbatim (handling escapes; template ${} nesting is
      // not tracked — a comment marker inside a template expression is the
      // only casualty, and it cannot hide an import statement).
      let j = i + 1;
      while (j < src.length && src[j] !== c) {
        if (src[j] === "\\") j++;
        j++;
      }
      out += src.slice(i, j + 1);
      i = j + 1;
    } else if (c === "/" && next === "/") {
      while (i < src.length && src[i] !== "\n") i++;
    } else if (c === "/" && next === "*") {
      i += 2;
      while (i < src.length && !(src[i] === "*" && src[i + 1] === "/")) {
        if (src[i] === "\n") out += "\n";
        i++;
      }
      i += 2;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

/** Split an import/export brace list into { name, alias, isType } entries. */
function parseNameList(list) {
  const entries = [];
  for (const raw of list.split(",")) {
    let part = raw.trim();
    if (part === "") continue;
    let isType = false;
    if (/^type\s+/.test(part)) {
      isType = true;
      part = part.replace(/^type\s+/, "");
    }
    const [name, alias] = part.split(/\s+as\s+/).map((s) => s.trim());
    if (/^[A-Za-z_$][\w$]*$/.test(name)) {
      entries.push({ name, alias: alias ?? name, isType });
    }
  }
  return entries;
}

/**
 * Public names declared by one area's public.ts source: the alias side of
 * `export { X as Y }` (Y is what consumers import), plus direct
 * `export const/function/class/interface/type/enum X` declarations.
 */
function parsePublicNames(src) {
  const code = stripComments(src);
  const names = [];
  for (const m of code.matchAll(/export\s+(?:type\s+)?\{([^{}]*)\}/g)) {
    for (const e of parseNameList(m[1])) names.push(e.alias);
  }
  for (const m of code.matchAll(
    /export\s+(?:declare\s+)?(?:abstract\s+)?(?:const|function|class|interface|type|enum)\s+([A-Za-z_$][\w$]*)/g,
  )) {
    names.push(m[1]);
  }
  for (const m of code.matchAll(/export\s+\*\s+as\s+([A-Za-z_$][\w$]*)\s+from/g)) {
    names.push(m[1]);
  }
  return names;
}

/** Relative module specifiers re-exported via `export * from "./x.js"`. */
function parseStarExports(src) {
  const code = stripComments(src);
  return [...code.matchAll(/export\s+\*\s+from\s+["']([^"']+)["']/g)].map((m) => m[1]);
}

/**
 * All public names a file exports, resolving `export *` chains into the
 * sibling modules they point at (caps/touch-upgrades public.ts are star
 * re-exports of their index.ts — a star must not be a gate bypass).
 */
function resolvePublicNames(file, seen = new Set()) {
  if (seen.has(file) || !existsSync(file)) return [];
  seen.add(file);
  const src = readFileSync(file, "utf8");
  const names = parsePublicNames(src);
  for (const spec of parseStarExports(src)) {
    if (!spec.startsWith(".")) continue;
    const base = path.resolve(path.dirname(file), spec.replace(/\.js$/, ""));
    for (const candidate of [`${base}.ts`, `${base}.tsx`, path.join(base, "index.ts")]) {
      if (existsSync(candidate)) {
        names.push(...resolvePublicNames(candidate, seen));
        break;
      }
    }
  }
  return names;
}

/**
 * Names a consumer source imports from the package root: named/type imports,
 * re-exports, dynamic import() destructures, and namespace member access.
 * The imported (pre-alias) name is what counts as used.
 */
function parseUsedNames(src, packageName) {
  const code = stripComments(src);
  const pkg = packageName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const used = new Set();

  // import { A, type B, C as D } from "pkg"  /  export { A } from "pkg"
  const braceRe = new RegExp(
    `(?:import|export)\\s+(?:type\\s+)?\\{([^{}]*)\\}\\s+from\\s+["']${pkg}["']`,
    "g",
  );
  for (const m of code.matchAll(braceRe)) {
    for (const e of parseNameList(m[1])) used.add(e.name);
  }

  // const { A, B: c } = await import("pkg")
  const dynRe = new RegExp(
    `\\{([^{}]*)\\}\\s*=\\s*(?:await\\s+)?import\\(\\s*["']${pkg}["']\\s*\\)`,
    "g",
  );
  for (const m of code.matchAll(dynRe)) {
    for (const raw of m[1].split(",")) {
      const name = raw.split(":")[0].trim();
      if (/^[A-Za-z_$][\w$]*$/.test(name)) used.add(name);
    }
  }

  // import * as ns from "pkg"  /  const ns = await import("pkg"), then ns.A
  const nsNames = [];
  for (const m of code.matchAll(
    new RegExp(`import\\s+\\*\\s+as\\s+([A-Za-z_$][\\w$]*)\\s+from\\s+["']${pkg}["']`, "g"),
  )) {
    nsNames.push(m[1]);
  }
  for (const m of code.matchAll(
    new RegExp(
      `(?:const|let|var)\\s+([A-Za-z_$][\\w$]*)\\s*=\\s*(?:await\\s+)?import\\(\\s*["']${pkg}["']\\s*\\)`,
      "g",
    ),
  )) {
    nsNames.push(m[1]);
  }
  for (const ns of nsNames) {
    for (const m of code.matchAll(new RegExp(`\\b${ns}\\.([A-Za-z_$][\\w$]*)`, "g"))) {
      used.add(m[1]);
    }
  }

  // Lazy-import seams (studio's services.ts / useKeyboardArtifact.ts): a
  // local wrapper whose body dynamically imports the package, destructured
  // or member-accessed at call sites; a `typeof import("pkg")` type alias
  // used via Pick<Alias, "x"> / Alias["x"]; and a hand-written interface
  // the dynamically imported module is cast to (its keys are the contract).
  const dynImport = new RegExp(`import\\(\\s*(?:/\\*[\\s\\S]*?\\*/\\s*)?["']${pkg}["']\\s*\\)`);
  if (dynImport.test(code)) {
    const wrappers = new Set();
    for (const m of code.matchAll(/(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/g)) {
      if (dynImport.test(code.slice(m.index, m.index + 800))) wrappers.add(m[1]);
    }
    for (const m of code.matchAll(
      /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?\(/g,
    )) {
      if (dynImport.test(code.slice(m.index, m.index + 400))) wrappers.add(m[1]);
    }
    for (const fn of wrappers) {
      for (const m of code.matchAll(
        new RegExp(`\\{([^{}]*)\\}\\s*=\\s*(?:await\\s+)?${fn}\\(`, "g"),
      )) {
        for (const raw of m[1].split(",")) {
          const name = raw.split(":")[0].trim();
          if (/^[A-Za-z_$][\w$]*$/.test(name)) used.add(name);
        }
      }
      for (const m of code.matchAll(
        new RegExp(`(?:const|let|var)\\s+([A-Za-z_$][\\w$]*)\\s*=\\s*(?:await\\s+)?${fn}\\(`, "g"),
      )) {
        for (const u of code.matchAll(new RegExp(`\\b${m[1]}\\.([A-Za-z_$][\\w$]*)`, "g"))) {
          used.add(u[1]);
        }
      }
    }
    for (const m of code.matchAll(
      new RegExp(`type\\s+([A-Za-z_$][\\w$]*)\\s*=\\s*typeof\\s+import\\(\\s*["']${pkg}["']\\s*\\)`, "g"),
    )) {
      const alias = m[1];
      for (const p of code.matchAll(new RegExp(`Pick<\\s*${alias}\\s*,([\\s\\S]*?)>`, "g"))) {
        for (const s of p[1].matchAll(/["']([A-Za-z_$][\w$]*)["']/g)) used.add(s[1]);
      }
      for (const s of code.matchAll(new RegExp(`\\b${alias}\\[["']([A-Za-z_$][\\w$]*)["']\\]`, "g"))) {
        used.add(s[1]);
      }
    }
    // const mod = await import("pkg"); ... return mod as SomeInterface;
    for (const m of code.matchAll(/\bas\s+([A-Z][\w$]*)\b/g)) {
      const iface = new RegExp(`interface\\s+${m[1]}\\s*\\{`).exec(code);
      if (!iface) continue;
      let depth = 0;
      let i = iface.index + iface[0].length - 1;
      const start = i;
      for (; i < code.length; i++) {
        if (code[i] === "{") depth++;
        else if (code[i] === "}" && --depth === 0) break;
      }
      const body = code.slice(start, i);
      // Top-level keys only: minimum indent among key-like lines (nested
      // return-type object keys are indented deeper).
      const keyLines = [...body.matchAll(/^([ \t]+)([A-Za-z_$][\w$]*)\??:/gm)];
      if (keyLines.length > 0) {
        const minIndent = Math.min(...keyLines.map((k) => k[1].length));
        for (const k of keyLines) if (k[1].length === minIndent) used.add(k[2]);
      }
    }
  }

  return used;
}

/** Test files and test-support trees do not count as production callers. */
function isTestFile(relPath) {
  const p = relPath.split(path.sep).join("/");
  return (
    /\.(?:test|spec)\.[tj]sx?$/.test(p) ||
    p.includes("/__tests__/") ||
    p.includes("/src/test/") ||
    p.includes("/e2e/")
  );
}

// ---------------------------------------------------------------------------
// Tree walking
// ---------------------------------------------------------------------------

function walk(dir, excludeAbs, out) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name) || abs === excludeAbs) continue;
      walk(abs, excludeAbs, out);
    } else if (entry.isFile() && SOURCE_EXT.test(entry.name)) {
      out.push(abs);
    }
  }
  return out;
}

/** Map area -> public names, from `<publicDir>/<area>/public.ts` files. */
function readPublicSurface(pkg, root = REPO_ROOT) {
  const publicDir = path.join(root, pkg.publicDir);
  const byArea = new Map();
  for (const entry of readdirSync(publicDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const file = path.join(publicDir, entry.name, "public.ts");
    if (!existsSync(file)) continue;
    byArea.set(entry.name, [...new Set(resolvePublicNames(file))]);
  }
  return byArea;
}

/** Names with production callers, and names with only test callers. */
function readCallers(pkg, root = REPO_ROOT) {
  const excludeAbs = path.join(root, pkg.excludeDir);
  const used = new Set();
  const testUsed = new Set();
  for (const consumerRoot of pkg.consumerRoots) {
    const files = walk(path.join(root, consumerRoot), excludeAbs, []);
    for (const file of files) {
      const rel = path.relative(root, file);
      // The gate's own fixtures/tests must not count as callers.
      if (rel.startsWith(path.join("utilities", "public-surface-lint"))) continue;
      const names = parseUsedNames(readFileSync(file, "utf8"), pkg.name);
      const target = isTestFile(rel) ? testUsed : used;
      for (const n of names) target.add(n);
    }
  }
  return { used, testUsed };
}

/**
 * Unused public names: [{ area, name, testOnly }], sorted by area then name.
 * A name exported by two areas is judged per area (each export must earn
 * its place; in practice the engine root forbids duplicates by compile).
 */
function findUnused(byArea, used, testUsed) {
  const unused = [];
  for (const [area, names] of [...byArea.entries()].sort()) {
    for (const name of [...names].sort()) {
      if (!used.has(name)) {
        unused.push({ area, name, testOnly: testUsed.has(name) });
      }
    }
  }
  return unused;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

function main() {
  let failed = false;
  for (const pkg of PACKAGES) {
    const byArea = readPublicSurface(pkg);
    const { used, testUsed } = readCallers(pkg);
    const unused = findUnused(byArea, used, testUsed);
    const total = [...byArea.values()].reduce((n, v) => n + v.length, 0);
    if (unused.length === 0) {
      console.log(
        `public-surface-lint: ${pkg.name} OK — ${total} public names, all with production callers outside the package.`,
      );
      continue;
    }
    failed = true;
    console.error(
      `public-surface-lint: ${pkg.name} has ${unused.length} public name(s) with no production caller outside the package:`,
    );
    for (const { area, name, testOnly } of unused) {
      console.error(
        `  ${pkg.publicDir}/${area}/public.ts: ${name}` +
          (testOnly ? " (test-only caller — tests import module files directly)" : ""),
      );
    }
    console.error(
      "Remedy: demote each name from its area public.ts (implementation stays), " +
        "or land a production caller importing it from the package root. " +
        "No allowlist (issue #3063).",
    );
  }
  process.exit(failed ? 1 : 0);
}

if (require.main === module) main();

module.exports = {
  PACKAGES,
  stripComments,
  parsePublicNames,
  parseStarExports,
  resolvePublicNames,
  parseUsedNames,
  isTestFile,
  findUnused,
  readPublicSurface,
  readCallers,
};
