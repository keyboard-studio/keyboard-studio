// MechanismGallery — character-class scope (spec §7.7): the deadkey card
// offers an opt-in checkbox to cover the whole mark class; ticking it and
// applying records ONE character-class assignment with its member list.
// Unticked, the individual assignment is recorded exactly as before.

import { describe, it, expect, vi } from "vitest";
import { screen, fireEvent, act, waitFor } from "@testing-library/react";
import { render } from "../../test/renderWithI18n.tsx";
import { MechanismGallery } from "./MechanismGallery.tsx";
import { basicKbdus } from "@keyboard-studio/contracts/fixtures";
import { installMechanismGalleryHooks } from "../../test/mechanismGallery/mocks.tsx";
import {
  seedInventory,
  getPhaseCPhysicalAssignments,
} from "../../test/mechanismGallery/harness.ts";

vi.mock("../../lib/services.ts", () => import("../../test/mechanismGallery/mocks.tsx"));
vi.mock("../../hooks/useKeyboardArtifact.ts", () => import("../../test/mechanismGallery/mocks.tsx"));
vi.mock("@keyboard-studio/engine", async (importOriginal) =>
  (await import("../../test/mechanismGallery/mocks.tsx")).withMockedEngine(
    await importOriginal<typeof import("@keyboard-studio/engine")>(),
  ),
);
vi.mock("../../components/OSKFrame.tsx", () => import("../../test/mechanismGallery/mocks.tsx"));

installMechanismGalleryHooks();

describe("MechanismGallery — character-class deadkey scope", () => {
  it("offers the class checkbox unchecked, and ticking it records one class assignment", async () => {
    seedInventory(["á", "é", "í"]);
    await act(async () => {
      render(<MechanismGallery selectedStartKeyboard={basicKbdus} />, { withStepNav: true });
    });

    // Deadkey is preselected for á; the class offer names every member and
    // starts unchecked — covering the class is never the silent default.
    const checkbox = screen.getByTestId("deadkey-apply-to-class") as HTMLInputElement;
    expect(checkbox.checked).toBe(false);
    expect(screen.getByText(/Cover the whole character class/i)).toBeTruthy();

    fireEvent.click(checkbox);
    fireEvent.click(screen.getByRole("button", { name: /Apply method for á/i }));

    await waitFor(() => {
      expect(getPhaseCPhysicalAssignments()).toHaveLength(1);
    });
    const [assignment] = getPhaseCPhysicalAssignments();
    expect(assignment?.scope).toBe("character-class");
    expect(assignment?.target).toBe("mark:U+0301");
    expect(assignment?.members).toEqual(["á", "é", "í"]);
    expect(assignment?.mechanisms[0]?.slotValues).toMatchObject({
      baseLetters: "aei",
      accentedForms: "áéí",
    });
  });

  it("records an individual assignment when the checkbox is left unticked", async () => {
    seedInventory(["á", "é", "í"]);
    await act(async () => {
      render(<MechanismGallery selectedStartKeyboard={basicKbdus} />, { withStepNav: true });
    });

    fireEvent.click(screen.getByRole("button", { name: /Apply method for á/i }));

    await waitFor(() => {
      expect(getPhaseCPhysicalAssignments()).toHaveLength(1);
    });
    const [assignment] = getPhaseCPhysicalAssignments();
    expect(assignment?.scope).toBe("individual");
    expect(assignment?.target).toBe("á");
    expect(assignment?.members).toBeUndefined();
  });

  it("offers no class checkbox when no sibling shares the mark", async () => {
    seedInventory(["á", "ŋ"]);
    await act(async () => {
      render(<MechanismGallery selectedStartKeyboard={basicKbdus} />, { withStepNav: true });
    });

    expect(screen.queryByTestId("deadkey-apply-to-class")).toBeNull();
  });
});
