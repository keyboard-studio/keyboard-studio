// shed — fit a decision record into a byte budget by dropping diff detail.
//
// The failure mode this exists to prevent: a long session's diff payloads push a
// draft past the cloud-sync ceiling, and the whole draft silently stops syncing.
// An oversized draft syncs with less diff detail instead of not at all
// (specs/053-decision-audit research D-09).
//
// What it will and will not give up is not negotiable:
//   - it drops `impact` payloads, largest first, ties broken by oldest;
//   - it NEVER drops an entry, and never touches `entryId`, `payload`,
//     `provenance`, or `supersedes`. Those are the decisions themselves. Losing
//     one would make the trail lie about what the author did; losing a diff only
//     makes it say less about what that did to the source.
//   - it records `truncated: { shedCount }`, so the trail states the loss rather
//     than presenting a thinned record as complete.
//
// specs/055-legible-decision-trail widened a captured impact from one file's
// diff to a `files[]` set (FR-016) — the per-entry payload this sheds got bigger,
// but the unit it sheds did not change, by design (055 spec.md FR-016 resolution:
// "stored size stays bounded by 053's existing truncation rule"). A captured
// impact is shed whole, never trimmed to fewer `files`. Two reasons, both from
// record-shape.contract.md §6:
//   - `files` is non-empty by schema (`.min(1)`); "shed all the files" cannot be
//     represented by emptying the array. `impact: null` is the only legal
//     representation, the same sentinel 053 already defined.
//   - even a *partial* `files` list would be indistinguishable from a fully
//     measured one, and `magnitude` is the aggregate over `files` (§3) — a
//     trimmed list with the original aggregate would be a shed payload
//     masquerading as a measurement. Shedding stays legible by choosing only
//     between "the full capture" and `null`.
//
// @see specs/053-decision-audit/contracts/decision-record.contract.md §2, §6
// @see specs/055-legible-decision-trail/contracts/record-shape.contract.md §3, §6

import type { DecisionEntry, DecisionRecord } from "@keyboard-studio/contracts";
import { serializeDecisionRecord, serializedRecordBytes } from "./record.js";

/**
 * Nulls captured impacts, largest first and oldest on ties, until the record fits or none is left.
 *
 * Returns the record unchanged when it already fits (including its existing
 * `truncated`, which an earlier shed may have set — that history is not reset).
 * A record with no impact left to give is returned at its floor size rather than
 * mangled; the persistence layer's size check judges it, not this function.
 */
export function shedDecisionDetail(record: DecisionRecord, maxBytes: number): DecisionRecord {
  if (serializedRecordBytes(record) <= maxBytes) return record;

  const entries: DecisionEntry[] = [...record.entries];
  // Only a "captured" impact carries diff detail worth shedding. "none" and
  // "unavailable" already say everything in a few bytes; nulling them would
  // relabel "nothing to shed" as "detail was dropped", which DecisionEntryRow and
  // prSummary read as a lossy save when nothing was lost.
  const candidates = entries.flatMap((entry, index) =>
    entry.impact?.state === "captured"
      ? [{ index, recordedAt: entry.recordedAt, cost: new TextEncoder().encode(JSON.stringify(entry.impact)).length }]
      : [],
  );
  // Largest first, ties by oldest `recordedAt`: largest-first makes the shed
  // terminate quickly, the oldest tie-break makes it DETERMINISTIC — equal-sized
  // impacts must always shed in the same order or one session could yield two records.
  candidates.sort((a, b) => b.cost - a.cost || a.recordedAt - b.recordedAt || a.index - b.index);

  let shedCount = 0;
  for (const { index } of candidates) {
    // null, not absent: "captured then shed" differs from "never captured", and
    // the trail renders a shed notice for it (FR-011 spirit — never a misleading
    // empty change).
    entries[index] = { ...entries[index]!, impact: null };
    shedCount++;
    if (serializedRecordBytes({ ...record, entries }) <= maxBytes) break;
  }
  if (shedCount === 0) return record;

  // Accumulated across saves: entries shed earlier already carry `impact: null`
  // and are not re-counted above, so adding to the prior count keeps the total honest.
  return { ...record, entries, truncated: { shedCount: (record.truncated?.shedCount ?? 0) + shedCount } };
}

/** Serialized size of a record, exposed so callers can check a budget without shedding. */
export { serializeDecisionRecord, serializedRecordBytes };
