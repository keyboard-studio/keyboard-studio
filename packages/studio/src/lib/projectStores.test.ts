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
  type DraftSlice,
  DRAFT_RESTORE_ORDER,
} from "./projectStores.ts";
import { applyRemoteDraft, draftKey, loadDraft, saveDraft, type DurableDraft } from "./draftPersistence.ts";
import { SEED_PROJECT_KEY, seedProject } from "../test/seedProject.ts";
import { useGuardIntentStore } from "../stores/guardIntentStore.ts";
import { useOpenUndoStore } from "../stores/openUndoStore.ts";
import { useOpenAssignStore } from "../stores/openAssignStore.ts";
import { useOpenRemovalStore } from "../stores/openRemovalStore.ts";
import { useViewStateStore } from "../stores/viewStateStore.ts";
import { useStepWalkStore } from "../stores/stepWalkStore.ts";

interface SliceEntry {
  readonly id: string;
  readonly slice: DraftSlice;
}

/** The entries that own an envelope slice. */
const draftEntries: SliceEntry[] = PROJECT_STORES.flatMap((e) =>
  e.persistence.kind === "draft" && e.persistence.slice !== null ? [{ id: e.id, slice: e.persistence.slice }] : [],
);

/** Each draft slice as it would be saved, by envelope key, as plain JSON. */
function captureSlices(): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const entry of draftEntries) {
    const captured: Record<string, unknown> = { ...entry.slice.capture() };
    out[entry.slice.key] = JSON.parse(JSON.stringify(captured[entry.slice.key] ?? null));
  }
  return out;
}

describe("the registry is complete", () => {
  // Every zustand store the app creates, found in the source rather than by
  // loading modules: a store no test imports would otherwise be invisible, which
  // is the case that matters. Any file that imports zustand is scanned; a store
  // may have any name, be `let` or `const`, and be wrapped (persist, devtools).
  const sources = import.meta.glob<string>(["../**/*.ts", "../**/*.tsx", "!../**/*.test.*", "!../**/test/**", "!../test-setup.ts"], {
    query: "?raw",
    import: "default",
    eager: true,
  });
  const zustandSources = Object.values(sources).filter((text) => /from\s+["']zustand(?:\/[\w/]+)?["']/.test(text));
  const declared = zustandSources.flatMap((text) =>
    [
      ...text.matchAll(/^(?:export\s+)?(?:const|let|var)\s+(\w+)\s*(?::[^=]+)?=\s*(?:\w+\(\s*)*(?:create|createStore)\b/gm),
    ].map((m) => m[1] ?? ""),
  );
  const createCalls = zustandSources.reduce((n, text) => n + [...text.matchAll(/\bcreate(?:Store)?\s*[<(]/g)].length, 0);
  const created = declared;

  it("finds every store creation, with none anonymous", () => {
    expect(declared.length).toBeGreaterThan(0);
    // Each create call is assigned to a name: a store made inline or in a factory
    // has no name to register and fails here.
    expect(createCalls).toBe(declared.length);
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

  it("gives each draft slice its own envelope key, and restores each exactly once", () => {
    const keys = draftEntries.map((e) => e.slice.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect([...DRAFT_RESTORE_ORDER].sort()).toEqual([...keys].sort());
  });

  it("a persisted store without a slice is the guard intent, whose state rides the working copy", () => {
    const riders = PROJECT_STORES.filter((e) => e.persistence.kind === "draft" && e.persistence.slice === null);
    expect(riders.map((e) => e.id)).toEqual(["useGuardIntentStore"]);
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
      const key = entry.slice.key;
      expect(seeded[key], entry.id).not.toEqual(pristine[key]);
    }
  });

  it("writes each registered slice under its envelope key", () => {
    const { seeded, raw } = seedAndSave();
    const envelope = JSON.parse(raw) as Record<string, unknown>;
    for (const entry of draftEntries) {
      const key = entry.slice.key;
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

  it("resets to the same state in any order", () => {
    const { pristine } = seedAndSave();
    seedProject();
    for (const entry of [...PROJECT_STORES].reverse()) entry.reset();
    expect(captureSlices()).toEqual(pristine);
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

  it("a load empties the applied-change session, even when it holds the previous session's changes", () => {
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
