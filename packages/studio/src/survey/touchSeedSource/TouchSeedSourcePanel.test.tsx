// Unit tests for TouchSeedSourcePanel (spec 035 T014, contracts/seed-source-fork.md;
// spec 035 R4b amendment — real OSK live preview).
//
// Coverage:
//   - default selection with/without a usable base touch layout (R4)
//   - malformed base JSON is treated as absent, with a distinct note (R4)
//   - tablet-drop advisory rendered on the Reseed card when the base ships a
//     non-phone platform (R7/R10)
//   - confirm records the touch-seed-source decision then onComplete (spec 088)
//   - the draft-discard warning (R12) is shown ONLY on re-entry with a
//     DIFFERENT selection than the recorded choice, while a touch draft exists
//   - the live preview is now the REAL OSK (mocked here the same way
//     the TouchGallery.*.test.tsx suites mock it, via
//     ../../test/touchGallery/mocks.tsx — no iframe/KMW in jsdom), forced into
//     mobile/touch mode, swapping its injected VFS content per selected card

import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { screen, fireEvent, cleanup, act } from "@testing-library/react";
import { render } from "../../test/renderWithI18n.tsx";
import { TouchSeedSourceHost } from "./TouchSeedSourceHost.tsx";
import { useWorkingCopyStore } from "../../stores/workingCopyStore.ts";
import {
  getDecisionSnapshot,
  selectTouchSeedSource,
  useDecisionStore,
} from "../../stores/decisionStore.ts";

/** Spec 088: the recorded fork choice lives in the decision store. */
function seedRecordedSeed(value: "import-adapt" | "reseed-from-desktop"): void {
  useDecisionStore.getState().record({
    id: "touch-seed-source",
    value,
    provenance: "asked",
    step: "touch_seed_source",
  });
}
function recordedSeed(): string | null {
  return selectTouchSeedSource(getDecisionSnapshot());
}
import { createVirtualFS } from "@keyboard-studio/contracts";
import { basicKbdus, irGroup, makeTestIR, vkeyRule } from "@keyboard-studio/contracts/fixtures";
import type { TouchAssignment, IRGroup, IRRule, KeyboardIR, Pattern, VirtualFS } from "@keyboard-studio/contracts";
import { devLog } from "@keyboard-studio/contracts/dev-log";
import { deriveSeedLayout } from "../../lib/buildTouchLayoutJson.ts";
import type { Stage } from "../../hooks/useKeyboardArtifact.ts";
import { ASSIGN_LOOP_LEFT_PANE_PCT } from "../../editors/assignLoop/AssignLoopShell.tsx";

// requestAnimationFrame is stubbed with a manual queue (the motion.test.ts
// pattern) so the sheet's spring exit can be driven to settle
// deterministically in the narrow-viewport tests below.
let rafQueue: FrameRequestCallback[] = [];
let nextRafId = 0;
const rafIds = new Map<number, FrameRequestCallback>();

function installRafStub(): void {
  rafQueue = [];
  nextRafId = 0;
  rafIds.clear();
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    nextRafId += 1;
    rafIds.set(nextRafId, callback);
    rafQueue.push(callback);
    return nextRafId;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => {
    const callback = rafIds.get(id);
    rafIds.delete(id);
    if (callback !== undefined) {
      const index = rafQueue.indexOf(callback);
      if (index >= 0) {
        rafQueue.splice(index, 1);
      }
    }
  });
}

function runFrames(count: number): void {
  for (let i = 0; i < count; i += 1) {
    const callback = rafQueue.shift();
    if (callback === undefined) {
      break;
    }
    callback(performance.now());
  }
}

// ---------------------------------------------------------------------------
// deriveSeedLayout mock — wraps the REAL implementation by default (every
// existing test in this file relies on the real reseed derivation for its
// preview assertions); only the "genuine derivation error" test below
// overrides it once, via mockImplementationOnce, to force the catch branch.
// ---------------------------------------------------------------------------

vi.mock("../../lib/buildTouchLayoutJson.ts", async (importOriginal) => {
  const original = await importOriginal<typeof import("../../lib/buildTouchLayoutJson.ts")>();
  return {
    ...original,
    deriveSeedLayout: vi.fn(original.deriveSeedLayout),
  };
});

// ---------------------------------------------------------------------------
// Mock useKeyboardArtifact — capture the (startKeyboard, scaffoldSpec,
// vfsTransform) triple passed in, same pattern as the TouchGallery.*.test.tsx
// suites. No
// real fetch/compile/WASM runs in jsdom.
// ---------------------------------------------------------------------------

type CapturedVfsTransform = (vfs: VirtualFS, kbId: string) => { warnings: string[] };

const { capturedArtifactCallRef } = vi.hoisted(() => ({
  capturedArtifactCallRef: {
    current: null as null | {
      startKeyboard: unknown;
      scaffoldSpec: unknown;
      vfsTransform: CapturedVfsTransform | null | undefined;
    },
  },
}));

vi.mock("../../hooks/useKeyboardArtifact.ts", () => ({
  useKeyboardArtifact: (
    startKeyboard: unknown,
    scaffoldSpec: unknown,
    vfsTransform: CapturedVfsTransform | null | undefined,
  ) => {
    capturedArtifactCallRef.current = { startKeyboard, scaffoldSpec, vfsTransform };
    return { stage: { kind: "idle" } as Stage, retry: vi.fn(), recompile: vi.fn() };
  },
}));

// ---------------------------------------------------------------------------
// Mock OSKFrame — no iframe / KMW environment; surface the props this panel
// is contractually required to lock (oskMode="tablet", no mode toggle).
// ---------------------------------------------------------------------------

vi.mock("../../components/OSKFrame.tsx", () => ({
  OSKFrame: ({ oskMode, stage }: { oskMode: string; stage: Stage }) => (
    <div data-testid="osk-frame" data-osk-mode={oskMode} data-stage={stage.kind}>
      osk-frame-mock
    </div>
  ),
}));

/** Invoke the most recently captured vfsTransform with a fresh VFS. */
function runCapturedVfsTransform(kbId: string): VirtualFS {
  const call = capturedArtifactCallRef.current;
  if (!call || !call.vfsTransform) {
    throw new Error("vfsTransform was not captured — useKeyboardArtifact mock not called");
  }
  const vfs = createVirtualFS([]);
  call.vfsTransform(vfs, kbId);
  return vfs;
}

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const PHONE_ONLY_JSON = JSON.stringify({
  phone: {
    layer: [
      {
        id: "default",
        row: [{ id: 1, key: [{ id: "K_Q", text: "q" }, { id: "K_W", text: "w" }] }],
      },
    ],
  },
});

const PHONE_AND_TABLET_JSON = JSON.stringify({
  phone: {
    layer: [{ id: "default", row: [{ id: 1, key: [{ id: "K_Q", text: "q" }] }] }],
  },
  tablet: {
    layer: [{ id: "default", row: [{ id: 1, key: [{ id: "K_Q", text: "q" }] }] }],
  },
});

const TABLET_ONLY_JSON = JSON.stringify({
  tablet: {
    layer: [{ id: "default", row: [{ id: 1, key: [{ id: "K_Q", text: "q" }] }] }],
  },
});

const MALFORMED_JSON = "{not valid json";

const fakeTouchAssignment: TouchAssignment = {
  scope: "individual",
  target: "ä",
  modality: "touch",
  mechanisms: [{ patternId: "longpress_alternates", slotValues: { hostKey: "K_A", char: "ä" } }],
  source: "user",
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Seed startVfs/startIr, optionally with a `.keyman-touch-layout` file and/or IR groups. */
function seedStart(touchLayoutJson?: string, groups: IRGroup[] = []) {
  const files = [{ path: "source/basic_kbdus.kmn", content: "c test\n", isBinary: false }];
  if (touchLayoutJson !== undefined) {
    files.push({
      path: "source/basic_kbdus.keyman-touch-layout",
      content: touchLayoutJson,
      isBinary: false,
    });
  }
  const vfs = createVirtualFS(files);
  const ir = makeTestIR(groups);
  useWorkingCopyStore.getState().instantiateFromStart(basicKbdus, { vfs, ir });
}

/**
 * A single-rule IRGroup producing `overflowChar` on `K_oE2` — a vkey with no
 * compact-layout slot AND no known physical neighbor (see
 * OVERFLOW_NEAREST_SLOT in scaffoldTouchLayout.ts), so scaffoldTouchLayout
 * spills it onto the space bar's "extras" sk[] rather than dropping it. That
 * makes it reachable, NOT a genuine data-loss case (see
 * makeUnreachableSymbolIR below for the fixture that is).
 */
function makeOverflowGroup(overflowChar: string): IRGroup {
  return irGroup({
    nodeId: "group:overflow",
    rules: [vkeyRule({ nodeId: "rule:overflow", vkey: "K_oE2", output: overflowChar })],
  });
}

/** Seed startVfs/startIr from a fully-built KeyboardIR (bypassing makeTestIR),
 *  for fixtures that need stores/recognizedPatterns alongside groups. */
function seedStartWithIr(ir: KeyboardIR, touchLayoutJson?: string) {
  const files = [{ path: "source/basic_kbdus.kmn", content: "c test\n", isBinary: false }];
  if (touchLayoutJson !== undefined) {
    files.push({
      path: "source/basic_kbdus.keyman-touch-layout",
      content: touchLayoutJson,
      isBinary: false,
    });
  }
  const vfs = createVirtualFS(files);
  useWorkingCopyStore.getState().instantiateFromStart(basicKbdus, { vfs, ir });
}

/**
 * A KeyboardIR with a genuinely-unreachable rejected deadkey-successor
 * candidate: `symbol` is unrelated to the base letter it was rejected from,
 * never assigned to any vkey elsewhere, and not a numeric-layer literal — so
 * it ends up nowhere in the derived layout. Mirrors the fixture in
 * buildTouchLayoutJson.test.ts / scaffoldTouchLayout.test.ts.
 */
function makeUnreachableSymbolIR(symbol: string): KeyboardIR {
  const baseVkey = "K_E";
  const baseChar = "e";
  const bodyRule: IRRule = {
    nodeId: "rule:body",
    context: [
      { kind: "deadkey", id: 1 } as never,
      { kind: "any", storeRef: "s_base" },
    ],
    output: [{ kind: "index", storeRef: "s_out", offset: 2 }],
  };
  const baseLetterRule: IRRule = {
    nodeId: "rule:base",
    context: [{ kind: "vkey", name: baseVkey, modifiers: [] }],
    output: [{ kind: "char", value: baseChar }],
  };
  const pattern: Pattern = {
    id: "test_s02_unreachable",
    title: "Rejected candidate with no home anywhere in the layout",
    description: "Locks the TRUE data-loss diagnostic at the panel level",
    category: "desktop",
    appliesTo: [],
    strategyId: "S-02",
    origin: "recognized",
    ownedNodes: [{ nodeId: "rule:body", kind: "rule" }],
    questions: [],
    kmnFragment: "+ [K_TILDE] > dk(z)\ndk(z) + any(s_base) > index(s_out, 2)",
    tests: [],
    validatedForFamilies: [],
    sourceKeyboards: [],
    reviewedBy: "test",
    reviewDate: "2026-07-28",
  };
  return {
    ...makeTestIR(
      [{ nodeId: "group:main", name: "main", usingKeys: true, rules: [baseLetterRule, bodyRule], readonly: false }],
      [
        { nodeId: "store:base", name: "s_base", items: [{ kind: "char", value: baseChar }], isSystem: false },
        { nodeId: "store:out", name: "s_out", items: [{ kind: "char", value: symbol }], isSystem: false },
      ],
    ),
    recognizedPatterns: [pattern],
  };
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  capturedArtifactCallRef.current = null;
});

// ---------------------------------------------------------------------------
// Default selection (R4)
// ---------------------------------------------------------------------------

describe("TouchSeedSourcePanel — default selection", () => {
  it("defaults to Import & adapt when the base ships a usable touch layout", () => {
    seedStart(PHONE_ONLY_JSON);
    render(<TouchSeedSourceHost onComplete={() => undefined} onBack={() => undefined} />, { withStepNav: true });

    expect(screen.getByTestId("seed-source-import-adapt").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("seed-source-reseed").getAttribute("aria-pressed")).toBe("false");
  });

  it("defaults to Reseed from hardware layout when the base has no touch layout", () => {
    seedStart(); // no touch-layout file
    render(<TouchSeedSourceHost onComplete={() => undefined} onBack={() => undefined} />, { withStepNav: true });

    expect(screen.getByTestId("seed-source-reseed").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("seed-source-import-adapt").getAttribute("aria-pressed")).toBe("false");
    // The live preview pane shows whichever card is selected (R4a) — the
    // default selection is Reseed, so the base-layout note is only visible
    // once the author looks at the Import & adapt preview.
    fireEvent.click(screen.getByTestId("seed-source-import-adapt"));
    expect(screen.getByTestId("seed-source-absent-note")).toBeTruthy();
  });

  it("treats malformed base touch-layout JSON as absent, with a distinct note", () => {
    seedStart(MALFORMED_JSON);
    render(<TouchSeedSourceHost onComplete={() => undefined} onBack={() => undefined} />, { withStepNav: true });

    // Same default as "absent" (Reseed selected)...
    expect(screen.getByTestId("seed-source-reseed").getAttribute("aria-pressed")).toBe("true");
    // ...but the note text distinguishes malformed from truly absent, visible
    // in the live preview pane once Import & adapt is selected (R4a).
    fireEvent.click(screen.getByTestId("seed-source-import-adapt"));
    expect(screen.getByTestId("seed-source-malformed-note")).toBeTruthy();
    expect(screen.queryByTestId("seed-source-absent-note")).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Advisories (R4/R7/R10) — never gating
// ---------------------------------------------------------------------------

describe("TouchSeedSourcePanel — advisories", () => {
  it("shows the no-phone-platform warning when the base ships only tablet", () => {
    seedStart(TABLET_ONLY_JSON);
    render(<TouchSeedSourceHost onComplete={() => undefined} onBack={() => undefined} />, { withStepNav: true });

    expect(screen.getByTestId("seed-source-no-phone-warn")).toBeTruthy();
    // Advisory never disables a choice — both cards remain clickable.
    fireEvent.click(screen.getByTestId("seed-source-import-adapt"));
    expect(screen.getByTestId("seed-source-import-adapt").getAttribute("aria-pressed")).toBe("true");
  });

  it("does NOT show the no-phone-platform warning when the base ships phone", () => {
    seedStart(PHONE_ONLY_JSON);
    render(<TouchSeedSourceHost onComplete={() => undefined} onBack={() => undefined} />, { withStepNav: true });

    expect(screen.queryByTestId("seed-source-no-phone-warn")).toBeNull();
  });

  it("states the Reseed option discards phone/desktop platforms when the base ships one", () => {
    seedStart(PHONE_AND_TABLET_JSON);
    render(<TouchSeedSourceHost onComplete={() => undefined} onBack={() => undefined} />, { withStepNav: true });

    expect(screen.getByTestId("seed-source-reseed").textContent).toContain(
      "discards the starting keyboard's shipped phone/desktop touch platforms",
    );
  });

  it("does not mention discarding platforms when the base ships phone only", () => {
    seedStart(PHONE_ONLY_JSON);
    render(<TouchSeedSourceHost onComplete={() => undefined} onBack={() => undefined} />, { withStepNav: true });

    expect(screen.getByTestId("seed-source-reseed").textContent).not.toContain("discards");
  });
});

// ---------------------------------------------------------------------------
// Confirm behavior
// ---------------------------------------------------------------------------

describe("TouchSeedSourcePanel — confirm", () => {
  it("confirm records the touch-seed-source decision with the selection, then onComplete", () => {
    seedStart(); // absent -> default reseed
    let completed = false;
    render(
      <TouchSeedSourceHost
        onComplete={() => {
          completed = true;
        }}
        onBack={() => undefined}
      />,
      { withStepNav: true },
    );

    fireEvent.click(screen.getByTestId("seed-source-import-adapt"));
    fireEvent.click(screen.getByTestId("seed-source-confirm"));

    expect(recordedSeed()).toBe("import-adapt");
    expect(completed).toBe(true);
  });

  it("explicit Reseed on a base that ships a layout shows the drop advisory and records reseed-from-desktop on confirm", () => {
    seedStart(PHONE_AND_TABLET_JSON); // usable base layout -> default is Import & adapt
    let completed = false;
    render(
      <TouchSeedSourceHost
        onComplete={() => {
          completed = true;
        }}
        onBack={() => undefined}
      />,
      { withStepNav: true },
    );

    // The drop advisory is present on the Reseed card regardless of which
    // choice is currently selected (it reflects the base's shipped platforms).
    expect(screen.getByTestId("seed-source-reseed").textContent).toContain(
      "discards the starting keyboard's shipped phone/desktop touch platforms",
    );

    fireEvent.click(screen.getByTestId("seed-source-reseed"));
    fireEvent.click(screen.getByTestId("seed-source-confirm"));

    expect(recordedSeed()).toBe("reseed-from-desktop");
    expect(completed).toBe(true);
  });

  it("Back button calls the supplied onBack", () => {
    seedStart();
    let backCalled = false;
    render(
      <TouchSeedSourceHost
        onComplete={() => undefined}
        onBack={() => {
          backCalled = true;
        }}
      />,
      { withStepNav: true },
    );

    fireEvent.click(screen.getByTestId("seed-source-back"));
    expect(backCalled).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Live preview switching (spec 035 R4a amendment)
// ---------------------------------------------------------------------------

describe("TouchSeedSourcePanel — live preview (R4a)", () => {
  it("shows the base-layout preview when Import & adapt is selected, and the derived reseed preview when Reseed is selected", () => {
    seedStart(PHONE_ONLY_JSON); // usable base layout -> default is Import & adapt
    render(<TouchSeedSourceHost onComplete={() => undefined} onBack={() => undefined} />, { withStepNav: true });

    // Default selection (Import & adapt) shows the base preview, not the
    // derived-reseed preview.
    expect(screen.getByTestId("seed-source-preview")).toBeTruthy();
    expect(screen.queryByTestId("seed-source-reseed-preview")).toBeNull();

    fireEvent.click(screen.getByTestId("seed-source-reseed"));

    // Selecting Reseed swaps the live preview to the derived layout, and
    // hides the base-layout preview.
    expect(screen.queryByTestId("seed-source-preview")).toBeNull();
    expect(screen.getByTestId("seed-source-reseed-preview")).toBeTruthy();
    // The pure deriveSeedLayout call succeeds against the seeded startIr, so
    // this is the success branch (a rendered layout), not the error note.
    expect(screen.queryByTestId("seed-source-reseed-preview-error")).toBeNull();
  });

  it("renders the reseed-preview graceful fallback note when there is no baseIr to derive from", () => {
    // Fresh store, no instantiateFromStart call -> startIr stays null.
    render(<TouchSeedSourceHost onComplete={() => undefined} onBack={() => undefined} />, { withStepNav: true });

    // No usable base layout either -> default selection is already Reseed.
    expect(screen.getByTestId("seed-source-reseed").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("seed-source-reseed-preview")).toBeTruthy();
    expect(screen.getByTestId("seed-source-reseed-preview-error")).toBeTruthy();
    // No startIr -> no artifact to build -> the OSK is never mounted.
    expect(screen.queryByTestId("osk-frame")).toBeNull();
  });

  it("sizes the preview column the same as every other live preview — the shared AssignLoopShell 45/55 split, not an unbounded full-width column", () => {
    // Fresh store -> default selection is Reseed, so this exercises the
    // reseed preview's column specifically (the regression this guards
    // against: the reseed preview stretching to ~full page width).
    const { container } = render(
      <TouchSeedSourceHost onComplete={() => undefined} onBack={() => undefined} />,
    );

    const grid = container.querySelector(".ks-touch-seed-grid");
    expect(grid).toBeTruthy();
    // The left (choices) column is capped at ASSIGN_LOOP_LEFT_PANE_PCT — the
    // SAME left-pane share AssignLoopShell gives MechanismGallery/
    // TouchGallery's live preview — so the right (preview) column always
    // gets the matching ~`100 - ASSIGN_LOOP_LEFT_PANE_PCT`% share, never an
    // unbounded `1fr` of the whole remaining page width.
    expect((grid as HTMLElement).style.gridTemplateColumns).toBe(
      `minmax(320px, ${ASSIGN_LOOP_LEFT_PANE_PCT}%) 1fr`,
    );
  });
});

// ---------------------------------------------------------------------------
// Real OSK live preview (spec 035 R4b amendment — supersedes the homemade
// TouchLayoutPreview keycap grid). The OSK itself is mocked (no iframe/KMW in
// jsdom, same pattern as the TouchGallery.*.test.tsx suites); these tests
// assert the
// wiring: forced tablet mode, no mode toggle, and the injected VFS
// content swapping per the currently-selected card.
// ---------------------------------------------------------------------------

describe("TouchSeedSourcePanel — real OSK preview (R4b)", () => {
  it("mounts the real OSK forced into tablet mode, with no desktop/mobile toggle on this screen", () => {
    seedStart(PHONE_ONLY_JSON);
    render(<TouchSeedSourceHost onComplete={() => undefined} onBack={() => undefined} />, { withStepNav: true });

    const osk = screen.getByTestId("osk-frame");
    expect(osk.getAttribute("data-osk-mode")).toBe("tablet");
    // This screen never renders the Desktop OSK / Mobile KB toggle.
    expect(screen.queryByTestId("osk-mode-toggle")).toBeNull();
    expect(screen.queryByText("Desktop OSK")).toBeNull();
  });

  it("feeds useKeyboardArtifact the working copy's baseKeyboard", () => {
    seedStart(PHONE_ONLY_JSON);
    render(<TouchSeedSourceHost onComplete={() => undefined} onBack={() => undefined} />, { withStepNav: true });

    expect(capturedArtifactCallRef.current?.startKeyboard).toBe(
      useWorkingCopyStore.getState().startKeyboard,
    );
  });

  it("injects a DIFFERENT derived .keyman-touch-layout per selected card — Import & adapt carries the base's shipped key, Reseed derives fresh", () => {
    seedStart(PHONE_ONLY_JSON); // ships a "q"/"w" phone layout -> default Import & adapt
    render(<TouchSeedSourceHost onComplete={() => undefined} onBack={() => undefined} />, { withStepNav: true });

    const importAdaptVfs = runCapturedVfsTransform("basic_kbdus");
    const importAdaptJson = importAdaptVfs.get("source/basic_kbdus.keyman-touch-layout")?.content;
    expect(typeof importAdaptJson).toBe("string");
    // Case B (raw-JSON splice) preserves the base's shipped key text verbatim.
    expect(importAdaptJson).toContain('"q"');

    fireEvent.click(screen.getByTestId("seed-source-reseed"));

    const reseedVfs = runCapturedVfsTransform("basic_kbdus");
    const reseedJson = reseedVfs.get("source/basic_kbdus.keyman-touch-layout")?.content;
    expect(typeof reseedJson).toBe("string");
    // Case A (fresh scaffold from the empty-rule test IR) does not carry the
    // base's own shipped "q" key forward — the two derivations differ.
    expect(reseedJson).not.toBe(importAdaptJson);
  });

  it("does not inject a .keyman-touch-layout entry when the seed derivation failed (graceful, no partial/stale artifact)", () => {
    seedStart(); // no startIr issue here, but force the catch branch below
    vi.mocked(deriveSeedLayout).mockImplementationOnce(() => {
      throw new Error("simulated genuine derivation failure");
    });
    const errorSpy = vi.spyOn(devLog, "error").mockImplementation(() => undefined);

    render(<TouchSeedSourceHost onComplete={() => undefined} onBack={() => undefined} />, { withStepNav: true });

    expect(screen.queryByTestId("osk-frame")).toBeNull();
    const vfs = runCapturedVfsTransform("basic_kbdus");
    expect(vfs.get("source/basic_kbdus.keyman-touch-layout")).toBeUndefined();

    errorSpy.mockRestore();
  });
});

// ---------------------------------------------------------------------------
// unplacedChars is a TRUE reachability diagnostic surfaced in the live
// preview (structured data from scaffoldTouchLayoutWithDiagnostics ->
// deriveSeedLayout -> reseedResult.unplacedChars), never gating. A character
// merely spilled onto the space bar's "extras" sk[] is reachable there and
// must NOT show the advisory — only a character reachable nowhere in the
// derived layout does.
// ---------------------------------------------------------------------------

describe("TouchSeedSourcePanel — reseed extras advisory", () => {
  it("does not show the advisory note for a character spilled onto the space bar's extras sk[] — it is reachable there", () => {
    const overflowChar = "ʔ"; // LATIN LETTER GLOTTAL STOP — no compact slot, no known neighbor
    seedStart(undefined, [makeOverflowGroup(overflowChar)]); // no base layout -> default is Reseed
    render(<TouchSeedSourceHost onComplete={() => undefined} onBack={() => undefined} />, { withStepNav: true });

    expect(screen.getByTestId("seed-source-reseed").getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByTestId("seed-source-reseed-extras-note")).toBeNull();
  });

  it("does not show the reseed-extras advisory note when nothing was spilled", () => {
    seedStart(); // no groups -> no overflow characters at all
    render(<TouchSeedSourceHost onComplete={() => undefined} onBack={() => undefined} />, { withStepNav: true });

    expect(screen.queryByTestId("seed-source-reseed-extras-note")).toBeNull();
  });

  it("shows the advisory note listing a rejected deadkey-successor candidate that is genuinely unreachable elsewhere", () => {
    const symbol = "§";
    seedStartWithIr(makeUnreachableSymbolIR(symbol)); // no base layout -> default is Reseed
    render(<TouchSeedSourceHost onComplete={() => undefined} onBack={() => undefined} />, { withStepNav: true });

    expect(screen.getByTestId("seed-source-reseed").getAttribute("aria-pressed")).toBe("true");
    const note = screen.getByTestId("seed-source-reseed-extras-note");
    expect(note).toBeTruthy();
    expect(note.textContent).toContain(symbol);
    // Honest wording — no longer claims "relocated to the space bar" for a
    // character that in fact ended up nowhere in the layout.
    expect(note.textContent).toContain("could not be placed");
    expect(note.textContent).toContain("omitted");
  });

  it("never gates either choice — both cards stay clickable when the advisory is showing", () => {
    const symbol = "§";
    seedStartWithIr(makeUnreachableSymbolIR(symbol));
    render(<TouchSeedSourceHost onComplete={() => undefined} onBack={() => undefined} />, { withStepNav: true });

    expect(screen.getByTestId("seed-source-reseed-extras-note")).toBeTruthy();
    fireEvent.click(screen.getByTestId("seed-source-import-adapt"));
    expect(screen.getByTestId("seed-source-import-adapt").getAttribute("aria-pressed")).toBe("true");
  });
});

// ---------------------------------------------------------------------------
// P2 fix: a genuine deriveSeedLayout failure (as opposed to "no startIr yet")
// must be logged, not swallowed identically to the expected empty case.
// ---------------------------------------------------------------------------

describe("TouchSeedSourcePanel — reseed derivation error logging", () => {
  it("logs via devLog.error and still renders the graceful fallback when deriveSeedLayout throws", () => {
    seedStart();
    const errorSpy = vi.spyOn(devLog, "error").mockImplementation(() => undefined);
    vi.mocked(deriveSeedLayout).mockImplementationOnce(() => {
      throw new Error("simulated genuine derivation failure");
    });

    render(<TouchSeedSourceHost onComplete={() => undefined} onBack={() => undefined} />, { withStepNav: true });

    expect(errorSpy).toHaveBeenCalled();
    expect(screen.getByTestId("seed-source-reseed-preview-error")).toBeTruthy();

    errorSpy.mockRestore();
  });
});

// ---------------------------------------------------------------------------
// Draft-discard warning (R12) — only on re-entry with a DIFFERENT selection
// ---------------------------------------------------------------------------

describe("TouchSeedSourcePanel — draft-discard warning (R12)", () => {
  it("does not warn on a fresh entry (no recorded choice yet), even if a stray draft existed", () => {
    seedStart(PHONE_ONLY_JSON);
    // no seed decision recorded (fresh) — the warning must never depend on
    // touchDraft alone.
    useWorkingCopyStore.getState().setTouchDraft({
      charTouchEntries: [["ä", fakeTouchAssignment]],
      suggestionResolvedChars: [],
    });
    render(<TouchSeedSourceHost onComplete={() => undefined} onBack={() => undefined} />, { withStepNav: true });

    fireEvent.click(screen.getByTestId("seed-source-reseed"));
    expect(screen.queryByTestId("seed-source-draft-warning")).toBeNull();
    expect(screen.getByTestId("seed-source-confirm").textContent).toBe("Confirm");
  });

  it("does not warn when re-confirming the SAME recorded choice, even with a draft present", () => {
    seedStart(PHONE_ONLY_JSON);
    seedRecordedSeed("import-adapt");
    useWorkingCopyStore.getState().setTouchDraft({
      charTouchEntries: [["ä", fakeTouchAssignment]],
      suggestionResolvedChars: [],
    });
    render(<TouchSeedSourceHost onComplete={() => undefined} onBack={() => undefined} />, { withStepNav: true });

    // Default selection on re-entry is the recorded choice — re-clicking the
    // same card keeps selected === storedSeedSource.
    fireEvent.click(screen.getByTestId("seed-source-import-adapt"));
    expect(screen.queryByTestId("seed-source-draft-warning")).toBeNull();
    expect(screen.getByTestId("seed-source-confirm").textContent).toBe("Confirm");
  });

  it("warns when re-entry picks a DIFFERENT value than the recorded choice, with a draft present", () => {
    seedStart(PHONE_ONLY_JSON);
    seedRecordedSeed("import-adapt");
    useWorkingCopyStore.getState().setTouchDraft({
      charTouchEntries: [["ä", fakeTouchAssignment]],
      suggestionResolvedChars: [],
    });
    render(<TouchSeedSourceHost onComplete={() => undefined} onBack={() => undefined} />, { withStepNav: true });

    fireEvent.click(screen.getByTestId("seed-source-reseed"));

    expect(screen.getByTestId("seed-source-draft-warning")).toBeTruthy();
    expect(screen.getByTestId("seed-source-confirm").textContent).toBe(
      "Discard touch edits & confirm",
    );
  });

  it("does not warn on a different selection when no touch draft exists", () => {
    seedStart(PHONE_ONLY_JSON);
    seedRecordedSeed("import-adapt");
    // touchDraft stays null (no in-progress touch edits).
    render(<TouchSeedSourceHost onComplete={() => undefined} onBack={() => undefined} />, { withStepNav: true });

    fireEvent.click(screen.getByTestId("seed-source-reseed"));

    expect(screen.queryByTestId("seed-source-draft-warning")).toBeNull();
    expect(screen.getByTestId("seed-source-confirm").textContent).toBe("Confirm");
  });

  it("confirming a changed selection past the warning records the new choice AND clears touchDraft", () => {
    seedStart(PHONE_ONLY_JSON);
    seedRecordedSeed("import-adapt");
    useWorkingCopyStore.getState().setTouchDraft({
      charTouchEntries: [["ä", fakeTouchAssignment]],
      suggestionResolvedChars: [],
    });
    render(<TouchSeedSourceHost onComplete={() => undefined} onBack={() => undefined} />, { withStepNav: true });

    fireEvent.click(screen.getByTestId("seed-source-reseed"));
    expect(screen.getByTestId("seed-source-draft-warning")).toBeTruthy();

    // Confirming past the warning is the wiring under test: the panel must
    // record the NEW seed value, and the panel's confirm handler (spec 088
    // D-06 — the side effect re-homed from the deleted session setter) is
    // what actually clears touchDraft.
    fireEvent.click(screen.getByTestId("seed-source-confirm"));

    expect(recordedSeed()).toBe("reseed-from-desktop");
    expect(useWorkingCopyStore.getState().touchDraft).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// spec 079 T029 — "verify by revisit test" (contracts/step-classification.md):
// touch_seed_source is believed `working-copy`-compliant; this pins that an
// unmount/remount with the same evidence keeps the author's recorded choice
// rather than silently re-deriving the base's default.
// ---------------------------------------------------------------------------

describe("TouchSeedSourcePanel — leave and return (spec 079 FR-051, T029)", () => {
  it("a NON-default recorded choice survives an unmount/remount with the same evidence", () => {
    // A usable base layout means the base's own default is "import-adapt" —
    // the author explicitly overriding it to "reseed-from-desktop" is the
    // choice that must survive, not merely happen to match the default.
    seedStart(PHONE_ONLY_JSON);
    const first = render(<TouchSeedSourceHost onComplete={() => undefined} onBack={() => undefined} />, { withStepNav: true });
    fireEvent.click(screen.getByTestId("seed-source-reseed"));
    fireEvent.click(screen.getByTestId("seed-source-confirm"));
    expect(recordedSeed()).toBe("reseed-from-desktop");
    first.unmount();

    render(<TouchSeedSourceHost onComplete={() => undefined} onBack={() => undefined} />, { withStepNav: true });
    expect(screen.getByTestId("seed-source-reseed").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("seed-source-import-adapt").getAttribute("aria-pressed")).toBe("false");
  });
});

// ---------------------------------------------------------------------------
// Narrow viewport (mobile adaptation, Phase 4): the choice cards
// stack full-width and the live OSK preview moves behind a "Show touch
// preview" trigger into a PreviewSheet — opening the sheet mounts the OSK
// (mocked here), closing it unmounts the OSK (unloading KeymanWeb).
// ---------------------------------------------------------------------------

describe("TouchSeedSourcePanel — narrow viewport preview sheet", () => {
  function setViewport(width: number, height: number): void {
    Object.defineProperty(window, "innerWidth", { value: width, configurable: true });
    Object.defineProperty(window, "innerHeight", { value: height, configurable: true });
    window.dispatchEvent(new Event("resize"));
  }

  function renderNarrow() {
    setViewport(390, 844);
    seedStart(PHONE_ONLY_JSON);
    render(<TouchSeedSourceHost onComplete={() => undefined} onBack={() => undefined} />, { withStepNav: true });
  }

  afterEach(() => {
    setViewport(1280, 800);
    vi.unstubAllGlobals();
  });

  beforeEach(() => {
    installRafStub();
  });

  it("shows the preview trigger and keeps the OSK unmounted until opened", () => {
    renderNarrow();

    expect(screen.getByTestId("seed-source-show-preview")).not.toBeNull();
    // Sheet closed → previewContent never mounted → no OSK iframe.
    expect(screen.queryByTestId("osk-frame")).toBeNull();
  });

  it("opening the sheet mounts the OSK; closing unmounts it", () => {
    renderNarrow();

    fireEvent.click(screen.getByTestId("seed-source-show-preview"));
    expect(screen.getByTestId("seed-source-preview-sheet")).not.toBeNull();
    expect(screen.getByTestId("osk-frame")).not.toBeNull();

    // Close via the sheet's close button. The exit animates first; the OSK
    // unmounts (unloading KeymanWeb) once the exit settles.
    fireEvent.click(screen.getByLabelText("Close preview"));
    expect(screen.queryByTestId("seed-source-preview-sheet")).not.toBeNull();
    expect(screen.queryByTestId("osk-frame")).not.toBeNull();
    act(() => {
      runFrames(300);
    });
    expect(screen.queryByTestId("seed-source-preview-sheet")).toBeNull();
    expect(screen.queryByTestId("osk-frame")).toBeNull();
  });

  it("desktop (1280px) keeps the inline preview and shows no trigger", () => {
    setViewport(1280, 800);
    seedStart(PHONE_ONLY_JSON);
    render(<TouchSeedSourceHost onComplete={() => undefined} onBack={() => undefined} />, { withStepNav: true });

    expect(screen.queryByTestId("seed-source-show-preview")).toBeNull();
    expect(screen.getByTestId("osk-frame")).not.toBeNull();
    expect(screen.queryByTestId("seed-source-preview-sheet")).toBeNull();
  });
});

// Derivation failure disposition (R4 advisory): import-adapt failure gets
// honest copy (shipped layout kept as-is, reseed still available), Confirm
// not gated, disposition recorded with the kept choice. Reseed failure
// records NO disposition -- that label means the shipped layout is carried
// unadapted, and reseed discards it.
describe("TouchSeedSourcePanel — derivation failure disposition", () => {
  it("shows kept-as-is copy and records seed-derivation-failed on confirm", () => {
    seedStart(PHONE_ONLY_JSON);
    const errorSpy = vi.spyOn(devLog, "error").mockImplementation(() => undefined);
    vi.mocked(deriveSeedLayout).mockImplementationOnce(() => {
      throw new TypeError("simulated derivation failure");
    });

    render(<TouchSeedSourceHost onComplete={() => undefined} onBack={() => undefined} />, {
      withStepNav: true,
    });

    const note = screen.getByTestId("seed-source-preview-error");
    expect(note.textContent).toContain("kept as-is");
    expect(note.textContent).toContain("Reseed from hardware layout");

    fireEvent.click(screen.getByTestId("seed-source-confirm"));
    expect(recordedSeed()).toBe("import-adapt");
    const recorded = getDecisionSnapshot()["touch-seed-source"];
    expect(recorded?.disposition).toBe("seed-derivation-failed");
    expect(recorded?.dispositionErrorClass).toBe("TypeError");
    errorSpy.mockRestore();
  });

  it("reseed failure: preview error copy, confirm not gated, NO disposition recorded", () => {
    seedStart(); // no shipped layout -> defaults to reseed-from-desktop
    const errorSpy = vi.spyOn(devLog, "error").mockImplementation(() => undefined);
    vi.mocked(deriveSeedLayout).mockImplementationOnce(() => {
      throw new TypeError("simulated derivation failure");
    });

    render(<TouchSeedSourceHost onComplete={() => undefined} onBack={() => undefined} />, {
      withStepNav: true,
    });

    const note = screen.getByTestId("seed-source-reseed-preview-error");
    expect(note.textContent).toContain("Could not derive a preview");
    expect(note.textContent).not.toContain("kept as-is");

    fireEvent.click(screen.getByTestId("seed-source-confirm"));
    expect(recordedSeed()).toBe("reseed-from-desktop");
    const recorded = getDecisionSnapshot()["touch-seed-source"];
    expect(recorded?.disposition).toBeUndefined();
    expect(recorded?.dispositionErrorClass).toBeUndefined();
    errorSpy.mockRestore();
  });
});
