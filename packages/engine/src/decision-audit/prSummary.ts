// prSummary — the bounded markdown decision block for the pull-request body
// (specs/053-decision-audit FR-018, FR-022; contract §6).
//
// Mirrors buildImportAttributionBlock in ../output/import-attribution.ts: a pure
// function returning markdown, English and unlocalized. That is deliberate and
// is the established precedent for engine-built PR blocks — the audience is a
// reviewer reading a pull request on github.com (SC-004), not the author in their
// own locale. The author-facing rendering of the same record is composed in the
// studio from message catalogues (FR-016); this is the other half of that split,
// not a duplicate of it.
//
// Two editorial choices are load-bearing for SC-004 ("a reviewer with no access
// to the studio can identify which decisions produced a given characteristic"):
//
//   1. Every row pairs a decision with its CONSEQUENCE. A list of decisions with
//      no effects column would be a transcript, not evidence, and a reviewer
//      could not work backwards from a characteristic of the keyboard.
//
//   2. Superseded decisions are summarised as a count, not listed. A decision
//      that was later revised did not produce anything in the keyboard being
//      reviewed, so listing it competes for the entry budget with decisions that
//      did. The complete history stays in the packaged record, and the block
//      says so rather than letting the omission be silent.
//
// @see specs/053-decision-audit/contracts/decision-record.contract.md §2, §6

import {
  effectiveEntries,
  type DecisionEntry,
  type DecisionImpact,
  type DecisionRecord,
  type EditorActionSummary,
  type EditorActionType,
  type ImpactUnavailableReason,
} from "@keyboard-studio/contracts";
import { DECISION_RECORD_VFS_PATH } from "./sidecar.js";

/** Contract §6: the description stays readable, so the block is bounded. */
export const PR_SUMMARY_MAX_ENTRIES = 25 as const;

export interface DecisionSummaryOptions {
  /** Rows to render before pointing at the packaged record. Default 25. */
  maxEntries?: number;
}

/**
 * Makes a value safe for a markdown table cell. A recorded answer is author-supplied
 * and can contain a `|` (silently splitting the row into extra columns) or a newline
 * (ending the row). Escaping here rather than per call site means a new column
 * cannot reintroduce the hole.
 */
const cell = (text: string): string => text.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");

const counted = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`;

const EDITOR_LABEL: Record<EditorActionType, string> = {
  gallery_edit: "Edited the character gallery",
  mechanism_edit: "Assigned key mechanisms",
  touch_edit: "Edited the touch layout",
};

const EDITOR_COUNTS = [
  ["keysRemoved", "key removed", "keys removed"],
  ["keysAdded", "key added", "keys added"],
  ["mechanismsAssigned", "mechanism assigned", "mechanisms assigned"],
  ["touchKeysAffected", "touch key affected", "touch keys affected"],
] as const;

// One explicit wording per reason, never a trailing else. `no-working-copy-yet`
// absorbed into the "no way to isolate" wording would state something false: the
// write path exists (spec 059 gave the identity answers one into the package
// descriptor); the effect is only unresolved because the summary was cut before a
// base was chosen.
const UNAVAILABLE_EFFECT: Record<ImpactUnavailableReason, string> = {
  "lock-gate-dependency": "not tracked separately (part of a combined change confirmed together)",
  "no-rederivable-write-path": "not tracked separately (no way to isolate its exact change)",
  "no-working-copy-yet": "not tracked separately (recorded before a keyboard existed to change)",
};

/**
 * Describe an editor step by its non-zero, measured counts.
 *
 * Counts only — a step that removed three hundred keys says so in one clause
 * rather than listing them (contract §6). Zero-valued categories are dropped so
 * a gallery edit does not report "0 touch keys affected" as though touch had
 * been considered and left alone.
 *
 * `count === undefined` (not measured) and `count === 0` (measured, unchanged)
 * both produce no clause, but neither is coerced into the other: `undefined > 0`
 * is `false` in JS and would silently treat "not measured" as "measured zero",
 * the lumping-together FR-005a forbids, so both are checked explicitly.
 *
 * When no category contributes a clause, the sentence still must not lump two
 * different findings together (FR-005a): "no net change" means every category
 * was measured and came back zero, which is itself evidence the step ran and
 * genuinely changed nothing; "not measured" means at least one category has no
 * count, so there is nothing to report either way. This mirrors, without
 * importing, the trail's own three-way split into `editorStep` /
 * `editorStepNoChange` / `editorStepUnmeasured` (headline-spec.contract.md §3, §5).
 */
function editorSummaryClause(summary: EditorActionSummary): string {
  const clauses = EDITOR_COUNTS.flatMap(([field, one, many]) => {
    const count = summary[field];
    return count === undefined || count === 0 ? [] : [counted(count, one, many)];
  });
  if (clauses.length > 0) return clauses.join(", ");
  return EDITOR_COUNTS.every(([field]) => summary[field] !== undefined) ? "no net change" : "not measured";
}

function answerText(value: string | readonly string[] | boolean): string {
  if (typeof value === "boolean") return value ? "yes" : "no";
  if (typeof value === "string") return value === "" ? "(blank)" : value;
  return value.length === 0 ? "(none)" : value.join(" ");
}

function decisionClause({ payload, provenance }: DecisionEntry): string {
  switch (payload.kind) {
    case "editor-action":
      return `${EDITOR_LABEL[payload.actionType]} (${editorSummaryClause(payload.summary)})`;
    case "base-contribution":
      // Written by recordStartContribution.ts (specs/055-legible-decision-trail
      // D-11) at `choose_base` completion. The clause names the base and nothing
      // else on purpose: the counts this payload also carries (starting keys,
      // derived axes, inherited metadata) are the DENOMINATOR the later rows'
      // own counts are read against, and restating them here would read as a
      // change this row caused.
      return `Started from base \`${payload.startId}\` ("${payload.baseDisplayName}")`;
    case "decision":
      // spec 090 US5 (D-090-48): the recorded summary IS the clause — the
      // recording host composed it from the decision's own label and value, and
      // this surface has no per-module knowledge to compose a better one.
      // Restating the decision id would put an internal identifier in front of
      // the reviewer for no gain.
      return payload.summary;
  }

  // A proposal always has a source in practice; the type allows it to be absent,
  // and the sentence must still be true if it is.
  const answer = `"${answerText(payload.value)}" for \`${payload.questionId}\``;
  switch (provenance.agency) {
    case "tool-proposed":
      return `Accepted suggested ${answer}${provenance.source === undefined ? "" : ` (from ${provenance.source})`}`;
    case "base-derived":
      return `Kept ${answer} (from the base keyboard)`;
    case "hand-set":
      return `Chose ${answer}`;
    default:
      return `Set ${answer} (${String(provenance.agency satisfies never)})`;
  }
}

const lineDelta = (m: { added: number; removed: number }): string => `+${m.added} / -${m.removed}`;

/**
 * The consequence, as one English clause.
 *
 * Every state is a positive statement, never a blank cell (FR-011's reasoning,
 * carried into the reviewer-facing surface). "no source change" is a finding, not
 * an absence — a blank cell would read as a gap in the audit rather than as the
 * decision genuinely having changed nothing.
 */
function effectClause(impact: DecisionImpact | null | undefined): string {
  if (impact === undefined) return "not captured";
  if (impact === null) return "omitted to keep the record within size limits";

  switch (impact.state) {
    case "captured": {
      // `files` is non-empty (contract §3). Every changed file is named (FR-017) — a
      // decision widened to several files (specs/055-legible-decision-trail T027) no
      // longer collapses to one path, but the block stays one row per decision, so all
      // files live in this single effect cell. FR-019: a change one stage produced for
      // several decisions is claimed jointly, never as though this entry were solely
      // responsible; absent `sharedWith`, the entry claims the change outright.
      const { files, sharedWith = [] } = impact;
      const where =
        files.length === 1
          ? `in \`${files[0]!.path}\``
          : `across ${files.length} files: ${files
              .map((file) => `\`${file.path}\` (${lineDelta(file.magnitude)})`)
              .join(", ")}`;
      const shared =
        sharedWith.length === 0
          ? ""
          : ` (shared with ${counted(sharedWith.length, "decision", "decisions")}: ${sharedWith
              .map((entryId) => `\`${entryId}\``)
              .join(", ")})`;
      return `${lineDelta(impact.magnitude)} lines ${where}${shared}`;
    }
    case "none":
      return "no source change";
    case "unavailable":
      return UNAVAILABLE_EFFECT[impact.reason] ?? String(impact.reason);
    default:
      return String(impact satisfies never);
  }
}

/**
 * Assemble the markdown "Authoring decisions" block for the pull-request body.
 *
 * Generated from the record as it stands at submission time — not maintained
 * incrementally — so it cannot drift from what shipped. Pure: no I/O.
 */
export function buildDecisionSummaryBlock(
  record: DecisionRecord,
  opts: DecisionSummaryOptions = {},
): string {
  // An entry is superseded when a LATER entry names it — see `effectiveEntries` in
  // contracts, the one implementation the trail's stage roll-ups also read through,
  // so this block and that one cannot disagree about which decisions shaped the
  // keyboard (SC-007).
  const effective = effectiveEntries(record.entries);
  if (effective.length === 0) {
    return "## Authoring decisions\n\nNo decisions were recorded for this keyboard.";
  }

  const shown = effective.slice(0, Math.max(0, opts.maxEntries ?? PR_SUMMARY_MAX_ENTRIES));
  const lines = [
    "## Authoring decisions",
    "",
    `${counted(effective.length, "decision", "decisions")} shaped this keyboard, in the order they were made.`,
    "",
    "| # | Step | Decision | Effect on source |",
    "|---|---|---|---|",
    ...shown.map(
      (entry, index) =>
        `| ${index + 1} | \`${cell(entry.stepId)}\` | ${cell(decisionClause(entry))} | ${cell(effectClause(entry.impact))} |`,
    ),
  ];

  // Every bound states itself when it bites (contract §6) — an omission a reviewer
  // cannot see is the failure mode these three notes exist to prevent.
  const notes: string[] = [];
  if (effective.length > shown.length) {
    notes.push(
      `Showing the first ${shown.length} of ${effective.length} decisions. The author's package includes the complete detail in \`${DECISION_RECORD_VFS_PATH}\` and can supply it on request.`,
    );
  }
  const revisedCount = record.entries.length - effective.length;
  if (revisedCount > 0) {
    notes.push(
      `${counted(revisedCount, "earlier decision was", "earlier decisions were")} later revised; the full history is in the author's \`${DECISION_RECORD_VFS_PATH}\`.`,
    );
  }
  if (record.truncated !== null) {
    notes.push(
      `Change detail for ${counted(record.truncated.shedCount, "decision", "decisions")} was omitted to keep the author's record within size limits.`,
    );
  }
  if (notes.length > 0) lines.push("", ...notes);
  return lines.join("\n");
}
