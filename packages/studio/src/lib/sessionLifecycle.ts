// sessionLifecycle — the ONE place the SPA decides when the live autosave is
// installed, promoted, torn down and re-armed, and which project it files under.
//
// What it owns (StudioShell's SurveyView used to keep each of these inline):
//
//   - restoreActiveDraftAtBoot: main.tsx's pre-mount load of the active project
//   - the single live autosave subscription (`install` is the only call to
//     installDraftAutosave in the product) and its teardown
//   - boot restore:      a mount that finds a working copy already restored
//                        installs under that project's key, otherwise under the
//                        pending slot, so pre-commit progress is persisted too
//   - promotion:         pending slot -> the real project key once a base is
//                        committed or a draft is adopted
//   - start over:        teardown, resetSession, re-arm the pending slot
//   - adopting a remote draft (the cloud-restore banner)
//   - the committed-base guard (`claimInstantiation`), so a restore or a repeat
//     compile settle never re-runs a commit over a restored copy
//
// What it does not own: which stores exist (projectStores.ts), what a save
// writes (draftPersistence.ts), the in-place switch from outside the survey
// (switchActiveProject.ts, which remounts the host and so builds a fresh
// lifecycle) or the host's UI refs. The host passes `onStartOver` for the
// component-local state a start over must also drop.
//
// One lifecycle per host mount. The autosave deliberately lives only as long as
// the host: the persistence timer is the one draftPersistence already owns
// (AUTOSAVE_DEBOUNCE_MS); this module adds none, and no validation (D3).

import {
  applyRemoteDraft,
  clearDraft,
  deriveProjectKeyFromWorkingCopy,
  installDraftAutosave,
  loadDraft,
  PENDING_PROJECT_KEY,
  resolveActiveProjectKey,
  setActiveProjectKey,
  type DurableDraft,
} from "./draftPersistence.ts";
import { resetSession } from "./freshSession.ts";
import { useWorkingCopyStore } from "../stores/workingCopyStore.ts";

export interface SessionLifecycleOptions {
  /** Component-local state a start over must also drop (run after the stores reset, before re-arming). */
  readonly onStartOver?: () => void;
}

export interface SessionLifecycle {
  /** Mount: install the autosave under the restored project's key, or the pending slot. Idempotent while installed. */
  bootRestore(): void;
  /** A real project key is now derivable: move the autosave off the pending slot onto it. No-op until then. */
  promote(): void;
  /** Abandon the project: drop its draft and stores, then re-arm the pending slot for the next attempt. */
  startOver(opts: { accessToken: string | null }): void;
  /**
   * Adopt a draft fetched from the server under `draftId`. Returns false (and
   * changes nothing) when the envelope does not apply.
   */
  adoptRemoteDraft(draftId: string, envelope: DurableDraft | null): boolean;
  /** True the first time a commit for `baseId` is claimed; false for a repeat settle of the same base. */
  claimInstantiation(baseId: string): boolean;
  /** Unmount: tear the autosave down. A real remount builds a new lifecycle; only StrictMode re-runs one, so the committed-base guard survives. */
  dispose(): void;
}

/**
 * Boot (main.tsx, before React mounts): load the draft the active-project
 * pointer names into the stores. Returns whether one was applied.
 */
export function restoreActiveDraftAtBoot(): boolean {
  const activeProjectKey = resolveActiveProjectKey();
  return activeProjectKey !== null && loadDraft(activeProjectKey);
}

export function createSessionLifecycle(options: SessionLifecycleOptions = {}): SessionLifecycle {
  let teardown: (() => void) | null = null;
  let instantiatedForStartId: string | null = null;

  const release = (): void => {
    teardown?.();
    teardown = null;
  };

  // The only installer: tears the previous subscription down first, so there is
  // never more than one live.
  const install = (projectKey: string): void => {
    release();
    teardown = installDraftAutosave(projectKey);
  };

  const currentKey = (): string | null =>
    deriveProjectKeyFromWorkingCopy(useWorkingCopyStore.getState());

  const adoptedBaseId = (): string | null => useWorkingCopyStore.getState().startKeyboard?.id ?? null;

  const promote = (): void => {
    const projectKey = currentKey();
    if (projectKey === null) return;
    install(projectKey);
    // Redundant with (but kept alongside) installDraftAutosave's own key-change
    // migration, which already removes the record the active pointer named (the
    // pending slot, here): it makes "pending is promoted, not orphaned" legible
    // without tracing into draftPersistence.
    if (projectKey !== PENDING_PROJECT_KEY) clearDraft(PENDING_PROJECT_KEY);
  };

  return {
    bootRestore() {
      if (teardown !== null) return;
      const restored = currentKey();
      if (restored !== null) {
        // The copy was instantiated before this host rendered: mark its base
        // committed so a re-settle does not re-run the commit over it.
        instantiatedForStartId = adoptedBaseId();
        install(restored);
        return;
      }
      install(PENDING_PROJECT_KEY);
    },

    promote,

    startOver({ accessToken }) {
      // Teardown first: the autosave only unsubscribes, so it cannot rewrite the draft being dropped.
      release();
      resetSession({ accessToken });
      instantiatedForStartId = null;
      options.onStartOver?.();
      // Installed against the freshly reset stores, so its synchronous initial
      // save is a no-op (no meaningful progress yet).
      install(PENDING_PROJECT_KEY);
    },

    adoptRemoteDraft(draftId, envelope) {
      if (envelope === null || !applyRemoteDraft(envelope)) return false;
      instantiatedForStartId = adoptedBaseId();
      setActiveProjectKey(draftId);
      promote();
      return true;
    },

    claimInstantiation(baseId) {
      if (instantiatedForStartId === baseId) return false;
      instantiatedForStartId = baseId;
      return true;
    },

    dispose: release,
  };
}
