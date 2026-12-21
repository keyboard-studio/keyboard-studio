// Pane-swap gating tests — the Phase B build-list interactive character map
// (spec character-map pane work).
//
// SEAM CHOICE: SurveyView's real branch is
//   showCharacterMap = activeRightPane === "character-map" && discoveryMethod === "build-list"
// rendered as one of two DOM-observable outer <section> nodes distinguished
// by aria-label ("Character map" vs "Keyboard preview" — StudioShell.tsx,
// the section wrapping CharacterMapPane/OSKFrame). That aria-label swap is
// the smallest DOM-observable seam that still exercises the real
// activeRightPane/showCharacterMap computation (manifest lookup +
// discoveryMethod read) without asserting on implementation internals
// (no reaching into component state/props). We mount the real <SurveyView/>
// (not a shallower unit) because activeRightPane is derived by looking up
// the active step in the real `manifest` array, and showCharacterMap also
// depends on the real surveySessionStore.discoveryMethod slot — a true unit
// test would just re-implement that one-line boolean and prove nothing.
//
// This is a NEW, separate file from StudioShell.test.tsx (which already has
// 40+ tests and doesn't touch this gating behavior at all) specifically so
// that suite stays undisturbed. It mounts through the same shared mock
// harness as StudioShell.test.tsx (heavy hooks / WASM / VFS kept out of the
// picture). CharacterMapPane itself is deliberately left UNMOCKED (unlike StudioShell.test.tsx's other survey
// children) because exercising the pane-swap means the real
// CharacterMapPane must actually mount; its own short-circuit branch (no
// startIr) renders deterministically without touching lib/services.

import { describe, it, expect, afterEach, vi } from "vitest";
import { screen, fireEvent, cleanup, act } from "@testing-library/react";
import { render } from "./test/renderWithI18n.tsx";
import { ActiveStepNav } from "./test/ActiveStepNav.tsx";
import { useSurveySessionStore } from "./stores/surveySessionStore.ts";

// ---------------------------------------------------------------------------
// The shared StudioShell mock setup (test/studioShellMocks/setup.ts, issue
// #2943) lets us drive the wizard to the "characters" step without touching
// WASM/VFS/CLDR. The carve/mechanisms/touch stubs are never reached (the
// tests stop at "characters"), but StudioShell.tsx imports those modules
// statically, so they must resolve to something lightweight.
// ---------------------------------------------------------------------------

// Override the shared controllable stub: this suite never settles the compile
// pipeline and was written against the static idle shape.
vi.mock("./hooks/useKeyboardArtifact.ts", () => import("./test/studioShellMocks/idleKeyboardArtifact.ts"));

// ---------------------------------------------------------------------------
// Import the component under test — AFTER all vi.mock() declarations.
// ---------------------------------------------------------------------------

import { SurveyView } from "./StudioShell.tsx";
import { advanceToCharactersStep } from "./test/advanceToCharactersStep.ts";

// ---------------------------------------------------------------------------
// Teardown
// ---------------------------------------------------------------------------

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  localStorage.clear();
});

// ---------------------------------------------------------------------------
// Gating tests
// ---------------------------------------------------------------------------

describe("SurveyView — right pane gating on the characters step", () => {
  it("discoveryMethod is null (default): OSK preview pane renders, character map does NOT", async () => {
    await act(async () => {
      render(<><SurveyView startKeyboard={null} /><ActiveStepNav /></>);
    });

    advanceToCharactersStep();
    expect(screen.getByTestId("stage-prefill")).toBeTruthy();

    // Still the default discoveryMethod (null) — IntroChooser/manual path invariant.
    expect(useSurveySessionStore.getState().discoveryMethod).toBeNull();

    expect(screen.getByLabelText("Keyboard preview")).toBeTruthy();
    expect(screen.queryByLabelText("Character map")).toBeNull();
    // CharacterMapPane's own heading must not be present either.
    expect(screen.queryByRole("heading", { name: "Character map" })).toBeNull();
  });

  it("discoveryMethod === 'manual': OSK preview pane renders, character map does NOT", async () => {
    await act(async () => {
      render(<><SurveyView startKeyboard={null} /><ActiveStepNav /></>);
    });

    advanceToCharactersStep();
    act(() => {
      useSurveySessionStore.getState().setDiscoveryMethod("manual");
    });

    expect(screen.getByLabelText("Keyboard preview")).toBeTruthy();
    expect(screen.queryByLabelText("Character map")).toBeNull();
  });

  it("discoveryMethod === 'build-list' on the characters step: CharacterMapPane renders instead of the OSK preview", async () => {
    await act(async () => {
      render(<><SurveyView startKeyboard={null} /><ActiveStepNav /></>);
    });

    advanceToCharactersStep();
    act(() => {
      useSurveySessionStore.getState().setDiscoveryMethod("build-list");
    });

    expect(screen.getByLabelText("Character map")).toBeTruthy();
    expect(screen.queryByLabelText("Keyboard preview")).toBeNull();
    // The OSK preview's own mocked components must not render inside the swapped pane.
    expect(screen.queryByTestId("osk-frame")).toBeNull();
    // CharacterMapPane's own heading (the real, unmocked component) confirms
    // it is genuinely mounted, not a stand-in.
    expect(screen.getByRole("heading", { name: "Character map" })).toBeTruthy();
  });

  it("build-list set BEFORE reaching characters (IntroChooser ordering) still gates correctly once the step becomes active", async () => {
    await act(async () => {
      render(<><SurveyView startKeyboard={null} /><ActiveStepNav /></>);
    });

    // Set discoveryMethod pre-emptively while still on "attribution" — activeRightPane
    // for the attribution step is "preview" (default), so showCharacterMap must stay
    // false even though discoveryMethod is already "build-list".
    fireEvent.click(screen.getByTestId("survey-advance"));
    fireEvent.click(screen.getByTestId("layout-continue"));
    fireEvent.click(screen.getByTestId("base-preview"));
    fireEvent.click(screen.getByTestId("base-confirm"));
    act(() => {
      useSurveySessionStore.getState().setDiscoveryMethod("build-list");
    });
    expect(screen.getByLabelText("Keyboard preview")).toBeTruthy();

    // Now advance into "characters" — the same discoveryMethod value gates
    // the pane swap on ONLY once activeRightPane flips to "character-map".
    // (The attribution step sits between the base choice and characters.)
    // (Spec 111: Open hides the character survey, so this takes the Copy path.)
    fireEvent.click(screen.getByTestId("survey-advance"));
    fireEvent.click(screen.getByTestId("survey-advance"));
    expect(screen.getByLabelText("Character map")).toBeTruthy();
  });

  it("reverting discoveryMethod to null while still on characters reverts the pane back to OSK preview", async () => {
    await act(async () => {
      render(<><SurveyView startKeyboard={null} /><ActiveStepNav /></>);
    });

    advanceToCharactersStep();
    act(() => {
      useSurveySessionStore.getState().setDiscoveryMethod("build-list");
    });
    expect(screen.getByLabelText("Character map")).toBeTruthy();

    act(() => {
      useSurveySessionStore.getState().setDiscoveryMethod(null);
    });
    expect(screen.getByLabelText("Keyboard preview")).toBeTruthy();
    expect(screen.queryByLabelText("Character map")).toBeNull();
  });
});
