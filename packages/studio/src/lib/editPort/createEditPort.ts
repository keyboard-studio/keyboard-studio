// editPort/createEditPort -- the port a component or store holds: it asks
// `isUpdate` at call time and delegates to the update or the copy adapter.

import { isLiveOpen } from "../openMode.ts";
import { useWorkingCopyStore } from "../../stores/workingCopyStore.ts";
import type { ApplyOnOpenFn, EditPort } from "./editPort.ts";
import { createCopyAdapter } from "./copyAdapter.ts";
import { createUpdateAdapter } from "./updateAdapter.ts";

/** The studio's one "is this a keyboard open for update" read, at call time. */
export function isUpdateNow(): boolean {
  return isLiveOpen(useWorkingCopyStore.getState());
}

export interface EditPortOptions {
  applyOnOpen: ApplyOnOpenFn;
  /** Which adapter runs; read at call time. Defaults to {@link isUpdateNow}. */
  isUpdate?: () => boolean;
}

export function createEditPort(opts: EditPortOptions): EditPort {
  const update = createUpdateAdapter(opts.applyOnOpen);
  const copy = createCopyAdapter();
  const isUpdate = opts.isUpdate ?? isUpdateNow;
  return {
    apply: (edit) => (isUpdate() ? update : copy).apply(edit),
    applyNow: (edit, onHeld) => (isUpdate() ? update : copy).applyNow(edit, onHeld),
  };
}
