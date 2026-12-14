// editPort/updateAdapter -- the update side of the write port: the edit is
// written into the files through the apply host, with undo (spec 111 FR-041).

import { devLog } from "@keyboard-studio/contracts/dev-log";
import type { OpenChange } from "../openApply/types.ts";
import { applyThroughOpenSeam, handOverToOpenApplyHost } from "../openApplyNotifier.ts";
import type { ApplyOnOpenFn, Edit, EditPort, UpdateEdit } from "./editPort.ts";
import { outcomeOfApply, type EditOutcome } from "./outcome.ts";

/** Build the change; a throw is "failed" (logged), never an exception. */
function buildChange(edit: UpdateEdit): OpenChange | null | "unchanged" {
  try {
    return edit.update();
  } catch (err) {
    devLog.error("[edit-port] the update realization threw:", err);
    return null;
  }
}

/**
 * The synchronous transport (seam, then hand-over to the host when the change needs
 * the author) for an edit that has only an update realization. It is the update
 * adapter's `applyNow`; `updateOnlyNow` below is its typed entry for callers whose
 * edit has no copy realization.
 */
function syncTransport(edit: UpdateEdit, onHeld?: () => void): EditOutcome {
  const change = buildChange(edit);
  if (change === null) return "failed";
  const held = (): void => {
    edit.onUpdateHeld?.();
    onHeld?.();
  };
  if (change === "unchanged") {
    held();
    return "unchanged";
  }
  const result = applyThroughOpenSeam(change);
  if (result.status === "unchanged" && edit.skipFollowUpWhenUnchanged === true) {
    devLog.warn("[touch-open] a touch edit left the file as it is (already there, or no key to place it on)");
    return "unchanged";
  }
  if (result.status === "applied" || result.status === "unchanged") {
    held();
    return result.status;
  }
  const handed = handOverToOpenApplyHost({
    build: edit.rebuild ?? (() => change),
    onNotApplied: () => {},
    onApplied: held,
  });
  // With a host mounted its notice tells the author (a refused restore included: it
  // applies the change again and shows the refusal). With none, say so in the log.
  if (!handed) {
    devLog.warn(
      `[touch-open] a change was not written (no host to ask the author): ${
        result.status === "failed" ? result.reason : "it needs the author's agreement"
      }`,
    );
  }
  return handed && result.status === "needs-consent" ? "pending" : "failed";
}

/**
 * Write an update-only edit (a rules-only repair, a key-grid op) through the
 * update adapter's sync transport. These edits exist only on a keyboard open for
 * update, and the caller has already established that.
 */
export function updateOnlyNow(edit: UpdateEdit, onHeld?: () => void): EditOutcome {
  return syncTransport(edit, onHeld);
}

export function createUpdateAdapter(applyOnOpen: ApplyOnOpenFn): EditPort {
  return {
    async apply(edit: Edit): Promise<EditOutcome> {
      const change = buildChange(edit);
      if (change === null) return "failed";
      if (change === "unchanged") {
        edit.onUpdateHeld?.();
        return "unchanged";
      }
      let result;
      try {
        result = await applyOnOpen(change);
      } catch (err) {
        devLog.error("[edit-port] the apply host threw:", err);
        return "failed";
      }
      const outcome = outcomeOfApply(result);
      if (outcome === "applied") edit.afterWrite?.();
      if (outcome === "applied" || outcome === "unchanged") edit.onUpdateHeld?.();
      else if (result.status === "failed") edit.onFailed?.(result.reason);
      return outcome;
    },
    applyNow: syncTransport,
  };
}
