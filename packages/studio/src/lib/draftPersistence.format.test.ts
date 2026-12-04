// The saved draft's format is a contract with every author's browser and with
// the cloud sync (which hashes the envelope text, so key order is part of it).
// Captured from the build before the project-store registry existed and kept
// identical since: a change here is a format change, and needs a migration.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./serverDraftStore.ts", () => ({
  saveServerDraft: vi.fn(async () => true),
  saveServerDraftBeacon: vi.fn(),
  clearServerDraft: vi.fn(async () => true),
}));

import {
  DRAFT_INDEX_KEY,
  DRAFT_KEY_PREFIX,
  DRAFT_VERSION,
  draftKey,
  loadDraft,
  resolveActiveProjectKey,
  saveDraft,
} from "./draftPersistence.ts";
import { resetProjectStores } from "./projectStores.ts";
import { SEED_PROJECT_KEY, seedProject } from "../test/seedProject.ts";
import { useGuardIntentStore } from "../stores/guardIntentStore.ts";
import { useSurveySessionStore } from "../stores/surveySessionStore.ts";
import { useDecisionLogStore } from "../decisions/decisionLogStore.ts";
import { useCriteriaRecordStore } from "../stores/criteriaRecordStore.ts";
import { getDecisionSnapshot } from "../stores/decisionStore.ts";

const WORKING_COPY_KEYS = [
  "instantiationMode", "startKeyboard", "startVfsEntries", "startIr", "identity", "attribution",
  "licenseUnparseable", "startHolderOverride", "startLicenseText", "helpDocs", "startWelcomeHtmText",
  "startHelpPhpText", "baseHelpPhpTextForExtraction", "startReadmeMdText", "startHistoryMdText",
  "startDocCssTexts", "startPackageFonts", "startWelcomeConvention", "startWelcomeImagesDropped",
  "historyEntryState", "chartPreference", "ldmlProfile", "ldmlBaseLayout", "docFixProposals",
  "touchKeyIdentity", "startDocProfile", "baselineDocFindings", "startSource", "ir", "deletedNodeIds",
  "deletedItemIds", "deletedTouchKeyIds", "disabledFamilyIds", "keptGuardRuleIds", "dismissedMissingGroups",
  "narrowedGuardQuestions", "carveChars", "undoStack", "phaseResults", "irAxes", "desktopLocked",
  "sequenceFlaggedChars", "touchLayoutJson", "customCss", "iconIcoBase64", "authoredWelcomeHtm",
  "authoredReadmeHtm", "authoredReadmeMd", "authoredHelpPhp", "touchDraft", "galleryIntrosSeen", "staleSteps",
  "validatorFindings", "axisFills", "keyIdentityDecisions", "keyTransplants", "guardSpecification",
  "fallbackPolicy", "carveTouchKeepInert", "displacedDeclined", "carveSuggestion", "keyEditOverlay",
  "deadkeyOverlay", "touchEditorMode", "contextToleranceOverlay", "contextNormalizationStep",
];

const AT = "2026-01-01T00:00:00.000Z";

describe("the saved draft format", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(AT));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  function save(): Record<string, unknown> {
    resetProjectStores();
    seedProject();
    saveDraft(SEED_PROJECT_KEY);
    const raw = localStorage.getItem(draftKey(SEED_PROJECT_KEY));
    if (raw === null) throw new Error("not saved");
    return JSON.parse(raw) as Record<string, unknown>;
  }

  it("keeps the version and the localStorage key names", () => {
    expect(DRAFT_VERSION).toBe(2);
    expect(DRAFT_KEY_PREFIX).toBe("ks.draft.");
    expect(DRAFT_INDEX_KEY).toBe("ks.draftIndex.v1");
    expect(draftKey("p")).toBe("ks.draft.p.v2");
    save();
    expect(localStorage.getItem("ks.draft.active")).toBe(SEED_PROJECT_KEY);
    expect(localStorage.getItem(DRAFT_INDEX_KEY)).not.toBeNull();
  });

  it("writes the envelope's keys in this order (the cloud sync hashes the text)", () => {
    expect(Object.keys(save())).toEqual([
      "version", "savedAt", "projectKey", "displayName", "languageTag",
      "workingCopy", "traversal", "decisionRecord", "surveyAnswers", "decisions", "testing", "criteriaRecord",
    ]);
  });

  it("writes the working-copy slice with these fields, in this order", () => {
    expect(Object.keys(save().workingCopy as object)).toEqual(WORKING_COPY_KEYS);
  });

  it("writes every other slice in this shape", () => {
    const e = save();
    expect([e.version, e.savedAt, e.projectKey, e.displayName, e.languageTag]).toEqual([
      2, Date.parse(AT), SEED_PROJECT_KEY, "Seed Keyboard", null,
    ]);
    expect(e.traversal).toEqual({
      activeStepId: "choose_base", history: ["identity"], visited: ["identity", "choose_base"],
      lastNavigation: "advance", marksMigrationNeeded: false, marksGuardReevaluation: [], localStart: null,
      startConfirmed: false, charactersSubStage: "prefill", discoveryMethod: null,
      markedForLaterDesktop: [], markedForLaterTouch: [],
    });
    expect(e.decisionRecord).toEqual({
      format: "keyboard-studio.decision-record", version: 3, keyboardId: null, truncated: null,
      entries: [{
        entryId: "d1", stepId: "identity", recordedAt: Date.parse(AT), supersedes: null,
        payload: { kind: "survey-answer", questionId: "q_name", answerType: "text", value: "Seed" },
        provenance: { agency: "hand-set" },
      }],
    });
    expect(e.surveyAnswers).toEqual({
      steps: { identity: { answers: {}, position: "q2", status: { kind: "in-progress" }, lastRecorded: {} } },
      recordedScreenOf: {},
    });
    expect(Object.keys(e.decisions as object)).toEqual(["character-inventory", "language-name"]);
    expect((e.decisions as Record<string, unknown>)["language-name"]).toEqual({
      id: "language-name", value: "Hausa", provenance: "asked",
    });
    const testing = e.testing as { nextBuildNumber: number; builds: Record<string, unknown>[]; reports: unknown[] };
    expect(testing.nextBuildNumber).toBe(2);
    expect(testing.reports).toEqual([]);
    expect(testing.builds.map(({ buildId: _id, ...rest }) => rest)).toEqual([
      { number: 1, version: "1.0", createdAt: AT, fingerprint: "fp", decisionCursor: 0, changedSections: [] },
    ]);
    expect(e.criteriaRecord).toEqual({
      attestations: { "criterion-a": { answer: "yes", at: AT } },
      confirmations: {}, contrastiveAttestation: null, fontLicenseAttestations: {},
    });
    expect((e.workingCopy as Record<string, unknown>).keptGuardRuleIds).toEqual(["guard_a"]);
  });

  it("loads that envelope back into these store states", () => {
    save();
    resetProjectStores();
    expect(loadDraft(SEED_PROJECT_KEY)).toBe(true);

    expect(resolveActiveProjectKey()).toBe(SEED_PROJECT_KEY);
    const guard = useGuardIntentStore.getState();
    expect([...guard.keptGuardRuleIds]).toEqual(["guard_a"]);
    expect([...guard.dismissedMissingGroups]).toEqual(["store::fam"]);
    expect([...guard.narrowedGuardQuestions].sort()).toEqual(["q_a", "q_b"]);
    expect(guard.narrowUndoStack).toEqual([]);
    expect(useSurveySessionStore.getState().activeStepId).toBe("choose_base");
    expect(useSurveySessionStore.getState().history).toEqual(["identity"]);
    expect(Object.keys(getDecisionSnapshot()).sort()).toEqual(["character-inventory", "language-name"]);
    expect(useDecisionLogStore.getState().record.entries).toHaveLength(1);
    expect(useCriteriaRecordStore.getState().attestations["criterion-a"]?.answer).toBe("yes");
  });
});
