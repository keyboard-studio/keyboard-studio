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
//               awaits the consent dialog and shows the notices.
//   `applyNow`  the synchronous seam plus hand-over: the caller learns at once
//               whether it was written, and a change that needs consent is handed
//               to the host (`pending`) and its `onHeld` runs after the agreement.
//
// The port never writes a file itself: the update adapter's only writers are the
// apply seam and the apply host, and the copy adapter's only writer is the
// caller's own `copy` realization.

import type { OpenApplyResult, OpenChange } from "../openApply/types.ts";
import type { EditOutcome } from "./outcome.ts";

export interface Edit {
  /**
   * Update realization: the change to write, built when the port runs it. Null
   * means the edit cannot be written (the outcome is "failed"; the caller, which
   * built the null, says why). `"unchanged"` means there is nothing to write
   * because the files already hold the edit: the outcome is "unchanged", and the
   * edit counts as held.
   */
  update: () => OpenChange | null | "unchanged";
  /** Copy realization: record the edit in the working copy (or the draft held for it). */
  copy: () => EditOutcome;
  /**
   * Update only: runs when the async transport WROTE the files (outcome "applied",
   * not "unchanged"), so the editor can follow what the file now holds. The copy
   * adapter never calls it: its caller did that work in `copy`.
   */
  afterWrite?: () => void;
  /**
   * Update only: runs when the files hold the edit, written or already there
   * (and, for a change handed to the host, after the author agreed), before the
   * caller's `onHeld`. The copy adapter never calls it.
   */
  onUpdateHeld?: () => void;
  /** Update only: the host's failure reason when the write failed (English, for the editor's own error line). */
  onFailed?: (reason: string) => void;
}

export type ApplyOnOpenFn = (change: OpenChange) => Promise<OpenApplyResult>;

export interface EditPort {
  /** The async transport (apply host: busy guard, consent dialog, notices). */
  apply(edit: Edit): Promise<EditOutcome>;
  /**
   * The synchronous transport. `onHeld` runs once the edit holds: at once, or
   * after the author agreed when the outcome is "pending". It never runs for
   * "failed".
   */
  applyNow(edit: Edit, onHeld?: () => void): EditOutcome;
}
