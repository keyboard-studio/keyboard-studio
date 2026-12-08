// Regression for issue #2536 (Bafut from Cameroon QWERTY): accepting the
// em-dash's suggested touch location turned the en-dash and ellipsis chips
// green, although neither was approved nor placed.
//
// Root cause (proven with the real base keyboard): TouchGallery's signal (a)
// source, `touchBaseDirectSet`, switches wholesale on the FIRST real touch
// edit — from the frozen seed-touch covered set to `directTouchProducedSet`
// minus the session's own touch targets — and `directTouchProducedSet`
// unions in `desktopDirectProducedSet`, which for Cameroon QWERTY already
// contains – and … (RALT K_Q > —, SHIFT RALT K_Q > –, RALT K_Z > …). The
// first touch accept therefore exposed every desktop-produced-but-
// touch-unplaced character as covered.
//
// The fix reads signal (a) from touch-layout coverage only
// (`liveTouchCoveredSet`): a desktop-mirrored character stays covered
// because the mods replay bakes it into the layout itself, while a
// desktop-produced-but-touch-unplaced character correctly stays red.
//
// The test renders the real gallery against the real vendored Cameroon
// fixtures — the .kmn (desktop rules) and the shipped .keyman-touch-layout
// (which covers none of the three) — and asserts the strip badges before
// and after a touch assignment for the em-dash alone.

import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { cleanup, screen, act, waitFor, within } from "@testing-library/react";
import { render } from "../../test/renderWithI18n.tsx";
import { TouchGallery } from "./TouchGallery.tsx";
import { useWorkingCopyStore } from "../../stores/workingCopyStore.ts";
import { useDecisionStore } from "../../stores/decisionStore.ts";
import type { MechanismAssignment } from "@keyboard-studio/contracts";
import { createVirtualFS } from "@keyboard-studio/contracts";
import { makeStartKeyboard } from "@keyboard-studio/contracts/fixtures";
import { parseKmn } from "@keyboard-studio/engine";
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

installTouchGalleryHooks();

const __dir = dirname(fileURLToPath(import.meta.url));
const KMN_PATH = resolve(__dir, "../../lib/__fixtures__/sil_cameroon_qwerty.kmn");
const TOUCH_LAYOUT_PATH = resolve(
  __dir,
  "../../lib/__fixtures__/sil_cameroon_qwerty.keyman-touch-layout",
);

const EM_DASH = "—";
const EN_DASH = "–";
const ELLIPSIS = "…";

/** Seed the real Cameroon QWERTY base (shipped touch layout, import-adapt). */
function seedCameroon() {
  const kmn = readFileSync(KMN_PATH, "utf-8");
  const touchJson = readFileSync(TOUCH_LAYOUT_PATH, "utf-8");
  const vfs = createVirtualFS([
    { path: "source/sil_cameroon_qwerty.kmn", content: kmn, isBinary: false },
    {
      path: "source/sil_cameroon_qwerty.keyman-touch-layout",
      content: touchJson,
      isBinary: false,
    },
  ]);
  const ir = parseKmn(kmn, "sil_cameroon_qwerty").ir;
  const cameroon = makeStartKeyboard({
    id: "sil_cameroon_qwerty",
    path: "release/sil/sil_cameroon_qwerty",
    script: "Latn",
    targets: ["windows", "macosx", "linux", "web"],
    displayName: "SIL Cameroon QWERTY",
    version: "1.0",
    sourceUrl:
      "https://github.com/keymanapp/keyboards/tree/master/release/sil/sil_cameroon_qwerty",
  });
  useWorkingCopyStore.getState().instantiateFromStart(cameroon, { vfs, ir });
  // Place Letters is no longer the default view (Manage Layout is) — open
  // on it as an author would by its tab; same precedent as the harness
  // seedStore's setTouchEditorMode("character").
  useWorkingCopyStore.getState().setTouchEditorMode("character");
  useWorkingCopyStore.getState().recordPhase({
    phase: "B",
    answers: [],
    confirmedInventory: [EM_DASH, EN_DASH, ELLIPSIS],
  });
  useWorkingCopyStore.getState().markGalleryIntroSeen("touch");
  // spec 035 R11 — see harness seedStore: pin the explicit import-adapt
  // choice so the shipped layout is the seed (not a reseed-from-desktop
  // derivation, which would place the desktop-produced dashes itself).
  useDecisionStore.getState().record({
    id: "touch-seed-source",
    value: "import-adapt",
    provenance: "asked",
    step: "touch_seed_source",
  });
}

function badgeFor(hex: string): string | null {
  const strip = screen.getByTestId("char-scroll-strip");
  return within(strip).getByTestId(`char-scroll-badge-${hex}`).textContent;
}

describe("TouchGallery — #2536 accepting one suggestion must not green unapproved characters", () => {
  it("accepting the em-dash's touch location leaves the en-dash and ellipsis badges at 0", async () => {
    seedCameroon();
    await act(async () => {
      render(<TouchGallery onComplete={vi.fn()} onBack={vi.fn()} />, { withStepNav: true });
    });

    // Entry: the shipped touch layout covers none of the three, so all
    // three badges are red — the frozen seed branch agrees with the
    // touch-layout truth (the desktop keyboard produces all three, but
    // the touch gallery must not count desktop production as touch
    // coverage).
    expect(badgeFor("2014")).toBe("0");
    expect(badgeFor("2013")).toBe("0");
    expect(badgeFor("2026")).toBe("0");

    // The em-dash's suggested location, accepted: a longpress on K_HYPHEN
    // — the same assignment the suggestion flow records. Seeded via the
    // persisted draft, the precedent the compose-marker suite uses for
    // "an assignment exists" state; a fresh mount rehydrates from it.
    const emDashAssignment: MechanismAssignment = {
      scope: "individual",
      target: EM_DASH,
      modality: "touch",
      mechanisms: [
        {
          patternId: "longpress_alternates",
          slotValues: { hostKey: "K_HYPHEN", char: EM_DASH, layer: "default" },
        },
      ],
      source: "user",
    };
    cleanup();
    useWorkingCopyStore.getState().setTouchDraft({
      charTouchEntries: [[EM_DASH, emDashAssignment]],
      suggestionResolvedChars: [EM_DASH],
    });
    await act(async () => {
      render(<TouchGallery onComplete={vi.fn()} onBack={vi.fn()} />, { withStepNav: true });
    });

    // The em-dash alone goes green; the en-dash and ellipsis stay red —
    // no assignment targets them and the touch layout does not cover them,
    // even though the desktop keyboard produces both. Before the fix this
    // failed with both at "1" (the desktop-produced union in signal (a)).
    await waitFor(() => {
      expect(badgeFor("2014")).toBe("1");
    });
    expect(badgeFor("2013")).toBe("0");
    expect(badgeFor("2026")).toBe("0");
  });
});
