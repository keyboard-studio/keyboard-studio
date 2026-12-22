// recordMigration — pure read-time normalization of a decision record
// written by an older build (specs/055-legible-decision-trail research D-01,
// contract §5, SC-011; the v2 -> v3 stage is spec 090 US5, D-090-48).
// Normalization is staged by the record's own version — see
// `normalizeDecisionRecord` for the stage table.
//
// FR-005 makes absence mean "not measured". A record written by the shipped
// v1 build stores a PRESENT `0` (or any other number) for editor-action
// counts that were never actually measured, and absence cannot disambiguate
// that retroactively — the whole reason `DECISION_RECORD_VERSION` was bumped
// to 2. The record's own `version` field is already contracted as "a reader
// reads what it can" (decisionRecord.ts), so the version bump is the
// mechanism the format already has for exactly this: a record whose
// `version < 2` has its editor-action counts read as absent regardless of
// what is stored, and a captured impact's pre-widening flat
// `path`/`hunks`/`magnitude` lifted into the v2 one-element `files` array.
//
// THIS IS NOT RETROACTIVE ENRICHMENT (out of scope). Nothing is written back
// to storage, nothing is rewritten, and no activity is claimed that the v1
// build did not measure — the opposite: activity is UN-claimed. Every
// function here is pure: no I/O, no mutation of its input, a new value out.
//
// Lives beside `record.ts` because the seam that needs it is
// `parseDecisionRecord` itself (specs/055 T008): the strict v2
// `DecisionEntrySchema` rejects a v1 captured impact's flat shape outright
// (no `files` array), so a v1 entry must be normalized BEFORE schema
// validation or it is dropped before this module ever sees it. The engine
// cannot depend on the studio (`engine-not-to-studio`,
// .dependency-cruiser.cjs), which is the other reason this lives here:
// `decisionLogStore.ts`'s `hydrate` also calls it, defensively — a no-op for
// every record this build itself produces.

import {
  DECISION_RECORD_VERSION,
  type DecisionEntry,
  type DecisionImpact,
  type DecisionRecord,
  type DiffHunk,
} from "@keyboard-studio/contracts";

/**
 * A captured impact exactly as the shipped v1 build wrote it: one file's
 * worth of change flattened onto the impact itself (contract §3 migration
 * note), rather than the v2 `files` array. Never appears on a `version >= 2`
 * record.
 */
interface LegacyCapturedImpact {
  state: "captured";
  path: string;
  hunks: readonly DiffHunk[];
  magnitude: { added: number; removed: number };
  sharedWith?: readonly string[];
}

/** An impact as it may be found on any record this module accepts. */
type PreMigrationImpact = DecisionImpact | LegacyCapturedImpact;

/** An entry as it may be found on any record this module accepts. */
export interface PreMigrationEntry extends Omit<DecisionEntry, "impact"> {
  impact?: PreMigrationImpact | null;
}

/**
 * A record as it may be found on disk or in a restored draft: a
 * current-version record is exactly {@link DecisionRecord}; a `version === 2`
 * record's entries are too (the v3 delta is additive — see
 * {@link normalizeDecisionRecord}); a `version < 2` record may still carry
 * the pre-055 flat impact shape this module lifts on read.
 */
export interface PreMigrationDecisionRecord extends Omit<DecisionRecord, "entries"> {
  entries: readonly PreMigrationEntry[];
}

/**
 * The #1810 identifier rename stage (unstaged by record version — it applies
 * to ANY record written before the rename, including a current-version one):
 * a `base-contribution` payload's starting-keyboard id was stored as
 * `baseId`; it is now `startId`. The payload's `kind` discriminant
 * (`"base-contribution"`) and its `baseDisplayName` field are wire names
 * and deliberately do NOT change. A payload already carrying `startId`
 * passes through untouched, as does every other payload.
 */
function renameContributionId(entry: PreMigrationEntry): PreMigrationEntry {
  if (entry.payload.kind !== "base-contribution") return entry;
  const { baseId, ...payload } = entry.payload as unknown as Record<string, unknown>;
  if (typeof payload.startId === "string" || typeof baseId !== "string") return entry;
  return { ...entry, payload: { ...payload, startId: baseId } as unknown as DecisionEntry["payload"] };
}

/**
 * The v1 -> v2 transforms for one entry. Every editor-action summary count
 * reads as absent regardless of what is stored — a stored `0` is exactly the
 * ambiguous case this normalizer exists to resolve (research D-01; FR-005:
 * absent means "not measured"), so all four counts are OMITTED, even as `0`.
 * A v1 captured impact's flat `path`/`hunks`/`magnitude` is lifted into the
 * one-element `files` array, the aggregate `magnitude` preserved unchanged
 * (contract §3). `"none"`, `"unavailable"`, `null`, and an already-v2-shaped
 * capture pass through untouched.
 */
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
 * Normalize a record on read, STAGED by the record's own version; the #1810
 * rename runs at every version because pre-rename records exist at the
 * current version too.
 *
 *   - `version < 2` (a record with no version counts as v1, which a pre-055
 *     build may not have written): the v1 -> v2 transforms per entry.
 *   - `version === 2` needs NO entry transform: the v3 delta (spec 090 US5)
 *     is a purely additive payload kind a v2 record cannot contain, so its
 *     entries are already current-shaped. Running the v1 transforms over them
 *     would strip editor-action counts v2 genuinely measured — the FR-005 /
 *     FR-005a failure one stage up.
 *   - `version >= DECISION_RECORD_VERSION` comes back as the same reference
 *     when there is nothing to rename.
 *
 * Never mutates `record` and never writes anything back.
 *
 * THE RETURNED RECORD IS TAGGED `version: DECISION_RECORD_VERSION`, because it
 * is a current-shaped record. Carrying the stale tag forward would be a
 * load-bearing lie: a caller that stores it (decisionLogStore's `hydrate`,
 * snapshotted by `draftPersistence`) would keep the v1 tag, so the NEXT read
 * would re-run this migration over entries appended in between and strip the
 * counts they genuinely measured — FR-005a's "absence must never be
 * fabricated" failure, relocated to the version boundary.
 */
export function normalizeDecisionRecord(record: PreMigrationDecisionRecord): DecisionRecord {
  const version = typeof record.version === "number" ? record.version : 1;
  // The #1810 rename stage runs at every version, ahead of the staged
  // transforms (and ahead of schema validation in parseDecisionRecord, which
  // would otherwise drop a pre-rename contribution entry outright).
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
