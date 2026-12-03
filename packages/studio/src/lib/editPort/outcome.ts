// editPort/outcome -- the one result vocabulary for "apply this edit".
//
// Copy (Track 1, a new keyboard) records an edit in the working copy; update
// (Track 2, a new version) writes it into the files when it is applied
// (constitution Article III; spec 111 FR-041..FR-050). Both answer in these
// four words, so a caller never maps a transport's own statuses itself.
//
//   "applied"    The edit holds: copy recorded it, update wrote it (and the
//                undo store has an entry).
//   "unchanged"  Nothing needed doing: the files (update) or the draft (copy)
//                already held the edit. It is a SUCCESS, but not "applied":
//                no write happened and there is no undo entry. A caller that
//                wants to complete a step treats both as held (`isHeld`); a
//                caller that must know whether a write happened (the image-width
//                fix, the .kvks canonical-text refresh) tells them apart.
//   "pending"    Update only: the author is being asked first and the edit
//                follows an agreement. Nothing holds yet.
//   "failed"     Not applied: failed, declined, busy, or nothing to write. The
//                apply host has already shown its notice when one is mounted.

import type { OpenApplyResult } from "../openApply/types.ts";

export type EditOutcome = "applied" | "unchanged" | "pending" | "failed";

/** The edit holds (written or already there): the caller may complete its step. */
export function isHeld(outcome: EditOutcome): boolean {
  return outcome === "applied" || outcome === "unchanged";
}

/**
 * An apply host's final answer as an outcome. The host settles consent itself
 * (it asks, then applies again), so a `needs-consent` that still comes back means
 * nothing was written and nobody was asked: "failed", never "pending". `pending`
 * is only ever produced by the synchronous transport, when it hands the change
 * to the host.
 */
export function outcomeOfApply(result: OpenApplyResult): EditOutcome {
  if (result.status === "applied") return "applied";
  if (result.status === "unchanged") return "unchanged";
  return "failed";
}
