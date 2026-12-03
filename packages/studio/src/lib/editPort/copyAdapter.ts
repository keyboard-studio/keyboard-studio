// editPort/copyAdapter -- the copy side of the write port: the edit is recorded
// in the working copy (or the draft held for it) and serialized at output. It
// reaches no file and no apply host.

import type { Edit, EditPort } from "./editPort.ts";
import { isHeld, type EditOutcome } from "./outcome.ts";

export function createCopyAdapter(): EditPort {
  return {
    apply(edit: Edit): Promise<EditOutcome> {
      return Promise.resolve(edit.copy());
    },
    applyNow(edit: Edit, onHeld?: () => void): EditOutcome {
      const outcome = edit.copy();
      if (isHeld(outcome)) onHeld?.();
      return outcome;
    },
  };
}
