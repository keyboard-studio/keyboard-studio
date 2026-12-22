// An oversized draft syncs with less diff detail instead of not at all (specs/053-decision-audit
// research D-09). A captured impact is shed whole, never trimmed to fewer `files`
// (specs/055-legible-decision-trail FR-016, record-shape contract §6).
// The unit shed did not change though the per-entry payload grew, by design (055 spec.md FR-016 resolution).
// @see specs/055-legible-decision-trail/contracts/record-shape.contract.md §3, §6

import type { DecisionEntry, DecisionRecord } from "@keyboard-studio/contracts";
import { serializeDecisionRecord, serializedRecordBytes } from "./record.js";

/** Nulls captured impacts, largest first and oldest on ties, until the record fits or none is left. */
export function shedDecisionDetail(record: DecisionRecord, maxBytes: number): DecisionRecord {
  if (serializedRecordBytes(record) <= maxBytes) return record;

  const entries: DecisionEntry[] = [...record.entries];
  const candidates = entries.flatMap((entry, index) =>
    entry.impact?.state === "captured"
      ? [{ index, recordedAt: entry.recordedAt, cost: new TextEncoder().encode(JSON.stringify(entry.impact)).length }]
      : [],
  );
  candidates.sort((a, b) => b.cost - a.cost || a.recordedAt - b.recordedAt || a.index - b.index);

  let shedCount = 0;
  for (const { index } of candidates) {
    // null rather than absent: "captured then shed" differs from "never captured" (FR-011).
    entries[index] = { ...entries[index]!, impact: null };
    shedCount++;
    if (serializedRecordBytes({ ...record, entries }) <= maxBytes) break;
  }
  if (shedCount === 0) return record;

  return { ...record, entries, truncated: { shedCount: (record.truncated?.shedCount ?? 0) + shedCount } };
}

export { serializeDecisionRecord, serializedRecordBytes };
