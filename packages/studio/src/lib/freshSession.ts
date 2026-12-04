// resetSession — throw away the current project's per-project state.
//
// What "abandon this keyboard" resets: the durable draft and its active-project
// pointer, every per-project store (the registry in projectStores.ts is the one
// list of them), and (for a signed-in author) the server-side draft. Callers: the start
// screen's "Create a new keyboard", the welcome screen's "Continue as guest", StudioShell's Start over, and the
// headless author's per-case reset. A store added to the product is registered
// in projectStores.ts, or the abandoned keyboard's state bleeds into the next one.
//
// Component-local state (autosave subscription, the snapshotter, refs) is not
// a store and stays with the component that owns it (StudioShell's
// handleStartOver); the start and welcome screens run with the survey unmounted.

import { discardActiveDraft, resolveActiveProjectKey } from "./draftPersistence.ts";
import { clearServerDraft } from "./serverDraftStore.ts";
import { resetProjectStores } from "./projectStores.ts";
import { resetRebuildTrail } from "../decisions/rebuildWorkingCopy.ts";

export interface ResetSessionOptions {
  /** A signed-in author's access token: their server-side draft is cleared too. */
  accessToken?: string | null;
}

export function resetSession(opts: ResetSessionOptions = {}): void {
  // Captured BEFORE discardActiveDraft() clears the pointer: the server-side
  // clear needs the abandoned project's key once its local record is gone.
  const abandonedProjectKey = resolveActiveProjectKey();
  // Clear the durable draft first so the NEXT boot does not re-surface the
  // abandoned session.
  discardActiveDraft();
  // Every per-project store, from the registry (projectStores.ts): a store added to
  // the product is registered there and nowhere else.
  resetProjectStores();
  resetRebuildTrail();
  const accessToken = opts.accessToken ?? null;
  if (abandonedProjectKey !== null && accessToken !== null)
    void clearServerDraft(accessToken, abandonedProjectKey);
}
