#!/usr/bin/env node
// standards-lint — keeps CODING_STANDARDS.md and the checks it cites in step.
//
// CODING_STANDARDS.md names the check behind each mechanical standard as an
// inline-code reference: `depcruise:<rule>`, `eslint:<name>`, `pnpm:<script>`
// or `check:<path>`. Two directions are checked:
//
//   1. Every reference resolves: the dependency-cruiser rule exists, the
//      eslint rule or selector group appears in eslint.config.mjs, the
//      package.json script exists, the checked file exists. A renamed or
//      deleted check otherwise leaves the standard claiming an enforcement
//      that no longer runs.
//   2. Every dependency-cruiser rule and every `pnpm lint` step is cited.
//      A new rule that never reaches the standards file is invisible to
//      reviewers, who then re-review what the check already decided.
//
// CommonJS, plain `node`. No external dependencies (only fs + path).

const { existsSync, readFileSync } = require("node:fs");
const path = require("node:path");

const REPO_ROOT = path.resolve(__dirname, "../..");
const STANDARDS = "CODING_STANDARDS.md";
const SELF_SCRIPT = "standards-lint";

const REF_RE = /`(depcruise|eslint|pnpm|check):([^`<>]+)`/g;

function read(rel) {
  return readFileSync(path.join(REPO_ROOT, rel), "utf8");
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Script names a `pnpm lint` chain runs, e.g. "pnpm run crew-lint" -> crew-lint.
// The leading `eslint ...` step is the eslint config itself, not a script.
function lintChainScripts(lintScript) {
  return lintScript
    .split("&&")
    .map((step) => step.trim())
    .map((step) => /^pnpm\s+(?:run\s+)?(\S+)/.exec(step))
    .filter(Boolean)
    .map((m) => m[1]);
}

function main() {
  const standardsPath = path.join(REPO_ROOT, STANDARDS);
  if (!existsSync(standardsPath)) {
    console.error(`[ERROR] standards-lint: ${STANDARDS} not found`);
    process.exit(1);
  }
  const standards = read(STANDARDS);
  const refs = [...standards.matchAll(REF_RE)].map((m) => ({ kind: m[1], name: m[2].trim() }));

  const depcruiseRules = require(path.join(REPO_ROOT, ".dependency-cruiser.cjs")).forbidden.map(
    (r) => r.name,
  );
  const eslintConfig = read("eslint.config.mjs");
  const scripts = JSON.parse(read("package.json")).scripts;

  const errors = [];

  // 1. Every reference resolves.
  for (const { kind, name } of refs) {
    const label = `\`${kind}:${name}\``;
    if (kind === "depcruise" && !depcruiseRules.includes(name)) {
      errors.push(`${label}: no rule named "${name}" in .dependency-cruiser.cjs`);
    } else if (
      kind === "eslint" &&
      !eslintConfig.includes(`"${name}"`) &&
      !eslintConfig.includes(`'${name}'`) &&
      !new RegExp(`\\b${escapeRe(name)}\\b`).test(eslintConfig)
    ) {
      errors.push(`${label}: "${name}" does not appear in eslint.config.mjs`);
    } else if (kind === "pnpm" && !(name in scripts)) {
      errors.push(`${label}: no script named "${name}" in package.json`);
    } else if (kind === "check" && !existsSync(path.join(REPO_ROOT, name))) {
      errors.push(`${label}: file not found`);
    }
  }

  // 2. Every dependency-cruiser rule and every `pnpm lint` step is cited.
  const cited = (kind, name) => refs.some((r) => r.kind === kind && r.name === name);
  for (const rule of depcruiseRules) {
    if (!cited("depcruise", rule)) {
      errors.push(`dependency-cruiser rule "${rule}" is not cited as \`depcruise:${rule}\``);
    }
  }
  for (const script of lintChainScripts(scripts.lint || "")) {
    if (script === SELF_SCRIPT) continue;
    // The depcruise step is covered by citing its rules individually.
    if (script === "depcruise" && refs.some((r) => r.kind === "depcruise")) continue;
    if (!cited("pnpm", script)) {
      errors.push(`\`pnpm lint\` step "${script}" is not cited as \`pnpm:${script}\``);
    }
  }

  if (errors.length === 0) {
    console.log(
      `[OK] standards-lint: ${refs.length} reference(s) in ${STANDARDS} resolve; ` +
        `${depcruiseRules.length} dependency-cruiser rule(s) and the pnpm lint chain are cited`,
    );
    process.exit(0);
  }

  console.error(`[ERROR] standards-lint: ${errors.length} problem(s) in ${STANDARDS}:`);
  for (const e of errors) console.error(`  [ERROR] ${e}`);
  console.error("  Fix the reference, or add the missing standard's line, in the same change");
  console.error("  that renamed or added the check.");
  process.exit(1);
}

main();
