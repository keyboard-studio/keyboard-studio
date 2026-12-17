// Narrow-viewport preview trigger on the survey's characters step.
//
// At phone width the right pane (OSK preview or character map) lives in a
// PreviewSheet opened from a floating PreviewButton. These tests mount the
// real SurveyView at 412px on the characters step and check the trigger is
// present and opens the content the right pane would otherwise show.

import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { screen, fireEvent, cleanup, act, within } from "@testing-library/react";
import { render } from "./test/renderWithI18n.tsx";
import { ActiveStepNav } from "./test/ActiveStepNav.tsx";
import { setViewport } from "./test/viewport.ts";
import { advanceToCharactersStep } from "./test/advanceToCharactersStep.ts";
import { useSurveySessionStore } from "./stores/surveySessionStore.ts";

// Override the shared controllable stub: this suite never settles the compile
// pipeline and was written against the static idle shape.
vi.mock("./hooks/useKeyboardArtifact.ts", () => import("./test/studioShellMocks/idleKeyboardArtifact.ts"));

import { SurveyView } from "./StudioShell.tsx";

const ORIGINAL_WIDTH = window.innerWidth;

async function mountAtWidth(width: number): Promise<void> {
  setViewport(width);
  await act(async () => {
    render(<><SurveyView startKeyboard={null} /><ActiveStepNav /></>);
  });
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  localStorage.clear();
  setViewport(ORIGINAL_WIDTH);
});

describe("SurveyView — narrow preview trigger on the characters step", () => {
  it("build-list: the trigger is the character map and opens the map sheet", async () => {
    await mountAtWidth(412);
    advanceToCharactersStep();
    act(() => {
      useSurveySessionStore.getState().setDiscoveryMethod("build-list");
    });

    const trigger = screen.getByTestId("survey-show-preview");
    expect(trigger.getAttribute("aria-label")).toBe("Show character map");

    fireEvent.click(trigger);
    const sheet = screen.getByTestId("survey-preview-sheet");
    expect(within(sheet).getByLabelText("Character map")).toBeTruthy();
  });

  it("build-list with no base keyboard chosen yet: the character map trigger still renders", async () => {
    await mountAtWidth(412);
    advanceToCharactersStep();
    act(() => {
      useSurveySessionStore.getState().setLocalStart(null);
      useSurveySessionStore.getState().setDiscoveryMethod("build-list");
    });

    expect(screen.getByTestId("survey-show-preview")).toBeTruthy();
  });

  it("#1911: characters step shows the trigger even when discoveryMethod hasn't synced yet", async () => {
    // Regression: the trigger gating must not depend on the session store's
    // discoveryMethod having caught up. The characters step declares
    // rightPane:"character-map", so the map content exists regardless of
    // whether the store's discoveryMethod has been set to "build-list" yet
    // (state-sync lag between PhaseB's render and the store write).
    await mountAtWidth(412);
    advanceToCharactersStep();
    act(() => {
      useSurveySessionStore.getState().setLocalStart(null);
      // Deliberately NOT setting discoveryMethod — simulating the lag.
      useSurveySessionStore.getState().setDiscoveryMethod(null);
    });

    // The trigger renders because the step declares rightPane:"character-map".
    expect(screen.getByTestId("survey-show-preview")).toBeTruthy();
  });

  it("intro chooser with a base chosen: the trigger opens the keyboard preview", async () => {
    await mountAtWidth(412);
    advanceToCharactersStep();
    expect(useSurveySessionStore.getState().discoveryMethod).toBeNull();

    const trigger = screen.getByTestId("survey-show-preview");
    expect(trigger.getAttribute("aria-label")).toBe("Show keyboard preview");

    fireEvent.click(trigger);
    expect(within(screen.getByTestId("survey-preview-sheet")).getByLabelText("Keyboard preview")).toBeTruthy();
  });

  it("desktop width: no trigger, the right pane shows the content inline", async () => {
    await mountAtWidth(1280);
    advanceToCharactersStep();
    act(() => {
      useSurveySessionStore.getState().setDiscoveryMethod("build-list");
    });

    expect(screen.queryByTestId("survey-show-preview")).toBeNull();
    // Reached the characters step: the map renders inline, not in a sheet.
    expect(screen.getByLabelText("Character map")).toBeTruthy();
    expect(screen.queryByTestId("survey-preview-sheet")).toBeNull();
  });
});
