// Seed every project-scoped store with state that differs from its default.
//
// Used by the project-store round-trip test: a slice that failed to save or
// load would compare default-to-default and pass, unless the seed is visibly
// non-default. Seeds through each store's own public actions, the way the
// product does.

import { createVirtualFS } from "@keyboard-studio/contracts";
import type { StartKeyboard } from "@keyboard-studio/contracts";
import { useWorkingCopyStore } from "../stores/workingCopyStore.ts";
import { useSurveySessionStore } from "../stores/surveySessionStore.ts";
import { useDecisionStore } from "../stores/decisionStore.ts";
import { useSurveyAnswerStore } from "../stores/surveyAnswerStore.ts";
import { useDecisionLogStore } from "../decisions/decisionLogStore.ts";
import { useTestingStore } from "../stores/testingStore.ts";
import { useCriteriaRecordStore } from "../stores/criteriaRecordStore.ts";
import { useGuardIntentStore } from "../stores/guardIntentStore.ts";
import { useViewStateStore } from "../stores/viewStateStore.ts";
import { useStepWalkStore } from "../stores/stepWalkStore.ts";
import { useOpenUndoStore } from "../stores/openUndoStore.ts";
import { makeScaffoldedIR } from "./irFixtures.ts";

export const SEED_PROJECT_KEY = "seed_kb";

export function seedProject(): void {
  const start = {
    id: SEED_PROJECT_KEY,
    displayName: "Seed Keyboard",
    languages: [],
  } as unknown as StartKeyboard;
  useWorkingCopyStore.getState().instantiateFromStart(start, {
    vfs: createVirtualFS([]),
    ir: makeScaffoldedIR({ header: { keyboardId: SEED_PROJECT_KEY, name: "Seed" } }),
  });

  useSurveySessionStore.getState().advance("choose_base");
  useDecisionStore.getState().record({ id: "language-name", value: "Hausa", provenance: "asked" });
  useSurveyAnswerStore.getState().setPosition("identity", "q2");
  useDecisionLogStore.getState().append({
    stepId: "identity",
    payload: { kind: "survey-answer", questionId: "q_name", answerType: "text", value: "Seed" },
    provenance: { agency: "hand-set" },
  });
  useTestingStore.getState().recordBuild({
    version: "1.0",
    fingerprint: "fp",
    decisionCursor: 0,
    changedSections: [],
  });
  useCriteriaRecordStore.getState().attest("criterion-a", "yes");

  // Guard intent: three durable dispositions plus the transient state around them.
  const guard = useGuardIntentStore.getState();
  guard.keepOverBroadGuard("guard_a");
  guard.dismissMissingGroup("store::fam");
  guard.noteQuestionNarrowed("q_a");
  guard.noteGuardNarrowed("q_b", "rule_b");
  guard.noteFamilyCardOpened("fam_open");
  guard.noteBlockBundleInstalled();

  // Transient state: never saved, never restored.
  useViewStateStore.getState().setScrollTop("pane", 42);
  useStepWalkStore.getState().publishStepWalk("identity", [{ id: "q1", label: "Q1", done: true }]);
  useOpenUndoStore.getState().push({
    id: "u1",
    keyboardId: SEED_PROJECT_KEY,
    label: "seed change",
    files: {},
    view: { kind: "marks" },
  });
}
