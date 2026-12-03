// resetSession — throw away the current project's per-project state.
//
// The ONE list of what "abandon this keyboard" resets: the durable draft and its
// active-project pointer, every per-project store, and (for a signed-in author)
// the server-side draft. Callers: the start screen's "Create a new keyboard",
// the welcome screen's "Continue as guest", StudioShell's Start over, and the
// headless author's per-case reset. A store added to the product belongs here
// and nowhere else, or the abandoned keyboard's state bleeds into the next one.
//
// Component-local state (autosave subscription, the snapshotter, refs) is not
// a store and stays with the component that owns it (StudioShell's
// handleStartOver); the start and welcome screens run with the survey unmounted.

import { discardActiveDraft, resolveActiveProjectKey } from "./draftPersistence.ts";
import { clearServerDraft } from "./serverDraftStore.ts";
import { useSurveySessionStore } from "../stores/surveySessionStore.ts";
import { useWorkingCopyStore } from "../stores/workingCopyStore.ts";
import { useViewStateStore } from "../stores/viewStateStore.ts";
import { useStepWalkStore } from "../stores/stepWalkStore.ts";
import { useStepNavStore } from "../stores/stepNavStore.ts";
import { useSurveyAnswerStore } from "../stores/surveyAnswerStore.ts";
import { useDecisionStore } from "../stores/decisionStore.ts";
import { useTestingStore } from "../stores/testingStore.ts";
import { useCriteriaRecordStore } from "../stores/criteriaRecordStore.ts";
import { useGuardIntentStore } from "../stores/guardIntentStore.ts";
import { useDecisionLogStore } from "../decisions/decisionLogStore.ts";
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
  useSurveySessionStore.getState().reset();
  useWorkingCopyStore.getState().reset();
  // Spec 057 FR-052: view state clears with the session it belongs to.
  useViewStateStore.getState().reset();
  // Within-step positions belong to the abandoned walk (stores/stepWalkStore.ts).
  useStepWalkStore.getState().reset();
  // Footer nav buttons belong to the abandoned project's steps (spec 081).
  useStepNavStore.getState().reset();
  // Spec 080 FR-033: saved answers belong to the abandoned project.
  useSurveyAnswerStore.getState().reset();
  // Spec 088 FR-007: decision records reset with the answers.
  useDecisionStore.getState().reset();
  // Spec 053: the decision trail and its source baseline go too, so the next
  // keyboard's first boundary establishes a fresh baseline.
  useDecisionLogStore.getState().reset();
  // Spec 094 FR-015: the draft's test builds and reports.
  useTestingStore.getState().reset();
  // Spec 084 D5: criteria attestations and confirmations.
  useCriteriaRecordStore.getState().reset();
  // Spec 082 FR-020: guard dispositions name the abandoned keyboard's rules.
  useGuardIntentStore.getState().reset();
  resetRebuildTrail();
  const accessToken = opts.accessToken ?? null;
  if (abandonedProjectKey !== null && accessToken !== null)
    void clearServerDraft(accessToken, abandonedProjectKey);
}
