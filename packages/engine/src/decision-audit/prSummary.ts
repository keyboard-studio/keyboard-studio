// Markdown decision block for the pull-request body (specs/053-decision-audit FR-018, FR-022;
// contract §6). English on purpose: the reader is a reviewer on github.com (SC-004); the
// author-facing rendering is the studio's (FR-016).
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

export const PR_SUMMARY_MAX_ENTRIES = 25 as const;

export interface DecisionSummaryOptions {
  /** Rows to render before pointing at the packaged record. Default 25. */
  maxEntries?: number;
}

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

// One wording per reason: `no-working-copy-yet` is not a missing write path (spec 059).
const UNAVAILABLE_EFFECT: Record<ImpactUnavailableReason, string> = {
  "lock-gate-dependency": "not tracked separately (part of a combined change confirmed together)",
  "no-rederivable-write-path": "not tracked separately (no way to isolate its exact change)",
  "no-working-copy-yet": "not tracked separately (recorded before a keyboard existed to change)",
};

/**
 * FR-005a: with no non-zero count, "all measured as zero" and "some count not measured" read
 * differently. Lumping them together is what FR-005a forbids, and letting `undefined` fall to falsy
 * alongside `0` is exactly that mistake, so both are checked explicitly.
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
      // specs/055-legible-decision-trail D-11.
      // Written by recordStartContribution.ts (specs/055-legible-decision-trail).
      return `Started from base \`${payload.startId}\` ("${payload.baseDisplayName}")`;
    case "decision":
      // spec 090 US5 (D-090-48): the recorded summary is the clause.
      return payload.summary;
  }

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

/** Every state is a positive statement, never a blank cell (FR-011). */
function effectClause(impact: DecisionImpact | null | undefined): string {
  if (impact === undefined) return "not captured";
  if (impact === null) return "omitted to keep the record within size limits";

  switch (impact.state) {
    case "captured": {
      // Every changed file is named (FR-017, specs/055 T027); a change shared by several decisions says so (FR-019).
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

export function buildDecisionSummaryBlock(
  record: DecisionRecord,
  opts: DecisionSummaryOptions = {},
): string {
  // `effectiveEntries` is also what the trail reads through, so the two agree (SC-007).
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

  // Contract §6: every bound that bites says so.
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
