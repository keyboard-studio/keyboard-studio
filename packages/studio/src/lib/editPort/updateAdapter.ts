// editPort/updateAdapter -- the update side of the write port: the edit is
// written into the files through the apply host, with undo (spec 111 FR-041).

import { devLog } from "@keyboard-studio/contracts/dev-log";
import { applyThroughOpenSeam, handOverToOpenApplyHost } from "../openApplyNotifier.ts";
import type { ApplyOnOpenFn, Edit, EditPort } from "./editPort.ts";
import { outcomeOfApply, type EditOutcome } from "./outcome.ts";

/**
 * The synchronous transport on its own (seam, then hand-over to the host when the
 * change needs the author). For a caller outside a component that has no apply
 * host function to give the adapter; everything else goes through the port.
 */
export function applyEditNow(edit: Edit, onHeld?: () => void): EditOutcome {
  return syncTransport(edit, onHeld);
}

export function createUpdateAdapter(applyOnOpen: ApplyOnOpenFn): EditPort {
  return {
    async apply(edit: Edit): Promise<EditOutcome> {
      const change = edit.update();
      if (change === null) return "failed";
      if (change === "unchanged") {
        edit.onUpdateHeld?.();
        return "unchanged";
      }
      const result = await applyOnOpen(change);
      const outcome = outcomeOfApply(result);
      if (outcome === "applied") edit.afterWrite?.();
      if (outcome === "applied" || outcome === "unchanged") edit.onUpdateHeld?.();
      else if (result.status === "failed") edit.onFailed?.(result.reason);
      return outcome;
    },

    applyNow: syncTransport,
  };
}

function syncTransport(edit: Edit, onHeld?: () => void): EditOutcome {
  const change = edit.update();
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
  if (result.status === "applied" || result.status === "unchanged") {
    held();
    return result.status;
  }
  const handed = handOverToOpenApplyHost({ build: () => change, onNotApplied: () => {}, onApplied: held });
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
