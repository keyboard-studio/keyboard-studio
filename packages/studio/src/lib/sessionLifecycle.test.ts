// sessionLifecycle tests — the lifecycle driven directly: the real stores, the
// real draftPersistence writers, jsdom localStorage and fake timers. No React.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useWorkingCopyStore } from "../stores/workingCopyStore.ts";
import { useSurveyAnswerStore } from "../stores/surveyAnswerStore.ts";
import { instantiateAndSave, instantiateMinimal, seedRenamedProjectDraft } from "../test/draftSeeds.ts";
import {
  AUTOSAVE_DEBOUNCE_MS,
  DRAFT_KEY_PREFIX,
  PENDING_PROJECT_KEY,
  draftKey,
  listDrafts,
  resolveActiveProjectKey,
  resumeProject,
  saveDraft,
  setActiveProjectKey,
  type DurableDraft,
} from "./draftPersistence.ts";
import { resetSession } from "./freshSession.ts";
import { createSessionLifecycle, restoreActiveDraftAtBoot, type SessionLifecycle } from "./sessionLifecycle.ts";

vi.mock("./serverDraftStore.ts", () => ({
  saveServerDraft: vi.fn(async () => true),
  saveServerDraftBeacon: vi.fn(),
  clearServerDraft: vi.fn(async () => true),
}));

const draftKeys = (): string[] =>
  Object.keys(localStorage).filter((k) => k.startsWith(DRAFT_KEY_PREFIX) && k !== "ks.draft.active");

let lifecycle: SessionLifecycle;

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  resetSession();
  lifecycle = createSessionLifecycle();
});

afterEach(() => {
  lifecycle.dispose();
  vi.useRealTimers();
  localStorage.clear();
  resetSession();
});

describe("bootRestore", () => {
  it("installs under the pending slot when no working copy exists yet", () => {
    lifecycle.bootRestore();
    expect(resolveActiveProjectKey()).toBe(PENDING_PROJECT_KEY);
    // No meaningful progress yet, so nothing is filed.
    expect(draftKeys()).toEqual([]);
  });

  it("installs under the restored project's key when the working copy is already instantiated", () => {
    instantiateMinimal("kbd_restored");
    lifecycle.bootRestore();
    expect(resolveActiveProjectKey()).toBe("kbd_restored");
    expect(localStorage.getItem(draftKey("kbd_restored"))).not.toBeNull();
  });

  it("marks the restored base committed, so a re-settle of it does not re-run the commit", () => {
    instantiateMinimal("kbd_restored");
    lifecycle.bootRestore();
    expect(lifecycle.claimInstantiation("kbd_restored")).toBe(false);
    expect(lifecycle.claimInstantiation("kbd_other")).toBe(true);
  });

  it("is idempotent while installed: a second call neither re-installs nor duplicates the subscription", () => {
    instantiateMinimal("kbd_a");
    lifecycle.bootRestore();
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    lifecycle.bootRestore();
    expect(setItem).not.toHaveBeenCalled();
    setItem.mockRestore();
  });

  it("re-installs after dispose (the StrictMode unmount/mount pair)", () => {
    lifecycle.bootRestore();
    lifecycle.dispose();
    instantiateMinimal("kbd_a");
    lifecycle.bootRestore();
    expect(resolveActiveProjectKey()).toBe("kbd_a");
  });
});

describe("claimInstantiation", () => {
  it("admits a base once, lets a different base through, and re-admits after start over", () => {
    expect(lifecycle.claimInstantiation("a")).toBe(true);
    expect(lifecycle.claimInstantiation("a")).toBe(false);
    expect(lifecycle.claimInstantiation("b")).toBe(true);
    lifecycle.startOver({ accessToken: null });
    expect(lifecycle.claimInstantiation("b")).toBe(true);
  });
});

describe("promote", () => {
  it("is a no-op until a real project key is derivable", () => {
    lifecycle.bootRestore();
    lifecycle.promote();
    expect(resolveActiveProjectKey()).toBe(PENDING_PROJECT_KEY);
  });

  it("moves the autosave from the pending slot to the project and leaves no pending record", () => {
    lifecycle.bootRestore();
    // Pre-commit progress filed under the pending slot.
    useSurveyAnswerStore.getState().setPosition("identity", "q1");
    vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS + 1);
    instantiateMinimal("kbd_new");

    lifecycle.promote();

    expect(resolveActiveProjectKey()).toBe("kbd_new");
    expect(localStorage.getItem(draftKey("kbd_new"))).not.toBeNull();
    expect(localStorage.getItem(draftKey(PENDING_PROJECT_KEY))).toBeNull();
  });

  it("self-promote: when the derived key IS the pending key, the pending record survives", () => {
    lifecycle.bootRestore();
    instantiateMinimal(PENDING_PROJECT_KEY);
    lifecycle.promote();
    expect(localStorage.getItem(draftKey(PENDING_PROJECT_KEY))).not.toBeNull();
  });

  it("keeps exactly one live subscription: a change after promote is saved once, under the new key", () => {
    lifecycle.bootRestore();
    instantiateMinimal("kbd_new");
    lifecycle.promote();
    const setItem = vi.spyOn(Storage.prototype, "setItem");

    useSurveyAnswerStore.getState().setPosition("identity", "q2");
    vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS + 1);

    const draftWrites = setItem.mock.calls.filter(([k]) => k === draftKey("kbd_new"));
    expect(draftWrites).toHaveLength(1);
    expect(setItem.mock.calls.some(([k]) => k === draftKey(PENDING_PROJECT_KEY))).toBe(false);
    setItem.mockRestore();
  });
});

describe("startOver", () => {
  it("drops the project's draft and stores, clears the committed base, and re-arms the pending slot", () => {
    const onStartOver = vi.fn();
    lifecycle = createSessionLifecycle({ onStartOver });
    instantiateMinimal("kbd_a");
    lifecycle.bootRestore();
    expect(listDrafts().map((e) => e.projectKey)).toEqual(["kbd_a"]);

    lifecycle.startOver({ accessToken: null });

    expect(onStartOver).toHaveBeenCalledTimes(1);
    expect(draftKeys()).toEqual([]);
    expect(listDrafts()).toEqual([]);
    expect(useWorkingCopyStore.getState().startKeyboard).toBeNull();
    expect(resolveActiveProjectKey()).toBe(PENDING_PROJECT_KEY);
    expect(lifecycle.claimInstantiation("kbd_a")).toBe(true);
  });

  it("the re-armed autosave persists the NEXT attempt's progress", () => {
    lifecycle.bootRestore();
    lifecycle.startOver({ accessToken: null });
    instantiateMinimal("kbd_b");
    useSurveyAnswerStore.getState().setPosition("identity", "q1");
    vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS + 1);
    // Active pointer still names pending, so the debounced save lands there.
    expect(localStorage.getItem(draftKey(PENDING_PROJECT_KEY))).not.toBeNull();
  });

  it("the torn-down autosave cannot rewrite the draft being dropped", () => {
    instantiateMinimal("kbd_a");
    lifecycle.bootRestore();
    useSurveyAnswerStore.getState().setPosition("identity", "q1");
    // A write is pending; start over must cancel it rather than let it land.
    lifecycle.startOver({ accessToken: null });
    vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS + 1);
    expect(localStorage.getItem(draftKey("kbd_a"))).toBeNull();
  });
});

describe("adoptRemoteDraft", () => {
  it("returns false and changes nothing for a missing or unusable envelope", () => {
    lifecycle.bootRestore();
    expect(lifecycle.adoptRemoteDraft("kbd_x", null)).toBe(false);
    expect(resolveActiveProjectKey()).toBe(PENDING_PROJECT_KEY);
  });

  it("applies the envelope, commits its base, re-pins the project and leaves no pending record", () => {
    // A real draft to adopt, then abandon it.
    instantiateMinimal("kbd_cloud");
    saveDraft("kbd_cloud");
    const envelope = envelopeOf("kbd_cloud");
    resetSession();
    localStorage.clear();

    lifecycle.bootRestore();
    // Pre-commit progress filed under the pending slot, as the shell's banner finds it.
    instantiateMinimal("kbd_pending_progress");
    useSurveyAnswerStore.getState().setPosition("identity", "q1");
    vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS + 1);
    expect(localStorage.getItem(draftKey(PENDING_PROJECT_KEY))).not.toBeNull();

    // The shell resolves draftId from the active pointer, which is the pending slot here.
    expect(lifecycle.adoptRemoteDraft(resolveActiveProjectKey() ?? PENDING_PROJECT_KEY, envelope)).toBe(true);

    expect(resolveActiveProjectKey()).toBe("kbd_cloud");
    expect(lifecycle.claimInstantiation("kbd_cloud")).toBe(false);
    expect(localStorage.getItem(draftKey(PENDING_PROJECT_KEY))).toBeNull();
  });
});

describe("an orphaned lifecycle", () => {
  it("writes nothing once the active pointer names another project (a switch the host never saw)", () => {
    instantiateMinimal("kbd_a");
    lifecycle.bootRestore();
    setActiveProjectKey("kbd_b");
    localStorage.removeItem(draftKey("kbd_a"));

    useSurveyAnswerStore.getState().setPosition("identity", "q1");
    vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS + 1);

    expect(localStorage.getItem(draftKey("kbd_a"))).toBeNull();
  });
});

const envelopeOf = (key: string): DurableDraft => JSON.parse(localStorage.getItem(draftKey(key)) ?? "null") as DurableDraft;

describe("restoreActiveDraftAtBoot", () => {
  it("returns false and touches nothing when no project is active", () => {
    expect(resolveActiveProjectKey()).toBeNull();
    expect(restoreActiveDraftAtBoot()).toBe(false);
    expect(useWorkingCopyStore.getState().startKeyboard).toBeNull();
  });

  it("returns false when the active key names a draft that is gone", () => {
    setActiveProjectKey("kbd_missing");
    expect(restoreActiveDraftAtBoot()).toBe(false);
    expect(useWorkingCopyStore.getState().startKeyboard).toBeNull();
  });
});

describe("restoring a renamed project leaves one 'My keyboards' row", () => {
  it("a bare reload: loadDraft of the active key, then bootRestore", () => {
    seedRenamedProjectDraft("kbd_reload_start", "kbd_reload_custom");
    expect(listDrafts().map((e) => e.projectKey)).toEqual(["kbd_reload_start"]);
    expect(restoreActiveDraftAtBoot()).toBe(true);

    lifecycle.bootRestore();

    expect(listDrafts().map((e) => e.projectKey)).toEqual(["kbd_reload_custom"]);
    expect(localStorage.getItem(draftKey("kbd_reload_start"))).toBeNull();
  });

  it("a Resume: resumeProject, then the remounted host's bootRestore", () => {
    seedRenamedProjectDraft("kbd_resume_start", "kbd_resume_custom");
    expect(resumeProject("kbd_resume_start")).toBe(true);

    lifecycle.bootRestore();

    expect(listDrafts().map((e) => e.projectKey)).toEqual(["kbd_resume_custom"]);
    expect(localStorage.getItem(draftKey("kbd_resume_start"))).toBeNull();
  });
});

describe("switching between two distinct projects (resume, then a fresh lifecycle as the remount builds)", () => {
  it("A -> B -> A keeps both records and each one's own content", () => {
    instantiateAndSave("kbd_alpha", "Alpha Keyboard");
    instantiateAndSave("kbd_beta", "Beta Keyboard");

    for (const next of ["kbd_alpha", "kbd_beta", "kbd_alpha"]) {
      lifecycle.dispose();
      expect(resumeProject(next)).toBe(true);
      lifecycle = createSessionLifecycle();
      lifecycle.bootRestore();
      expect(resolveActiveProjectKey()).toBe(next);
    }

    expect(listDrafts().map((e) => e.projectKey).sort()).toEqual(["kbd_alpha", "kbd_beta"]);
    expect(envelopeOf("kbd_alpha").displayName).toBe("Alpha Keyboard");
    expect(envelopeOf("kbd_beta").displayName).toBe("Beta Keyboard");
  });

  it("in place: the old lifecycle goes inert and the new one saves under the new project", () => {
    instantiateAndSave("kbd_alpha", "Alpha Keyboard");
    instantiateAndSave("kbd_beta", "Beta Keyboard");
    resumeProject("kbd_alpha");
    lifecycle.bootRestore();
    const stale = lifecycle;
    const alphaBefore = localStorage.getItem(draftKey("kbd_alpha"));

    // The switch: the host is not torn down first, so the old subscription is still live.
    resumeProject("kbd_beta");
    lifecycle = createSessionLifecycle();
    lifecycle.bootRestore();
    useSurveyAnswerStore.getState().setPosition("identity", "q1");
    vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS + 1);

    expect(localStorage.getItem(draftKey("kbd_alpha"))).toBe(alphaBefore);
    expect(envelopeOf("kbd_beta").displayName).toBe("Beta Keyboard");
    expect(envelopeOf("kbd_beta").surveyAnswers).toBeDefined();
    stale.dispose();
  });
});
