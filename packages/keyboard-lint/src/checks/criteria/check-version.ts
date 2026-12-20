// Checks 2.3 / 2.4 / 2.5 — the shared &KEYBOARDVERSION validator

import type { KeyboardIR, ReviewContext } from "@keyboard-studio/contracts";
import { checkFailed as failed, checkPassed as pass, type CheckResult, criteriaFinding as finding, kmnPath } from
  "./_shared.js";

const fail = (f: Parameters<typeof finding>[0]): CheckResult => failed(f.code, [finding(f)]);

const NUMERIC = /^\d+$/;

const versionOf = (ir: KeyboardIR): string => ir.header.version.trim();
// 2.3-2.5 scaffold: absent version is met-moot (judged by 3.6/7.1).
const versionCheck = (ir: KeyboardIR, ok: boolean, line: string, f: Parameters<typeof finding>[0]): CheckResult =>
  versionOf(ir) === "" ? pass(f.code, [NO_VERSION])
  : ok ? pass(f.code, [`File: ${kmnPath(ir.header.keyboardId)}`, line]) : fail(f);

const NO_VERSION = "No version declared (judged by the version-match checks).";

/** 2.3 — the version is dot-separated and entirely numeric. */
export function checkVersionFormat(ir: KeyboardIR): CheckResult {
  const version = versionOf(ir);
  return versionCheck(ir, version.split(".").every((c) => NUMERIC.test(c)),
    `Version "${version}": dot-separated and entirely numeric.`, {
    code: "KM_LINT_VERSION_FORMAT", file: kmnPath(ir.header.keyboardId),
    message: `Keyboard version "${version}" is not dot-separated and entirely numeric.`,
    hint: 'Use a version of dot-separated numbers only, e.g. "1.0" or "2.10.3".' });
}

/** 2.4 — no version component has a leading zero. */
export function checkVersionLeadingZero(ir: KeyboardIR): CheckResult {
  const version = versionOf(ir);
  const offenders = version.split(".").filter((c) => NUMERIC.test(c) && c.length > 1 && c.startsWith("0"));
  return versionCheck(ir, offenders.length === 0, `Version "${version}": no leading zeros.`, {
    code: "KM_LINT_VERSION_LEADING_ZERO", file: kmnPath(ir.header.keyboardId),
    message: `Keyboard version "${version}" has component(s) with a leading zero: ${offenders.join(", ")}.`,
    hint: 'Remove the leading zero from each version component ("01" → "1").' });
}

/** 2.5 — the version has no `v` prefix and no non-numeric labels. */
export function checkVersionVPrefix(ir: KeyboardIR): CheckResult {
  const version = versionOf(ir);
  const hasVPrefix = /^v/i.test(version);
  const labels = version.split(".").filter((c) => !NUMERIC.test(c));
  const reasons = [...(hasVPrefix ? ['it starts with a "v" prefix'] : []),
    ...(labels.length > 0 ? [`component(s) ${labels.join(", ")} are not numeric labels`] : [])];
  return versionCheck(ir, !hasVPrefix && labels.length === 0,
    `Version "${version}": no v prefix, no non-numeric labels.`, {
    code: "KM_LINT_VERSION_V_PREFIX", file: kmnPath(ir.header.keyboardId),
    message: `Keyboard version "${version}" is not a plain numeric version: ${reasons.join(" and ")}.`,
    hint: 'Drop any "v" prefix and any suffix labels ("-beta", "rc1") from the version.' });
}

/** Numeric dot-compare of two version strings (mirrors the assembly's). */
function compareDotVersions(a: string, b: string): number {
  const pa = a.split(".").map((p) => Number.parseInt(p, 10) || 0);
  const pb = b.split(".").map((p) => Number.parseInt(p, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/** 2.6 — the new version is strictly greater than the previously */
export function checkVersionNotIncremented(ir: KeyboardIR,
  review: ReviewContext | undefined, kpsFileNames: readonly string[]): CheckResult {
  const code = "KM_LINT_VERSION_NOT_INCREMENTED";
  const prVersion = versionOf(ir);
  const file = kmnPath(ir.header.keyboardId);
  if (review === undefined || !review.isPr) {
    return pass(code, ["Already deployed; version history is the repo."]);
  }
  if (prVersion === "") return pass(code, [NO_VERSION]);
  const base = review.baseKmnVersion;
  if (base === undefined) {
    return pass(code, []); // unreachable: assembly names missing lookup
  }
  const sha7 = base.baseSha.slice(0, 7);
  const baseVersion = (base.version ?? "").trim();
  if (baseVersion === "") {
    return pass(code, [`Base declares no version (base commit ${sha7}); nothing to increment from.`]);
  }
  const cmp = compareDotVersions(prVersion, baseVersion);
  if (cmp > 0) {
    return pass(code, [`Version "${prVersion}" > "${baseVersion}" (base commit ${sha7}).`]);
  }
  if (cmp < 0) {
    return fail({
    code: "KM_LINT_VERSION_NOT_INCREMENTED", file,
        message: `Version "${prVersion}" is less than the base version "${baseVersion}".`,
        hint: `Use a version strictly greater than "${baseVersion}".`,
  });
  }
  // Equal: upgrade must bump; new keyboard has nothing to increment from (1.5).
  if (isUpgrade(ir, review)) {
    if (classifyChanges(ir, review, kpsFileNames).pkg.length === 0)
      return pass(code, [
        `No package file changed; the deployed version "${baseVersion}" stands (base commit ${sha7}).`]);
    const bumped = suggestBump(baseVersion);
    return fail({
    code: "KM_LINT_VERSION_NOT_INCREMENTED", file,
        message: `Version not incremented from "${baseVersion}": an upgrade must bump the version.`, hint:
          `Bump the version past "${baseVersion}"` + (bumped ? ` — e.g. "${bumped}".` : "."),
  });
  }
  return pass(code, [`New keyboard; no previous version to increment from (base commit ${sha7}).`]);
}

/** Suggest the next patch version ("1.0" → "1.0.1", "2" → "2.0.1"). */
function suggestBump(version: string): string {
  const parts = version.split(".");
  while (parts.length < 3) parts.push("0");
  const patch = Number.parseInt(parts[parts.length - 1] ?? "0", 10) || 0;
  parts[parts.length - 1] = String(patch + 1);
  return parts.join(".");
}

/** The PR's changed files under the judged keyboard's folder (folder-relative). */
function changedInFolder(ir: KeyboardIR, review: ReviewContext): string[] {
  const segments = review.repoPath.split("/").filter((s) => s !== "");
  const folder =
    `${segments[0] ?? ""}/${segments[1] ?? ""}/${ir.header.keyboardId}/`.toLowerCase();
  return (review.treePaths ?? [])
    .filter((p) => p.toLowerCase().startsWith(folder))
    .map((p) => p.slice(folder.length));
}

/** Upgrade = the folder exists at base in the PR's tier and the PR */
function isUpgrade(ir: KeyboardIR, review: ReviewContext): boolean {
  const newTier = (review.repoPath.split("/").find((s) => s !== "") ?? "").toLowerCase();
  return ( (review.idConflictAtBase?.existingTiers ?? []).some(
      (t) => t.toLowerCase() === newTier, ) && changedInFolder(ir, review).length > 0
  );
}

// Compiled sources + .kps ship; else only if .kps lists it.
const COMPILED_SOURCES = /\.(kmn|kvks|keyman-touch-layout|kps)$/i;

const baseName = (p: string): string => (p.split(/[\\/]/).pop() ?? "").toLowerCase();

/** Split the folder's changed files into shipped vs not, by the .kps <Files> list. */
function classifyChanges(ir: KeyboardIR, review: ReviewContext, kpsFileNames: readonly string[],
): { pkg: string[]; other: string[] } {
  const shipped = new Set(kpsFileNames.map(baseName));
  const pkg: string[] = [];
  const other: string[] = [];
  for (const p of changedInFolder(ir, review)) {
    (COMPILED_SOURCES.test(p) || shipped.has(baseName(p)) ? pkg : other).push(p);
  }
  return { pkg, other };
}

const listed = (files: readonly string[]): string => files.length === 0 ? "none" : files.join(", ");

/** The shared PR facts 2.1/2.2 judge from, or a met-moot reason line */
function bumpFacts(ir: KeyboardIR, review: ReviewContext | undefined, kpsFileNames: readonly string[],
): | { moot: string[] }
  | { pkg: string[]; other: string[]; baseVersion: string; prVersion: string; sha7: string } {
  if (review === undefined || !review.isPr)
    return { moot: ["Already deployed; version history is the repo."] };
  const base = review.baseKmnVersion;
  if (base === undefined) return { moot: [] }; // unreachable, as above
  if (versionOf(ir) === "") return { moot: [NO_VERSION] };
  const sha7 = base.baseSha.slice(0, 7);
  const { pkg, other } = classifyChanges(ir, review, kpsFileNames);
  const baseVersion = (base.version ?? "").trim();
  if (!isUpgrade(ir, review) || baseVersion === "")
    return {
      moot: [
        `New keyboard submission: ${review.repoPath} has no released version at base commit ${sha7}, so there is nothing to bump from.`,
        `Files added: ${listed([...pkg, ...other])}.`],
    };
  return { pkg, other, baseVersion, prVersion: versionOf(ir), sha7 };
}

/** 2.1 — if any file that ships in the package changed, the version was */
export function checkVersionBumpRequired(ir: KeyboardIR,
  review: ReviewContext | undefined, kpsFileNames: readonly string[]): CheckResult {
  const code = "KM_LINT_VERSION_NOT_BUMPED";
  const f = bumpFacts(ir, review, kpsFileNames);
  if ("moot" in f) return pass(code, f.moot);
  const { pkg, other, baseVersion, prVersion, sha7 } = f;
  if (pkg.length === 0)
    return pass(code, [`No package file changed (changed: ${listed(other)}); no version bump required.`]);
  if (compareDotVersions(prVersion, baseVersion) > 0)
    return pass(code, [`Package files changed: ${listed(pkg)}.`,
      `Version bumped "${baseVersion}" → "${prVersion}" (base commit ${sha7}).`]);
  return fail({
    code: "KM_LINT_VERSION_NOT_BUMPED", file: kmnPath(ir.header.keyboardId),
    message: `Package files changed (${listed(pkg)}), but the version was not bumped from "${baseVersion}".`,
    hint: `Bump the version past "${baseVersion}" — e.g. "${suggestBump(baseVersion)}".`,
  });
}

/** 2.2 — a bump is not required when only non-package files changed. */
export function checkSpuriousVersionBump(ir: KeyboardIR,
  review: ReviewContext | undefined, kpsFileNames: readonly string[]): CheckResult {
  const code = "KM_LINT_SPURIOUS_VERSION_BUMP";
  const f = bumpFacts(ir, review, kpsFileNames);
  if ("moot" in f) return pass(code, f.moot);
  const { pkg, other, baseVersion, prVersion } = f;
  if (pkg.length > 0)
    return pass(code, [`Package files changed (${listed(pkg)}), so a bump is required — judged by 2.1.`]);
  const moved = compareDotVersions(prVersion, baseVersion) !== 0;
  return pass(code, [`Only non-package files changed: ${listed(other)}.`, moved
      ? `Version moved "${baseVersion}" → "${prVersion}" anyway: allowed, but not required.`
      : `Version stays "${baseVersion}": no bump needed.`]);
}
