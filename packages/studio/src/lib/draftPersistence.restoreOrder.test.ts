// Restore order is behaviour. A draft written before spec 090 carries a legacy
// `phaseBDraft` slice, which loads by writing the inventory decisions; a draft
// also carries the decision trail. This pins what the trail holds after such a
// load, so the registry's restore order (projectStores.ts) cannot change it.

import { describe, it, expect, vi } from "vitest";

vi.mock("./serverDraftStore.ts", () => ({
  saveServerDraft: vi.fn(async () => true),
  saveServerDraftBeacon: vi.fn(),
  clearServerDraft: vi.fn(async () => true),
}));

import { draftKey, loadDraft, saveDraft } from "./draftPersistence.ts";
import { SEED_PROJECT_KEY, seedProject } from "../test/seedProject.ts";
import { useDecisionLogStore } from "../decisions/decisionLogStore.ts";
import { getCharacterInventoryValue } from "../survey/useInventoryDraft.ts";
import { resetProjectStores } from "./projectStores.ts";

describe("legacy restore order", () => {
  it("a legacy phaseBDraft slice migrates into the decisions and leaves the saved trail as saved", () => {
    resetProjectStores();
    seedProject();
    saveDraft(SEED_PROJECT_KEY);
    const envelope = JSON.parse(localStorage.getItem(draftKey(SEED_PROJECT_KEY)) ?? "{}") as Record<string, unknown>;
    const decisions = { ...(envelope.decisions as Record<string, unknown>) };
    delete decisions["character-inventory"];
    delete decisions["invisibles-inventory"];
    envelope.decisions = decisions;
    envelope.phaseBDraft = { chars: ["a", "b"] };
    localStorage.setItem(draftKey(SEED_PROJECT_KEY), JSON.stringify(envelope));
    const savedEntries = (envelope.decisionRecord as { entries: unknown[] }).entries;

    resetProjectStores();
    expect(loadDraft(SEED_PROJECT_KEY)).toBe(true);

    const entries = useDecisionLogStore.getState().record.entries;
    expect(getCharacterInventoryValue().chars.length).toBeGreaterThan(0);
    expect(entries).toEqual(savedEntries);
  });
});
