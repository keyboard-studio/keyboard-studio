// The one session reset: keyboard A's per-project state (test builds, criteria
// attestations, decision trail, server draft) must not survive into keyboard B.

import { beforeEach, describe, expect, it, vi } from "vitest";

const clearServerDraft = vi.fn(async (..._a: unknown[]) => true);
vi.mock("./serverDraftStore.ts", () => ({
  clearServerDraft: (...a: unknown[]) => clearServerDraft(...a),
}));

import { resetSession } from "./freshSession.ts";
import { setActiveProjectKey, resolveActiveProjectKey } from "./draftPersistence.ts";
import { useTestingStore } from "../stores/testingStore.ts";
import { useCriteriaRecordStore } from "../stores/criteriaRecordStore.ts";
import { useDecisionLogStore } from "../decisions/decisionLogStore.ts";
import { useGuardIntentStore } from "../stores/guardIntentStore.ts";

function seedKeyboardA(): void {
  setActiveProjectKey("kb_a");
  useTestingStore.getState().recordBuild({
    version: "1.0",
    fingerprint: "fp",
    decisionCursor: 0,
    changedSections: [],
  });
  useCriteriaRecordStore.getState().attest("some-criterion", "yes");
  useDecisionLogStore.getState().append({
    stepId: "identity",
    payload: { kind: "survey-answer", questionId: "q_name", answerType: "text", value: "A" },
    provenance: { agency: "hand-set" },
  });
  useGuardIntentStore.getState().keepOverBroadGuard("guard_a");
  useGuardIntentStore.getState().noteGuardNarrowed("q_a", "rule_a");
}

beforeEach(() => {
  clearServerDraft.mockClear();
  localStorage.clear();
  resetSession();
  clearServerDraft.mockClear();
});

describe("resetSession", () => {
  it("empties the testing, criteria-record, decision-log and guard-intent stores", () => {
    seedKeyboardA();
    expect(useTestingStore.getState().snapshot()).toBeDefined();
    expect(useDecisionLogStore.getState().record.entries).toHaveLength(1);

    resetSession();

    expect(useTestingStore.getState().snapshot()).toBeUndefined();
    expect(useCriteriaRecordStore.getState().attestations).toEqual({});
    expect(useDecisionLogStore.getState().record.entries).toHaveLength(0);
    expect(useGuardIntentStore.getState().keptGuardRuleIds.size).toBe(0);
    expect(useGuardIntentStore.getState().narrowUndoStack).toHaveLength(0);
    expect(resolveActiveProjectKey()).toBeNull();
  });

  it("clears the signed-in author's server draft for the abandoned project", () => {
    seedKeyboardA();
    resetSession({ accessToken: "tok" });
    expect(clearServerDraft).toHaveBeenCalledWith("tok", "kb_a");
  });

  it("does not touch the server when signed out or when no project was active", () => {
    seedKeyboardA();
    resetSession();
    resetSession({ accessToken: "tok" });
    expect(clearServerDraft).not.toHaveBeenCalled();
  });
});
