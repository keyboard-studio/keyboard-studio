// editPort -- one write port for the copy-vs-update fork.
//
// An editor or store says "apply this edit" and hands over BOTH realizations of
// it. The port picks one: the copy adapter records the edit in the working copy
// (`edit.copy`), the update adapter writes it into the files through the apply
// host, with undo (`edit.update`). Callers no longer ask `isLiveOpen` /
// `openTouch` themselves; the one predicate lives in `createEditPort`'s
// `isUpdate`, read at call time.
//
// Two transports, one vocabulary (see outcome.ts). They differ in how consent is
// reached, and that is why both stay inside the update adapter:
//   `apply`     the editors' async host (`useApplyOnOpen`): it owns the busy guard,
//               awaits the consent dialog and shows the notices. Update answers with
//               a promise. Copy answers at once (synchronously), so a caller's
//               follow-up runs in the same tick as the copy write; use
//               `afterOutcome` to follow either answer.
//   `applyNow`  the synchronous seam plus hand-over: the caller learns at once
//               whether it was written, and a change that needs consent is handed
//               to the host (`pending`) and its `onHeld` runs after the agreement.
//
// A realization that throws is an outcome, not an exception: both adapters, on
// both transports, log it and answer "failed".
//
// The port never writes a file itself: the update adapter's only writers are the
// apply seam and the apply host, and the copy adapter's only writer is the
// caller's own `copy` realization.

import type { OpenApplyResult, OpenChange } from "../openApply/types.ts";
import type { EditOutcome } from "./outcome.ts";

/** An edit that exists only on update (a rules-only repair, a key-grid op): no copy realization. */
export interface UpdateEdit {
  /**
   * Update realization: the change to write, built when the port runs it. Null
   * means the edit cannot be written (the outcome is "failed"; the caller, which
   * built the null, says why). `"unchanged"` means there is nothing to write
   * because the files already hold the edit: the outcome is "unchanged", and the
   * edit counts as held.
   */
  update: () => OpenChange | null | "unchanged";
  /**
   * Update only: runs when the files hold the edit, written or already there
   * (and, for a change handed to the host, after the author agreed), before the
   * caller's `onHeld`. The copy adapter never calls it.
   */
  onUpdateHeld?: () => void;
  /**
   * Sync transport only: the change is built again from the working copy as it
   * stands when the host's turn comes (a change queued behind another must not
   * diff against an older IR). Defaults to the change `update` built.
   */
  rebuild?: () => OpenChange | null;
  /**
   * Sync transport only: when the files already hold the change, log it and run
   * nothing (no `onUpdateHeld`, no `onHeld`), answering "unchanged". For an op
   * whose follow-up is a record that must not be made for a change that wrote
   * nothing (a key-grid op).
   */
  skipFollowUpWhenUnchanged?: true;
}

/**
 * Both realizations of one edit.
 *
 * `afterWrite` and `onUpdateHeld` differ only on "unchanged": `afterWrite` is for work
 * that follows a real write (the .kvks editor snapping its draft to the text it just
 * wrote), `onUpdateHeld` is for work that follows the files holding the edit however
 * they came to (the image-width answer, recorded once kb.css has the rule):
 *
 *   port.apply({
 *     update: () => buildChange(),
 *     afterWrite: () => snapDraftToFile(),   // not run when the file already held it
 *     onUpdateHeld: () => recordAnswer(),    // run either way
 *     copy: () => { recordAnswer(); return "applied"; },
 *   });
 */
export interface Edit extends UpdateEdit {
  /** Copy realization: record the edit in the working copy (or the draft held for it). */
  copy: () => EditOutcome;
  /**
   * Update only, async transport: runs when the host WROTE the files (outcome
   * "applied", not "unchanged"), so the editor can follow what the file now holds.
   * The copy adapter never calls it: its caller did that work in `copy`.
   */
  afterWrite?: () => void;
  /** Update only: the host's failure reason when the write failed (English, for the editor's own error line). */
  onFailed?: (reason: string) => void;
}

export type ApplyOnOpenFn = (change: OpenChange) => Promise<OpenApplyResult>;

export interface EditPort {
  /** The async transport (apply host: busy guard, consent dialog, notices). Copy answers synchronously. */
  apply(edit: Edit): EditOutcome | Promise<EditOutcome>;
  /**
   * The synchronous transport. `onHeld` runs once the edit holds: at once, or
   * after the author agreed when the outcome is "pending". It never runs for
   * "failed".
   */
  applyNow(edit: Edit, onHeld?: () => void): EditOutcome;
}

/** Follow an `apply` answer without delaying a synchronous one by a tick. */
export function afterOutcome<T>(answer: EditOutcome | Promise<EditOutcome>, follow: (outcome: EditOutcome) => T): T | Promise<T> {
  return answer instanceof Promise ? answer.then(follow) : follow(answer);
}
