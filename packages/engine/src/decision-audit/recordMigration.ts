// Read-time normalization of a decision record written by an older build
// (specs/055-legible-decision-trail research D-01, contract §5, SC-011; v2 -> v3 is spec 090 US5, D-090-48).
// parseDecisionRecord runs it ahead of schema validation (specs/055 T008).

import {
  DECISION_RECORD_VERSION,
  type DecisionEntry,
  type DecisionImpact,
  type DecisionRecord,
  type DiffHunk,
} from "@keyboard-studio/contracts";

/** A v1 captured impact: one file's change flat on the impact instead of in `files` (contract §3). */
interface LegacyCapturedImpact {
  state: "captured";
  path: string;
  hunks: readonly DiffHunk[];
  magnitude: { added: number; removed: number };
  sharedWith?: readonly string[];
}

type PreMigrationImpact = DecisionImpact | LegacyCapturedImpact;

export interface PreMigrationEntry extends Omit<DecisionEntry, "impact"> {
  impact?: PreMigrationImpact | null;
}

export interface PreMigrationDecisionRecord extends Omit<DecisionRecord, "entries"> {
  entries: readonly PreMigrationEntry[];
}

/** #1810: a base-contribution payload's `baseId` became `startId`; `kind` and `baseDisplayName` are wire names and stay. */
function renameContributionId(entry: PreMigrationEntry): PreMigrationEntry {
  if (entry.payload.kind !== "base-contribution") return entry;
  const { baseId, ...payload } = entry.payload as unknown as Record<string, unknown>;
  if (typeof payload.startId === "string" || typeof baseId !== "string") return entry;
  return { ...entry, payload: { ...payload, startId: baseId } as unknown as DecisionEntry["payload"] };
}

/** v1 stored editor-action counts it never measured, so all four are omitted (research D-01; FR-005: absent means "not measured"). */
function fromV1(entry: PreMigrationEntry): DecisionEntry {
  const { payload, impact } = entry;
  const next = { ...entry } as DecisionEntry;
  if (payload.kind === "editor-action") {
    next.payload = {
      kind: payload.kind,
      actionType: payload.actionType,
      summary: { sample: payload.summary.sample, sampleTruncated: payload.summary.sampleTruncated },
    };
  }
  if (impact === undefined) {
    delete next.impact;
  } else if (impact !== null && impact.state === "captured" && "path" in impact) {
    next.impact = {
      state: "captured",
      files: [{ path: impact.path, hunks: impact.hunks, magnitude: impact.magnitude }],
      magnitude: impact.magnitude,
      ...(impact.sharedWith !== undefined ? { sharedWith: impact.sharedWith } : {}),
    };
  }
  return next;
}

/**
 * A record without a version counts as v1. v2 entries are already current-shaped (v3 only adds a
 * payload kind, spec 090 US5, which a v2 record cannot contain); the v1 transforms would strip
 * counts v2 measured, the FR-005 / FR-005a failure one stage up. An older record
 * comes back tagged DECISION_RECORD_VERSION, a current one with nothing to rename as itself.
 */
export function normalizeDecisionRecord(record: PreMigrationDecisionRecord): DecisionRecord {
  const version = typeof record.version === "number" ? record.version : 1;
  const renamed = record.entries.map(renameContributionId) as DecisionEntry[];
  if (version >= DECISION_RECORD_VERSION) {
    return renamed.some((entry, i) => entry !== record.entries[i])
      ? { ...record, entries: renamed }
      : (record as DecisionRecord);
  }
  return {
    format: record.format,
    version: DECISION_RECORD_VERSION,
    keyboardId: record.keyboardId,
    entries: version < 2 ? renamed.map(fromV1) : renamed,
    truncated: record.truncated,
  };
}
