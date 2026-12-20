// Checks 1.2b / 1.3b / 1.4b / 19.1b / 19.2b and KM_LINT_FILES_OUTSIDE_FOLDER

import type { ReviewContext } from "@keyboard-studio/contracts";
import { checkFailed as failed, checkPassed as pass, criteriaFinding as finding, mergeResults as merge, type CheckResult } from
  "./_shared.js";

const fail = (f: Parameters<typeof finding>[0]): CheckResult => failed(f.code, [finding(f)]);
const verdict = (ok: boolean, evidence: string[], f: Parameters<typeof finding>[0]): CheckResult =>
  ok ? pass(f.code, evidence) : fail(f);

export interface RepoContextFacts {
  keyboardId: string;
  review: ReviewContext;
}

const SOURCE_EXTS = [".kmn", ".kps", ".kpj", ".kvks", ".ico", ".keyman-touch-layout", ".php"];
const segmentsOf = (p: string): string[] => p.split("/").filter((s) => s !== "");
const adaptedLineOf = (t: string): string | undefined =>
  t.split("\n").find((l) => /adapted\s+from/i.test(l))?.trim();

/** 1.2b — the keyboard folder is not under release/ or experimental/. */
export function checkRepoPlacementBad(facts: RepoContextFacts): CheckResult {
  const p = facts.review.repoPath.toLowerCase();
  return verdict(p.startsWith("release/") || p.startsWith("experimental/"),
    [`Keyboard folder: ${facts.review.repoPath}`], {
    code: "KM_LINT_REPO_PLACEMENT_BAD", file: facts.review.repoPath,
    message: `The keyboard folder "${facts.review.repoPath}" is not under release/ or experimental/.`,
    hint: "Move the keyboard under release/<org>/<id> or experimental/<org>/<id>.",
  });
}

/** 1.3b — the keyboard is not under an organizing subfolder */
export function checkRepoNoOrganizingFolder(facts: RepoContextFacts): CheckResult {
  const segments = segmentsOf(facts.review.repoPath);
  return verdict(segments.length >= 3, [`Organizing folder: ${segments.slice(0, -1).join("/")}`], {
    code: "KM_LINT_REPO_NO_ORGANIZING_FOLDER", file: facts.review.repoPath,
    message: `The keyboard folder "${facts.review.repoPath}" is not under an organizing subfolder.`,
    hint: "Place the keyboard under release/<org>/<id> (or experimental/<org>/<id>).",
  });
}

/** 1.4b — source files are placed at the repository root. For published */
export function checkRepoRootSource(facts: RepoContextFacts): CheckResult {
  const code = "KM_LINT_REPO_ROOT_SOURCE";
  const tree = facts.review.treePaths ?? [];
  if (tree.length === 0)
    return pass(code, ["No files in the tree to check."]);
  const hit = tree.find((p) => {
    const lower = p.toLowerCase();
    return !lower.includes("/") && SOURCE_EXTS.some((e) => lower.endsWith(e));
  });
  if (hit === undefined)
    return pass(code, ["No source files at the repository root."]);
  return fail({
    code: "KM_LINT_REPO_ROOT_SOURCE", file: hit,
    message: `A source file is placed at the repository root (${hit}).`,
    hint: "Move the source file under the keyboard's folder — the repo root holds no sources.",
  });
}

/** Group C (criterion 1.1) — files that belong to this keyboard but live */
export function checkFilesOutsideFolder(facts: RepoContextFacts): CheckResult {
  const code = "KM_LINT_FILES_OUTSIDE_FOLDER";
  const tree = facts.review.treePaths ?? [];
  if (tree.length === 0)
    return pass(code, ["No files in the tree to check."]);
  const folder = facts.review.repoPath.toLowerCase();
  const id = facts.keyboardId.toLowerCase();
  const hits = tree.filter((p) => {
    const lower = p.toLowerCase();
    if (lower === folder || lower.startsWith(folder + "/")) return false;
    const base = lower.split("/").pop() ?? "";
    return base.startsWith(id);
  });
  if (hits.length === 0)
    return pass(code, [`Checked ${tree.length} file(s): all under ${facts.review.repoPath}/.`]);
  return fail({
    code: "KM_LINT_FILES_OUTSIDE_FOLDER", file: hits[0]!,
    message: `Extraneous file(s) outside the keyboard folder: ${hits.slice(0, 3).join(", ")}${hits.length > 3 ? ` (+${hits.length - 3} more)` : ""}.`,
    hint: `Move these files under ${facts.review.repoPath}/ or remove them — a keyboard's files live in its folder.`,
  });
}

/** 1.5 — the keyboard ID (folder name) is not already used in */
export function checkKeyboardIdConflict(facts: RepoContextFacts): CheckResult {
  const code = "KM_LINT_DUPLICATE_KEYBOARD_ID";
  const { review, keyboardId } = facts;
  if (!review.isPr) {
    return pass(code, ["Already published in the repo; ID uniqueness was established at submission."]);
  }
  const conflict = review.idConflictAtBase;
  if (conflict === undefined) {
    return pass(code, []); // unreachable: assembly names missing lookup
  }
  const sha7 = conflict.baseSha.slice(0, 7);
  const segments = segmentsOf(review.repoPath);
  const newTier = segments[0] ?? "";
  const org = segments[1] ?? "";
  const idLower = keyboardId.toLowerCase();
  const changed = (review.treePaths ?? []).map((p) => p.toLowerCase());
  const deprecatInBody =
    review.prBody !== undefined && /deprecat/i.test(review.prBody);
  const upgrades: string[] = [];
  const moves: string[] = [];
  const conflicts: string[] = [];
  for (const tier of conflict.existingTiers) {
    const folder = `${tier}/${org}/${idLower}/`.toLowerCase();
    const touched = changed.some((p) => p.startsWith(folder));
    if (tier.toLowerCase() === newTier.toLowerCase()) {
      upgrades.push(`${tier}/${org}/${keyboardId}`); // own tier at base: upgrade
    } else if (touched || deprecatInBody) {
      const kind = newTier.toLowerCase() === "legacy" || deprecatInBody ? "Deprecation" : "Move";
      moves.push( `${kind}: ${keyboardId} moving from ${tier}/ to ${newTier}/ (base commit ${sha7}).`);
    } else {
      conflicts.push(tier);
    }
  }
  if (conflicts.length > 0) {
    return fail({
    code: "KM_LINT_DUPLICATE_KEYBOARD_ID", file: review.repoPath,
        message: `The keyboard ID "${keyboardId}" is already used by a different keyboard ` +
          `in ${conflicts.join(", ")} (at the PR's base commit).` +
          (moves.length > 0 ? ` Also: ${moves.join(" ")}` : "") + (upgrades.length > 0
            ? ` Also an upgrade to ${upgrades.join(", ")}.`
            : ""),
        hint: "Choose a different keyboard ID, or update the existing keyboard instead of adding a new one with the same ID.",
  });
  }
  const verified = [...upgrades.map((u) => `Upgrade to existing ${u} (base commit ${sha7}).` +
    (deprecatInBody ? " PR body mentions deprecation." : "")), ...moves];
  if (verified.length === 0) {
    verified.push( `ID "${keyboardId}" not found in experimental/, legacy/, or release/ at base commit ${sha7}.`);
  }
  return pass(code, verified);
}

const ADAPTED_FROM = /adapted\s+from/i;
const SHA40 = /\b[0-9a-f]{40}\b/i;

/** 19.1b — the PR's attribution block is incomplete. Only runs for PR */
export function checkPrAttributionBad(facts: RepoContextFacts): CheckResult {
  const code = "KM_LINT_PR_ATTRIBUTION_BAD";
  const body = facts.review.prBody;
  if (body === undefined)
    return pass(code, ["No PR body to check."]);
  if (!ADAPTED_FROM.test(body))
    return pass(code, ["No adaptation signal in the PR body."]);
  const missing = ([[/adapted\s+from\s+\S+/i, "adapted-from path"], [SHA40, "commit SHA"],
    [/round-trip/i, "round-trip status"]] as const).filter(([re]) => !re.test(body)).map(([, n]) => n);
  const adaptedLine = adaptedLineOf(body);
  if (missing.length === 0)
    return pass(code, adaptedLine ? [`Attribution block present: "${adaptedLine}"`] : []);
  return fail({
    code: "KM_LINT_PR_ATTRIBUTION_BAD", file: "PR body",
    message: `The PR attribution block is incomplete — missing: ${missing.join(", ")}.` +
        (adaptedLine ? ` Found: "${adaptedLine}"` : ""),
    hint: "Complete the attribution block: adapted-from path, commit SHA, round-trip status, and the opaque feature inventory.",
  });
}

/** 19.2b — HISTORY.md lacks a well-formed 'Adapted from <sourcePath>' */
export function checkHistoryAttributionBad(facts: RepoContextFacts): CheckResult {
  const code = "KM_LINT_HISTORY_ATTRIBUTION_BAD";
  const history = facts.review.historyMd;
  if (history === undefined)
    return pass(code, ["No HISTORY.md to check (absence is 3.1b's check)."]);
  const bullet = history.split("\n").find((l) => /adapted\s+from\s+\S+/i.test(l))?.trim();
  if (bullet !== undefined) return pass(code, [`Found: "${bullet}"`]);
  return fail({
    code: "KM_LINT_HISTORY_ATTRIBUTION_BAD", file: "HISTORY.md", message: ADAPTED_FROM.test(history)
        ? "The HISTORY.md 'Adapted from' bullet names no source path."
        : "HISTORY.md has no 'Adapted from <sourcePath>' bullet.",
    hint: "Add an 'Adapted from <sourcePath>' bullet under the 1.0 HISTORY.md entry.",
  });
}

/** Run the repo-context checks (1.2b/1.3b/1.4b/1.5 + Group C). */
export function checkRepoContext(facts: RepoContextFacts): ReturnType<typeof merge> {
  return merge(checkRepoPlacementBad(facts), checkRepoNoOrganizingFolder(facts), checkRepoRootSource(facts),
    checkFilesOutsideFolder(facts), checkKeyboardIdConflict(facts));
}

/** Run the PR/history attribution checks (19.1b/19.2b). */
export function checkAttribution(facts: RepoContextFacts): ReturnType<typeof merge> {
  return merge(checkPrAttributionBad(facts), checkHistoryAttributionBad(facts));
}

/** The Batch 5 + Group C codes, for the assembly's contextMissing when */
export const REPO_CONTEXT_CODES = ["KM_LINT_REPO_PLACEMENT_BAD",
  "KM_LINT_REPO_NO_ORGANIZING_FOLDER", "KM_LINT_REPO_ROOT_SOURCE",
  "KM_LINT_FILES_OUTSIDE_FOLDER", "KM_LINT_DUPLICATE_KEYBOARD_ID"] as const;
