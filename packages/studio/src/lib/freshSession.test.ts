// The one session reset: keyboard A's active-project pointer and server draft must
// not survive into keyboard B. That every per-project STORE empties is the
// registry's test (projectStores.test.ts).

import { beforeEach, describe, expect, it, vi } from "vitest";

const clearServerDraft = vi.fn(async (..._a: unknown[]) => true);
vi.mock("./serverDraftStore.ts", () => ({
  clearServerDraft: (...a: unknown[]) => clearServerDraft(...a),
}));

import { resetSession } from "./freshSession.ts";
import { setActiveProjectKey, resolveActiveProjectKey } from "./draftPersistence.ts";
import { captureDraftSlices } from "./projectStores.ts";
import { seedProject } from "../test/seedProject.ts";

function seedKeyboardA(): void {
  setActiveProjectKey("kb_a");
}

beforeEach(() => {
  clearServerDraft.mockClear();
  localStorage.clear();
  resetSession();
  clearServerDraft.mockClear();
});

describe("resetSession", () => {
  it("puts every registered project store back to a keyboard not yet started", () => {
    const pristine = JSON.stringify(captureDraftSlices());
    seedProject();
    expect(JSON.stringify(captureDraftSlices())).not.toBe(pristine);
    resetSession();
    expect(JSON.stringify(captureDraftSlices())).toBe(pristine);
  });

  it("forgets the active project", () => {
    seedKeyboardA();
    resetSession();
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
