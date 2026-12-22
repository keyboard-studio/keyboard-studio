// Data tests for the effective touch layout query: the R11 emission matrix, the
// inherited filter, the reseed strip (R10) and the seed/gate fallbacks, with no
// component rendered.

import { describe, expect, it } from "vitest";
import { createVirtualFS, type TouchAssignment } from "@keyboard-studio/contracts";
import { makeTestIR } from "@keyboard-studio/contracts/fixtures";
import {
  deriveRawTouchSeed,
  deriveTouchEmission,
  effectiveTouchLayout,
  foldKeyEdits,
  gateTouchLayout,
  realTouchEdits,
  type TouchLayoutSource,
} from "./effectiveTouchLayout.ts";

const SHIPPED = JSON.stringify({
  tablet: { layer: [{ id: "default", row: [{ id: 1, key: [{ id: "K_A", text: "a" }] }] }] },
});
const IR = makeTestIR({ header: { keyboardId: "kb", name: "KB" } });
const NO_MODS = { removals: [], placements: [] };

function source(over: Partial<TouchLayoutSource> = {}, shipped: string | null = SHIPPED): TouchLayoutSource {
  return {
    startIr: IR,
    startVfs: createVirtualFS(
      shipped === null ? [] : [{ path: "source/kb.keyman-touch-layout", content: shipped, isBinary: false }],
    ),
    mods: NO_MODS,
    seedSource: "import-adapt",
    ...over,
  };
}

function longpress(patternId: string): TouchAssignment {
  return {
    scope: "individual",
    target: "á",
    modality: "touch",
    mechanisms: [{ patternId, slotValues: { hostKey: "K_A", char: "á" } }],
    source: "user",
  };
}

describe("deriveTouchEmission (R11 gate)", () => {
  it("emits nothing for import-adapt with no mods and no real edit", () => {
    expect(deriveTouchEmission(source(), []).json).toBeNull();
    expect(deriveTouchEmission(source(), realTouchEdits([longpress("touch_inherited")])).json).toBeNull();
  });

  it("emits for import-adapt with a real edit, onto the shipped layout", () => {
    const { json } = deriveTouchEmission(source(), [longpress("longpress_alternates")]);
    expect(Object.keys(JSON.parse(json!) as object)).toEqual(["tablet"]);
  });

  it("emits for import-adapt when the hardware-layout work has mods", () => {
    const mods = { removals: ["a"], placements: [] };
    expect(deriveTouchEmission(source({ mods }), []).json).not.toBeNull();
  });

  it("always emits on reseed, and discards the shipped layout (R10)", () => {
    const marked = SHIPPED.replace("K_A", "K_SHIPPED_ONLY");
    const { json } = deriveTouchEmission(source({ seedSource: "reseed-from-desktop" }, marked), []);
    expect(json).not.toBeNull();
    expect(json).not.toContain("K_SHIPPED_ONLY");
  });

  it("applies the Entity-5 default when no choice was stored", () => {
    expect(deriveTouchEmission(source({ seedSource: null }), []).json).toBeNull();
    expect(deriveTouchEmission(source({ seedSource: null }, null), []).json).not.toBeNull();
  });

  it("emits nothing before there is a starting IR", () => {
    expect(deriveTouchEmission(source({ startIr: null }), [longpress("longpress_alternates")])).toEqual({
      json: null,
      warnings: [],
    });
  });
});

describe("seed, gate and fold", () => {
  it("the seed is the shipped layout when nothing is emitted, and the gate falls back to it", () => {
    const seed = deriveRawTouchSeed(source());
    expect(seed?.platforms.map((p) => p.id)).toEqual(["tablet"]);
    expect(gateTouchLayout(null, seed)).toBe(seed);
    expect(gateTouchLayout("not json", seed)).toBe(seed);
  });

  it("an empty overlay leaves the layout as is, and a missing layout stays missing", () => {
    const seed = deriveRawTouchSeed(source())!;
    expect(foldKeyEdits(seed, { ops: [] })).toEqual({ layout: seed, orphaned: [] });
    expect(foldKeyEdits(null, { ops: [] })).toEqual({ layout: null, orphaned: [] });
  });

  it("reports a key edit whose address resolves to nothing as orphaned", () => {
    const eff = effectiveTouchLayout({
      source: source(),
      assignments: [],
      deletedTouchKeyIds: new Set(),
      keyEditOverlay: {
        ops: [{ seq: 1, kind: "set", address: "tablet:default:K_NOPE", fields: { text: "x" } }],
      },
    });
    expect(eff.orphaned).toHaveLength(1);
    expect(eff.emission.json).toBeNull();
  });
});
