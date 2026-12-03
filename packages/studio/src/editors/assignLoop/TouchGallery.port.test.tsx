// TouchGallery wiring through the write port (the real useEditPort, no fake): the handler
// families whose rules moved to touchAssignmentDraft.ts, in both modes. Placement and the
// copy-mode sibling group are also covered in .methods / .longpress and the update-mode
// place, delete and restore in .open.s3; this file adds the two missing pairings, the
// sibling group on update and delete/restore on copy.

import { describe, it, expect, vi, beforeAll } from "vitest";
import { screen, fireEvent, act, waitFor } from "@testing-library/react";
import { render } from "../../test/renderWithI18n.tsx";
import { TouchGallery } from "./TouchGallery.tsx";
import { useOpenUndoStore } from "../../stores/openUndoStore.ts";
import { readVfsText } from "../../lib/vfsText.ts";
import { useWorkingCopyStore } from "../../stores/workingCopyStore.ts";
import { useDecisionStore } from "../../stores/decisionStore.ts";
import { createVirtualFS } from "@keyboard-studio/contracts";
import { basicKbdus, makeTestIR } from "@keyboard-studio/contracts/fixtures";
import { installTouchGalleryHooks } from "../../test/touchGallery/harness.ts";

vi.mock("../../hooks/useKeyboardArtifact.ts", () => import("../../test/touchGallery/mocks.tsx"));
vi.mock("../../lib/buildTouchLayoutJson.ts", async (importOriginal) =>
  (await import("../../test/touchGallery/mocks.tsx")).withMockedBuildTouchLayoutJson(
    await importOriginal<typeof import("../../lib/buildTouchLayoutJson.ts")>(),
  ),
);
vi.mock("@keyboard-studio/engine", async (importOriginal) =>
  (await import("../../test/touchGallery/mocks.tsx")).withMockedEngine(
    await importOriginal<typeof import("@keyboard-studio/engine")>(),
  ),
);
vi.mock("../../components/OSKFrame.tsx", () => import("../../test/touchGallery/mocks.tsx"));
vi.mock("../../components/OskModeToggle.tsx", () => import("../../test/touchGallery/mocks.tsx"));
// The Code tab's Monaco chain cannot load under vitest's module runner (see TouchGallery.open.s3.test.tsx).
vi.mock("./touchBuilder/monacoSetup.ts", () => ({}));
vi.mock("@monaco-editor/react", () => ({
  default: () => null,
}));

installTouchGalleryHooks();

beforeAll(async () => {
  await import("./touchBuilder/TouchCodePane.tsx");
}, 60000);

const PATH = "source/basic_kbdus.keyman-touch-layout";
const TOUCH = JSON.stringify(
  { phone: { layer: [{ id: "default", row: [{ id: 1, key: [{ id: "K_A", text: "a" }, { id: "K_B", text: "b" }] }] }] } },
  null,
  2,
);
const WITH_ZHONG = JSON.stringify(
  { phone: { layer: [{ id: "default", row: [{ id: 1, key: [{ id: "K_A", text: "a", sk: [{ id: "U_4E2D", text: "中" }] }, { id: "K_B", text: "b" }] }] }] } },
  null,
  2,
);

function seed(mode: "copy" | "update", touch: string, inventory: string[]): void {
  useOpenUndoStore.getState().clear();
  const vfs = createVirtualFS([
    { path: "source/basic_kbdus.kmn", content: "c test\n", isBinary: false },
    { path: "source/basic_kbdus.kps", content: "<Package/>", isBinary: false },
    { path: PATH, content: touch, isBinary: false },
  ]);
  const wc = useWorkingCopyStore.getState();
  if (mode === "update") wc.instantiateFromExisting(basicKbdus, { vfs, ir: makeTestIR([]) });
  else wc.instantiateFromStart(basicKbdus, { vfs, ir: makeTestIR([]) });
  wc.setTouchEditorMode("character");
  wc.recordPhase({ phase: "B", answers: [], confirmedInventory: inventory });
  wc.markGalleryIntroSeen("touch");
  useDecisionStore.getState().record({ id: "touch-seed-source", value: "import-adapt", provenance: "asked", step: "touch_seed_source" });
}

const fileText = (): string => readVfsText(useWorkingCopyStore.getState().startVfs!, PATH)!;

async function mount(): Promise<void> {
  await act(async () => {
    render(<TouchGallery onComplete={vi.fn()} onBack={vi.fn()} />, { withStepNav: true });
  });
}

describe("sibling-accent group through the port, on update", () => {
  it("accepting the suggestion and then the banner writes the base and the siblings into the file; the draft stays empty", async () => {
    seed("update", TOUCH, ["ă", "à", "á"]);
    await mount();
    await act(async () => {
      fireEvent.click(screen.getByTestId("char-scroll-chip-0103"));
    });
    const accept = screen.queryAllByRole("button").find((b) => b.textContent?.trim() === "Accept");
    expect(accept).toBeDefined();
    await act(async () => {
      fireEvent.click(accept!);
    });
    await waitFor(() => expect(fileText()).toContain("ă"));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Add the related accented letters to K_A/i }));
    });
    await waitFor(() => expect(fileText()).toContain("à"));
    expect(fileText()).toContain("á");
    expect(useWorkingCopyStore.getState().touchDraft?.charTouchEntries ?? []).toHaveLength(0);
    expect(useOpenUndoStore.getState().records).toHaveLength(2);
    expect(screen.queryByText(/is part of a family of accented letters/i)).toBeNull();
  });
});

describe("delete and restore of an existing method through the port, on copy", () => {
  it("delete goes to the overlay (nothing written, no open record); restore takes it back", async () => {
    seed("copy", WITH_ZHONG, ["中"]);
    const before = fileText();
    await mount();
    await act(async () => {
      fireEvent.click(await screen.findByRole("button", { name: /中/ }));
    });
    await act(async () => {
      fireEvent.click(await screen.findByRole("button", { name: /Remove existing touch method/i }));
    });
    expect(useWorkingCopyStore.getState().deletedTouchKeyIds.size).toBe(1);
    expect(fileText()).toBe(before);
    expect(useOpenUndoStore.getState().records).toHaveLength(0);

    await act(async () => {
      fireEvent.click(await screen.findByRole("button", { name: /Restore deleted touch method/i }));
    });
    expect(useWorkingCopyStore.getState().deletedTouchKeyIds.size).toBe(0);
    expect(fileText()).toBe(before);
  });
});
