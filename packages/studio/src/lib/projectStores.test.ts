// The project-store registry (projectStores.ts) is the one list of the stores
// that belong to a project. These tests hold it to that:
//
//   - every store the app creates is registered, or named as not project-scoped
//     with its reason (so a new store cannot be forgotten);
//   - every registered slice survives seed -> save -> reset -> load unchanged,
//     and what is declared transient is not in the saved draft;
//   - a change to any persisted store reaches the autosave / cloud-sync
//     subscription, and a change to a transient one does not.
//
// test-setup.ts resets every store between tests, so a store left out of a
// hand-written list would never show up as one keyboard's state leaking into the
// next. This file is where that leak is caught.

import { describe, it, expect, vi } from "vitest";

vi.mock("./serverDraftStore.ts", () => ({
  saveServerDraft: vi.fn(async () => true),
  saveServerDraftBeacon: vi.fn(),
  clearServerDraft: vi.fn(async () => true),
}));

import {
  NOT_PROJECT_SCOPED,
  PROJECT_STORES,
  captureDraftSlices,
  resetProjectStores,
  schedulesSave,
  subscribeToPersistedStores,
  type ProjectStoreEntry,
} from "./projectStores.ts";
import { applyRemoteDraft, draftKey, loadDraft, saveDraft, type DurableDraft } from "./draftPersistence.ts";
import { SEED_PROJECT_KEY, seedProject } from "../test/seedProject.ts";
import { useGuardIntentStore } from "../stores/guardIntentStore.ts";
import { useOpenUndoStore } from "../stores/openUndoStore.ts";
import { useOpenAssignStore } from "../stores/openAssignStore.ts";
import { useOpenRemovalStore } from "../stores/openRemovalStore.ts";
import { useViewStateStore } from "../stores/viewStateStore.ts";
import { useStepWalkStore } from "../stores/stepWalkStore.ts";

type DraftEntry = ProjectStoreEntry & {
  persistence: Extract<ProjectStoreEntry["persistence"], { kind: "draft" }>;
};

const draftEntries = PROJECT_STORES.filter((e): e is DraftEntry => e.persistence.kind === "draft");

/** Each draft slice as it would be saved, by envelope key, as plain JSON. */
function captureSlices(): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const entry of draftEntries) {
    const captured: Record<string, unknown> = { ...entry.persistence.slice.capture() };
    out[entry.persistence.slice.key] = JSON.parse(JSON.stringify(captured[entry.persistence.slice.key] ?? null));
  }
  return out;
}

describe("the registry is complete", () => {
  // Every `const useXStore = create(...)` in the app. Matched in the source, not
  // by loading the modules: a store whose module no test imports would otherwise
  // be invisible, which is the case that matters.
  const sources = import.meta.glob<string>(["../**/*.ts", "../**/*.tsx", "!../**/*.test.*", "!../**/test/**"], {
    query: "?raw",
    import: "default",
    eager: true,
  });
  const created = Object.values(sources).flatMap((text) =>
    [...text.matchAll(/^(?:export )?const (use\w+)\s*(?::[^=]+)?=\s*create\b/gm)].map((m) => m[1] ?? ""),
  );

  it("finds the stores to check", () => {
    expect(created.length).toBeGreaterThan(20);
  });

  it("every store the app creates is registered or named as not project-scoped", () => {
    const known = new Set([...PROJECT_STORES.map((e) => e.id), ...NOT_PROJECT_SCOPED.map((e) => e.id)]);
    expect(created.filter((id) => !known.has(id))).toEqual([]);
  });

  it("names no store that does not exist, and no store twice", () => {
    const ids = [...PROJECT_STORES.map((e) => e.id), ...NOT_PROJECT_SCOPED.map((e) => e.id)];
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.filter((id) => !created.includes(id))).toEqual([]);
  });

  it("gives every exemption and every transient store its reason", () => {
    for (const e of NOT_PROJECT_SCOPED) expect(e.why.length).toBeGreaterThan(0);
    for (const e of PROJECT_STORES) {
      if (e.persistence.kind === "transient") expect(e.persistence.why.length).toBeGreaterThan(0);
      if (e.revision === null) expect(e.noRevisionBecause ?? "").not.toBe("");
    }
  });

  it("gives each draft slice its own envelope key, and a rider an existing one", () => {
    const keys = draftEntries.map((e) => e.persistence.slice.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const e of PROJECT_STORES) {
      if (e.persistence.kind === "draft-rides") expect(keys).toContain(e.persistence.ridesIn);
    }
  });
});

describe("a change reaches the save subscription", () => {
  it("every persisted store notifies it and no transient store does", () => {
    for (const entry of PROJECT_STORES) {
      const onChange = vi.fn();
      const unsubscribe = subscribeToPersistedStores(onChange);
      entry.reset();
      unsubscribe();
      expect(onChange.mock.calls.length > 0, entry.id).toBe(schedulesSave(entry));
    }
  });
});

describe("a saved draft round-trips through every registered slice", () => {
  /** Seed, save, then empty every store, as the app does between two keyboards. */
  function seedAndSave(): { pristine: Record<string, unknown>; seeded: Record<string, unknown>; raw: string } {
    resetProjectStores();
    const pristine = captureSlices();
    seedProject();
    const seeded = captureSlices();
    saveDraft(SEED_PROJECT_KEY);
    const raw = localStorage.getItem(draftKey(SEED_PROJECT_KEY));
    if (raw === null) throw new Error("the seeded project was not saved");
    resetProjectStores();
    return { pristine, seeded, raw };
  }

  it("seeds every slice with something other than its default, so a dropped slice cannot pass", () => {
    const { pristine, seeded } = seedAndSave();
    for (const entry of draftEntries) {
      const key = entry.persistence.slice.key;
      expect(seeded[key], entry.id).not.toEqual(pristine[key]);
    }
  });

  it("writes each registered slice under its envelope key", () => {
    const { seeded, raw } = seedAndSave();
    const envelope = JSON.parse(raw) as Record<string, unknown>;
    for (const entry of draftEntries) {
      const key = entry.persistence.slice.key;
      expect(envelope[key], entry.id).toEqual(seeded[key]);
    }
  });

  it("empties every store on reset", () => {
    const { pristine } = seedAndSave();
    expect(captureSlices()).toEqual(pristine);
    expect(useOpenUndoStore.getState().records).toEqual([]);
    expect(useViewStateStore.getState().scrollTop).toEqual({});
    expect(useStepWalkStore.getState().walks).toEqual({});
    expect(useGuardIntentStore.getState().openedFamilyIds.size).toBe(0);
  });

  it("restores every slice on load, from the local record and from a synced one", () => {
    const { seeded, raw } = seedAndSave();

    expect(loadDraft(SEED_PROJECT_KEY)).toBe(true);
    expect(captureSlices()).toEqual(seeded);

    resetProjectStores();
    expect(applyRemoteDraft(JSON.parse(raw) as DurableDraft)).toBe(true);
    expect(captureSlices()).toEqual(seeded);
  });

  it("does not save what is declared transient, and restores none of it", () => {
    const { raw } = seedAndSave();
    for (const transient of ["fam_open", "seed change", "scrollTop", "narrowUndoStack", "walks"]) {
      expect(raw).not.toContain(transient);
    }
    expect(loadDraft(SEED_PROJECT_KEY)).toBe(true);
    const guard = useGuardIntentStore.getState();
    expect(guard.openedFamilyIds.size).toBe(0);
    expect(guard.blockBundleInstalled).toBe(false);
    expect(guard.narrowUndoStack).toEqual([]);
    expect(useOpenUndoStore.getState().records).toEqual([]);
    expect(useViewStateStore.getState().scrollTop).toEqual({});
    expect(useStepWalkStore.getState().walks).toEqual({});
  });

  it("empties the stores declared clearedOnRestore, even when they hold the previous session's changes", () => {
    const declared = PROJECT_STORES.filter(
      (e) => e.persistence.kind === "transient" && e.persistence.clearedOnRestore === true,
    ).map((e) => e.id);
    expect(declared.sort()).toEqual(["useOpenAssignStore", "useOpenRemovalStore", "useOpenUndoStore"]);

    seedAndSave();
    useOpenUndoStore.getState().push({ id: "u2", keyboardId: SEED_PROJECT_KEY, label: "x", files: {}, view: { kind: "marks" } });
    useOpenAssignStore.getState().declineMarks("k|c");
    useOpenRemovalStore.getState().push({ id: "r1", keyboardId: SEED_PROJECT_KEY, chars: [], combos: [], rules: [], files: {} });

    expect(loadDraft(SEED_PROJECT_KEY)).toBe(true);
    expect(useOpenUndoStore.getState().records).toEqual([]);
    expect(useOpenAssignStore.getState().declinedMarks).toBeNull();
    expect(useOpenRemovalStore.getState().entries).toEqual([]);
  });

  it("the guard intent that rides the working-copy slice survives, kept dispositions included", () => {
    seedAndSave();
    expect(loadDraft(SEED_PROJECT_KEY)).toBe(true);
    const guard = useGuardIntentStore.getState();
    expect([...guard.keptGuardRuleIds]).toEqual(["guard_a"]);
    expect([...guard.dismissedMissingGroups]).toEqual(["store::fam"]);
    expect([...guard.narrowedGuardQuestions].sort()).toEqual(["q_a", "q_b"]);
  });

  it("loads a draft written before the optional slices existed, leaving them empty", () => {
    const { pristine, raw } = seedAndSave();
    const envelope = JSON.parse(raw) as Record<string, unknown>;
    for (const key of ["decisionRecord", "surveyAnswers", "decisions", "testing", "criteriaRecord"]) delete envelope[key];
    const wc = envelope.workingCopy as Record<string, unknown>;
    for (const key of ["keptGuardRuleIds", "dismissedMissingGroups", "narrowedGuardQuestions"]) delete wc[key];
    localStorage.setItem(draftKey(SEED_PROJECT_KEY), JSON.stringify(envelope));

    expect(loadDraft(SEED_PROJECT_KEY)).toBe(true);
    const loaded = captureSlices();
    for (const key of ["decisionRecord", "surveyAnswers", "testing", "criteriaRecord"]) {
      expect(loaded[key], key).toEqual(pristine[key]);
    }
    expect(useGuardIntentStore.getState().keptGuardRuleIds.size).toBe(0);
  });

  it("captures the slices a save needs", () => {
    seedProject();
    const slices = captureDraftSlices();
    expect(Object.keys(slices)).toEqual([
      "workingCopy",
      "traversal",
      "decisionRecord",
      "surveyAnswers",
      "decisions",
      "testing",
      "criteriaRecord",
    ]);
  });
});
