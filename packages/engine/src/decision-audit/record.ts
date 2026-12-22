// record — serialize and (tolerantly) parse a decision record.
//
// Two asymmetric jobs:
//
//   serializeDecisionRecord is STRICT and byte-stable. Keys are written in a
//   fixed order rather than whatever order the in-memory object happens to
//   carry, so equal records serialize to equal bytes. The shed pass measures
//   against this output and the sidecar ships it, so "stable" here is what makes
//   both of those comparable at all.
//
//   parseDecisionRecord is TOLERANT and never throws. It is reading a draft
//   written by an older build, or a `.studio/decision-record.json` out of a
//   downloaded package, and the required outcome is always "show what is
//   readable and say what was not" — never "refuse the keyboard". Every row of
//   the contract's version-tolerance table is implemented below and named in a
//   comment where it happens.
//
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

/** Outcome of a tolerant read. */
export interface ParseDecisionRecordResult {
  record: DecisionRecord;
  /** Entries dropped because they failed validation or repeated an `entryId`. Non-zero means a partial read. */
  droppedCount: number;
  /** True when the input was absent, empty, unparseable or not one of ours — `record` is then empty. */
  unreadable: boolean;
}

// These builders fix the key order so that equal records serialize to equal bytes. `JSON.stringify`
// preserves the insertion order of string keys, so building each object with its fields assigned
// in a fixed order IS the stable-key-order mechanism. A sort-based canonicaliser would also be
// stable but would order the sidecar's fields alphabetically, which reads far worse for the human
// who opens it — and this file is read by reviewers, not only by machines.
// JSON.stringify drops an `undefined` member, so an absent optional field is not written
// (specs/055 FR-005a): an unmeasured count is absent, never a written `0`.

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
        // Absent and "solely responsible" are the same fact, so an undefined `sharedWith` is not written.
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
      // spec 090 US5 (D-090-48): the value is JSON by contract, so it is written as-is — key order
      // inside it is the producer's, and byte-stability is claimed for the record's own fields, not
      // for the inside of a module's value.
      return {
        kind: payload.kind,
        decisionId: payload.decisionId,
        value: payload.value,
        summary: payload.summary,
      };
    default:
      // base-contribution (specs/055-legible-decision-trail D-11), written by the studio's
      // recordStartContribution.ts at `choose_base` completion. `startingKeyCount` is optional and
      // absent rather than a written `0` when unmeasured (FR-005a).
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
    // `source` is written only when present: absent and "no proposal source" are the same fact, and
    // emitting `null` would make them look different on the way back.
    provenance: { agency: entry.provenance.agency, source: entry.provenance.source },
    recordedAt: entry.recordedAt,
    supersedes: entry.supersedes,
    // `impact` distinguishes three states and all three must survive a round-trip: absent (never
    // captured), null (captured then shed), and a value.
    impact: entry.impact == null ? entry.impact : impactJson(entry.impact),
  };
}

/**
 * Serialize for the package sidecar and for size measurement.
 *
 * Byte-identical for equal input. Indented for the reviewer who opens the file; the indentation is
 * part of the stable output, so the shed pass measures the bytes that actually ship.
 */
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

/** Byte length of the serialized record, for the shed budget. */
export function serializedRecordBytes(record: DecisionRecord): number {
  return new TextEncoder().encode(serializeDecisionRecord(record)).length;
}

/**
 * Migrate one raw candidate entry to the current shape BEFORE schema validation, for a record whose
 * declared `version` is older than {@link DECISION_RECORD_VERSION}.
 *
 * This has to happen ahead of `DecisionEntrySchema.safeParse`, not after: the schema's
 * `DecisionImpactSchema` requires a non-empty `files` array, so a v1 entry's flat
 * `path`/`hunks`/`magnitude` capture fails validation outright and would otherwise be dropped and
 * counted in `droppedCount` before `normalizeDecisionRecord` ever saw it (specs/055 T008 blocking
 * finding). A v2 candidate passes through unchanged — the v2 -> v3 stage transforms nothing.
 *
 * Wrapped in a singleton record and a try/catch so one malformed candidate cannot poison a
 * sibling's migration or break the "never throws" contract: a candidate too malformed to normalize
 * is handed to the schema UNCHANGED, where it fails validation and is dropped as it would have been.
 */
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
 * Read a decision record, salvaging whatever validates.
 *
 * Never throws (contract §5). Never rejects a record for having an unfamiliar `version`: a future
 * build's record is read entry by entry, and entries that do not validate against THIS build's
 * schema are counted in `droppedCount` so the trail can say the read was partial. The first entry
 * with a given `entryId` wins (a later-appended duplicate cannot displace the entry others already
 * reference), and a `supersedes` naming a missing entry becomes null while its entry is KEPT —
 * dropping it would lose a real decision because a different entry failed to validate.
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
  // Absent / empty / not JSON / not an object / foreign `format` (contract §5 rows 1-2): nothing here
  // to salvage, and guessing would invent entries.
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
      // Migrated entries are current-shaped, so the record IS a current-version record and must say
      // so: the stale tag would re-fire the migration on the next read, over entries appended in
      // between whose counts were genuinely measured, and strip them (FR-005a). An unrecognised
      // FUTURE version is passed through untouched (contract §5 row 3).
      version: Math.max(version, DECISION_RECORD_VERSION),
      keyboardId: typeof keyboardId === "string" ? keyboardId : null,
      entries,
      truncated: typeof shedCount === "number" ? { shedCount } : null,
    },
    droppedCount,
    unreadable: false,
  };
}
