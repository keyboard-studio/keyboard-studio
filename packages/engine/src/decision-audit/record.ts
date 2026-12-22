// specs/053-decision-audit decision-record contract §2, §5; SC-009.
// @see specs/053-decision-audit/contracts/decision-record.contract.md §2, §5

import {
  DECISION_RECORD_FORMAT,
  DECISION_RECORD_VERSION,
  DecisionEntrySchema,
  makeEmptyDecisionRecord,
  type DecisionEntry,
  type DecisionImpact,
  type DecisionPayload,
  type DecisionRecord,
} from "@keyboard-studio/contracts";
import { normalizeDecisionRecord, type PreMigrationEntry } from "./recordMigration.js";

export interface ParseDecisionRecordResult {
  record: DecisionRecord;
  /** Entries dropped because they failed validation or repeated an `entryId`. */
  droppedCount: number;
  /** The input was absent, empty or not a decision record; `record` is then empty. */
  unreadable: boolean;
}

// These builders fix the key order so that equal records serialize to equal bytes. JSON.stringify
// drops an `undefined` member, so an absent optional field is not written (specs/055 FR-005a).

const magnitudeJson = (m: { added: number; removed: number }): unknown => ({ added: m.added, removed: m.removed });

function impactJson(impact: DecisionImpact): unknown {
  switch (impact.state) {
    case "captured":
      return {
        state: impact.state,
        files: impact.files.map((file) => ({
          path: file.path,
          hunks: file.hunks.map((hunk) => ({
            oldStart: hunk.oldStart,
            oldLines: hunk.oldLines,
            newStart: hunk.newStart,
            newLines: hunk.newLines,
            lines: hunk.lines,
          })),
          magnitude: magnitudeJson(file.magnitude),
        })),
        magnitude: magnitudeJson(impact.magnitude),
        sharedWith: impact.sharedWith,
      };
    case "none":
      return { state: impact.state };
    case "unavailable":
      return { state: impact.state, reason: impact.reason };
    default:
      return impact satisfies never;
  }
}

function payloadJson(payload: DecisionPayload): unknown {
  switch (payload.kind) {
    case "survey-answer":
      return {
        kind: payload.kind,
        questionId: payload.questionId,
        answerType: payload.answerType,
        value: payload.value,
      };
    case "editor-action": {
      const { summary } = payload;
      return {
        kind: payload.kind,
        actionType: payload.actionType,
        // Optional per specs/055 FR-005a: written only when the producer measured the count.
        summary: {
          keysRemoved: summary.keysRemoved,
          keysAdded: summary.keysAdded,
          mechanismsAssigned: summary.mechanismsAssigned,
          touchKeysAffected: summary.touchKeysAffected,
          sample: summary.sample,
          sampleTruncated: summary.sampleTruncated,
        },
      };
    }
    case "decision":
      // spec 090 US5 (D-090-48): the value is the producer's JSON, written as is.
      return {
        kind: payload.kind,
        decisionId: payload.decisionId,
        value: payload.value,
        summary: payload.summary,
      };
    default:
      // base-contribution (specs/055-legible-decision-trail D-11).
      return {
        kind: payload.kind,
        startId: payload.startId,
        baseDisplayName: payload.baseDisplayName,
        startingKeyCount: payload.startingKeyCount,
        derivedAxes: payload.derivedAxes,
        inheritedMetadata: payload.inheritedMetadata.map((m) => ({ field: m.field, value: m.value })),
        instantiationMode: payload.instantiationMode,
      };
  }
}

function entryJson(entry: DecisionEntry): unknown {
  return {
    entryId: entry.entryId,
    stepId: entry.stepId,
    payload: payloadJson(entry.payload),
    provenance: { agency: entry.provenance.agency, source: entry.provenance.source },
    recordedAt: entry.recordedAt,
    supersedes: entry.supersedes,
    // Absent (never captured) and null (captured, then shed) both round-trip.
    impact: entry.impact == null ? entry.impact : impactJson(entry.impact),
  };
}

export function serializeDecisionRecord(record: DecisionRecord): string {
  return JSON.stringify(
    {
      format: record.format,
      version: record.version,
      keyboardId: record.keyboardId,
      entries: record.entries.map(entryJson),
      truncated: record.truncated === null ? null : { shedCount: record.truncated.shedCount },
    },
    null,
    2,
  );
}

export function serializedRecordBytes(record: DecisionRecord): number {
  return new TextEncoder().encode(serializeDecisionRecord(record)).length;
}

/** Migrates ahead of schema validation, which would reject and so lose a v1 flat impact (specs/055 T008). */
function migrateRawEntry(candidate: unknown, version: number): unknown {
  if (version >= DECISION_RECORD_VERSION) return candidate;
  try {
    return normalizeDecisionRecord({
      format: DECISION_RECORD_FORMAT,
      version,
      keyboardId: null,
      entries: [candidate as PreMigrationEntry],
      truncated: null,
    }).entries[0];
  } catch {
    return candidate;
  }
}

/**
 * Never throws (contract §5). The first entry with a given `entryId` wins, and a `supersedes`
 * naming a missing entry becomes null while its entry is kept.
 */
export function parseDecisionRecord(text: string | null | undefined): ParseDecisionRecordResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text ?? "");
  } catch {
    raw = null;
  }
  const obj: Record<string, unknown> = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
  const { format, entries: rawEntries, version: rawVersion, keyboardId, truncated } = obj;
  if (format !== DECISION_RECORD_FORMAT || !Array.isArray(rawEntries)) {
    return { record: makeEmptyDecisionRecord(), droppedCount: 0, unreadable: true };
  }
  const version = typeof rawVersion === "number" ? rawVersion : DECISION_RECORD_VERSION;

  const byId = new Map<string, DecisionEntry>();
  let droppedCount = 0;
  for (const candidate of rawEntries) {
    const parsed = DecisionEntrySchema.safeParse(migrateRawEntry(candidate, version));
    if (parsed.success && !byId.has(parsed.data.entryId)) {
      byId.set(parsed.data.entryId, parsed.data as DecisionEntry);
    } else {
      droppedCount++;
    }
  }
  const entries = [...byId.values()].map((entry) =>
    entry.supersedes !== null && !byId.has(entry.supersedes) ? { ...entry, supersedes: null } : entry,
  );

  const shedCount = (truncated as { shedCount?: unknown } | null | undefined)?.shedCount;
  return {
    record: {
      format: DECISION_RECORD_FORMAT,
      // Migrated entries are current-shaped; the old tag would migrate them again on the next
      // read and strip measured counts (FR-005a).
      version: Math.max(version, DECISION_RECORD_VERSION),
      keyboardId: typeof keyboardId === "string" ? keyboardId : null,
      entries,
      truncated: typeof shedCount === "number" ? { shedCount } : null,
    },
    droppedCount,
    unreadable: false,
  };
}
