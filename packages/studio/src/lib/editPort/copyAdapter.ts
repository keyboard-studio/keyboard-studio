// editPort/copyAdapter -- the copy side of the write port: the edit is recorded
// in the working copy (or the draft held for it) and serialized at output. It
// reaches no file and no apply host. It answers synchronously, so a caller's
// follow-up runs in the same tick as the copy write.

import { devLog } from "@keyboard-studio/contracts/dev-log";
import type { Edit, EditPort } from "./editPort.ts";
import { isHeld, type EditOutcome } from "./outcome.ts";

/** Run the copy realization; a throw is "failed" (logged), never an exception. */
function realize(edit: Edit): EditOutcome {
  try {
    return edit.copy();
  } catch (err) {
    devLog.error("[edit-port] the copy realization threw:", err);
    return "failed";
  }
}

export function createCopyAdapter(): EditPort {
  return {
    apply: realize,
    applyNow(edit: Edit, onHeld?: () => void): EditOutcome {
      const outcome = realize(edit);
      if (isHeld(outcome)) onHeld?.();
      return outcome;
    },
  };
}
