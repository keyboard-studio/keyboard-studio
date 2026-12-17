// Preview pane suppression on the Survey steps before the base choice:
// identity and layout declare no right pane, so neither the desktop pane
// nor the mobile Preview trigger/sheet renders — even when a base already
// exists (resumed draft). choose_base keeps the preview.

import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { screen, cleanup, act, fireEvent } from "@testing-library/react";
import { render } from "./test/renderWithI18n.tsx";
import { ActiveStepNav } from "./test/ActiveStepNav.tsx";
import { setViewport } from "./test/viewport.ts";
import { useSurveySessionStore } from "./stores/surveySessionStore.ts";
import { basicKbdus } from "@keyboard-studio/contracts/fixtures";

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

function setBase(): void {
  act(() => {
    useSurveySessionStore.getState().setLocalStart(basicKbdus);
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

describe("SurveyView — no preview pane on identity/layout", () => {
  it("desktop identity: no preview pane even with a base present", async () => {
    await mountAtWidth(1280);
    setBase();
    expect(screen.queryByLabelText("Keyboard preview")).toBeNull();
    expect(screen.queryByTestId("osk-frame")).toBeNull();
    expect(screen.queryByTestId("survey-show-preview")).toBeNull();
  });

  it("mobile identity: no Preview button or sheet even with a base present", async () => {
    await mountAtWidth(412);
    setBase();
    expect(screen.queryByTestId("survey-show-preview")).toBeNull();
    expect(screen.queryByTestId("survey-preview-sheet")).toBeNull();
  });

  it("mobile layout: no Preview button even with a base present", async () => {
    await mountAtWidth(412);
    // identity -> layout
    fireEvent.click(screen.getByTestId("survey-advance"));
    setBase();
    expect(screen.queryByTestId("survey-show-preview")).toBeNull();
    expect(screen.queryByTestId("survey-preview-sheet")).toBeNull();
  });

  it("desktop layout: no preview pane even with a base present", async () => {
    await mountAtWidth(1280);
    fireEvent.click(screen.getByTestId("survey-advance"));
    setBase();
    expect(screen.queryByLabelText("Keyboard preview")).toBeNull();
    expect(screen.queryByTestId("osk-frame")).toBeNull();
  });

  it("choose_base keeps the preview pane on desktop", async () => {
    await mountAtWidth(1280);
    fireEvent.click(screen.getByTestId("survey-advance"));
    fireEvent.click(screen.getByTestId("layout-continue"));
    setBase();
    expect(screen.getByLabelText("Keyboard preview")).toBeTruthy();
  });

  it("choose_base keeps the mobile Preview button when a base exists", async () => {
    await mountAtWidth(412);
    fireEvent.click(screen.getByTestId("survey-advance"));
    fireEvent.click(screen.getByTestId("layout-continue"));
    setBase();
    expect(screen.getByTestId("survey-show-preview")).toBeTruthy();
  });
});
