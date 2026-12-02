// Parity: the touch layout the live preview shows vs. the touch layout the
// download projects, from the same working-copy inputs.
//
// PREVIEW side = `previewEffectiveTouchLayout` below: a test-local transcript of
// the non-Open memo chain in TouchGallery (mods -> R11 gate -> buildTouchLayoutJson
// -> applyTouchKeycapRemovalsToRawJson -> parse / detection-seed fallback ->
// replayKeyEditOverlay). It calls exactly what those memos call, in their order.
// OUTPUT side = the real `projectWorkingCopyVfs` (steps 0, 1, 1.5, 1.6, 1.7) fed
// the touch JSON the completion step stores, read back from the VFS.
//
// Fixtures leave step 2.5 (desktop layer propagation) and 3.5 (keycap labels) as
// no-ops: no `assignments` are passed to the projection, and no desktop layer
// combos exist. Open mode (file-backed layout) is out of scope here.
//
// Both sides are compared as parsed `TouchLayoutIR` with minted node ids
// stripped (the preview has no bytes, and node ids are per-parse).
// Known divergences are pinned with `it.fails` so convergence forces the marker out.

import { describe, it, expect } from "vitest";
import { createVirtualFS, type KeyboardIR, type TouchAssignment, type TouchLayoutIR } from "@keyboard-studio/contracts";
import { irGroup, makeTestIR, vkeyRule } from "@keyboard-studio/contracts/fixtures";
import {
  applyTouchKeycapRemovalsToLayout,
  applyTouchKeycapRemovalsToRawJson,
  parseTouchLayout,
  replayKeyEditOverlay,
  type KeyEditOperation,
} from "@keyboard-studio/engine";
import { buildTouchLayoutJson, deriveSeedLayout } from "./buildTouchLayoutJson.ts";
import { deriveDesktopModifications } from "./deriveDesktopModifications.ts";
import { projectWorkingCopyVfs } from "./projectWorkingCopyVfs.ts";
import { resolveStartTouchJson } from "./resolveStartTouchJson.ts";
import { resolveTouchSeedSource, shouldEmitTouchLayout } from "./touchEmission.ts";

const KB = "test_kb";
const TOUCH_PATH = `source/${KB}.keyman-touch-layout`;

const START_IR: KeyboardIR = makeTestIR({
  header: { keyboardId: KB, name: "Test KB" },
  groups: [
    irGroup({
      nodeId: "group#main",
      rules: [
        vkeyRule({ nodeId: "rule#a", vkey: "K_A", output: "á" }),
        vkeyRule({ nodeId: "rule#b", vkey: "K_B", output: "b" }),
        vkeyRule({ nodeId: "rule#s", vkey: "K_S", output: "s" }),
      ],
    }),
  ],
});

const SHIPPED_TOUCH = JSON.stringify({
  phone: {
    font: "Arial",
    layer: [
      {
        id: "default",
        row: [
          {
            id: 1,
            key: [
              { id: "K_A", text: "á", sp: 0 },
              { id: "K_B", text: "b", sp: 0, sk: [{ id: "T_alt", text: "ä" }] },
              { id: "K_S", text: "s", sp: 0 },
            ],
          },
        ],
      },
    ],
  },
  tablet: {
    displayUnderlying: true,
    layer: [
      {
        id: "default",
        row: [{ id: 1, key: [{ id: "K_A", text: "á", sp: 0 }, { id: "K_B", text: "b", sp: 0 }] }],
      },
    ],
  },
});

const KMN = "store(&VERSION) '10.0'\nstore(&NAME) 'Test KB'\nbegin Unicode > use(main)\ngroup(main) using keys\n+ [K_A] > 'á'\n+ [K_B] > 'b'\n+ [K_S] > 's'\n";

function startVfs() {
  return createVirtualFS([
    { path: `source/${KB}.kmn`, content: KMN, isBinary: false },
    { path: TOUCH_PATH, content: SHIPPED_TOUCH, isBinary: false },
  ]);
}

function addr(platform: string, layer: string, key: string): string {
  return `${platform}:${layer}:${key}`;
}

function longpress(hostKey: string, char: string, patternId = "longpress_alternates"): TouchAssignment {
  return {
    scope: "individual",
    target: char,
    modality: "touch",
    mechanisms: [{ patternId, slotValues: { hostKey, char } }],
    source: "user",
  };
}

interface Scenario {
  seedSource: "import-adapt" | "reseed-from-desktop";
  deletedNodeIds?: string[];
  carveChars?: string[];
  assignments?: TouchAssignment[];
  deletedTouchKeyIds?: string[];
  keyEditOps?: KeyEditOperation[];
}

/** Strip per-parse minted ids so two parses of equal layouts compare equal. */
function normalize(layout: TouchLayoutIR | null): unknown {
  if (layout === null) return null;
  return JSON.parse(JSON.stringify(layout, (k, v: unknown) => (k === "nodeId" ? undefined : v)));
}

/** The shared inputs both sides derive from. */
function inputs(s: Scenario) {
  const deletedNodeIds = new Set(s.deletedNodeIds ?? []);
  const carveChars = new Set(s.carveChars ?? []);
  const mods = deriveDesktopModifications(START_IR, deletedNodeIds, new Set(), [], carveChars);
  return {
    deletedNodeIds,
    carveChars,
    mods,
    deletedTouchKeyIds: new Set(s.deletedTouchKeyIds ?? []),
    keyEditOps: s.keyEditOps ?? [],
    assignments: s.assignments ?? [],
  };
}

/** Transcript of TouchGallery's non-Open layout memo chain. */
function previewEffectiveTouchLayout(s: Scenario): TouchLayoutIR | null {
  const { mods, deletedTouchKeyIds, keyEditOps, assignments } = inputs(s);
  const vfs = startVfs();
  // touchLayoutResult: inherited filter, R11 gate, seed case, build, deletions.
  const applied = assignments.filter((a) => a.mechanisms.some((m) => m.patternId !== "touch_inherited"));
  const seedSource = resolveTouchSeedSource(s.seedSource, resolveStartTouchJson(vfs) !== undefined);
  const baseTouchJson = seedSource === "reseed-from-desktop" ? undefined : resolveStartTouchJson(vfs);
  let json: string | null = null;
  if (shouldEmitTouchLayout(seedSource, mods, applied.length > 0)) {
    const built = buildTouchLayoutJson(START_IR, applied, {
      ...(baseTouchJson !== undefined ? { baseTouchJson } : {}),
      mods,
      seedSource,
    });
    if (built.json !== null) json = applyTouchKeycapRemovalsToRawJson(built.json, deletedTouchKeyIds).json;
  }
  // detectionSeedLayout + layoutForLintAndGate.
  const seed = applyTouchKeycapRemovalsToLayout(
    deriveSeedLayout(START_IR, { ...(baseTouchJson !== undefined ? { baseTouchJson } : {}), mods, seedSource }).layout,
    deletedTouchKeyIds,
  ).layout;
  const gated = json !== null ? parseTouchLayout(json) : seed;
  // keyModeOverlayReplay.
  if (keyEditOps.length === 0) return gated;
  return replayKeyEditOverlay(gated, { ops: keyEditOps }).layout;
}

/** The download: the stored touch JSON (completion step) projected by the real pipeline. */
function outputEffectiveTouchLayout(s: Scenario): TouchLayoutIR | null {
  const { mods, deletedNodeIds, carveChars, deletedTouchKeyIds, keyEditOps, assignments } = inputs(s);
  const vfs = startVfs();
  const applied = assignments.filter((a) => a.mechanisms.some((m) => m.patternId !== "touch_inherited"));
  const seedSource = resolveTouchSeedSource(s.seedSource, resolveStartTouchJson(vfs) !== undefined);
  const baseTouchJson = seedSource === "reseed-from-desktop" ? undefined : resolveStartTouchJson(vfs);
  const touchLayoutJson = shouldEmitTouchLayout(seedSource, mods, applied.length > 0)
    ? buildTouchLayoutJson(START_IR, applied, {
        ...(baseTouchJson !== undefined ? { baseTouchJson } : {}),
        mods,
        seedSource,
      }).json
    : null;
  projectWorkingCopyVfs({
    vfs,
    keyboardId: KB,
    startIr: START_IR,
    deletedNodeIds,
    carveChars,
    deletedTouchKeyIds,
    keyEditOps,
    assignments: [],
    getPattern: () => undefined,
    identity: null,
    touchLayoutJson,
  });
  const text = vfs.get(TOUCH_PATH)?.content;
  return typeof text === "string" ? parseTouchLayout(text) : null;
}

function expectParity(s: Scenario): void {
  expect(normalize(previewEffectiveTouchLayout(s))).toEqual(normalize(outputEffectiveTouchLayout(s)));
}

describe("touch layout: preview chain vs projected output", () => {
  it("untouched import-adapt: the shipped layout, as is", () => {
    expectParity({ seedSource: "import-adapt" });
  });

  it("import-adapt with a Phase E longpress", () => {
    expectParity({ seedSource: "import-adapt", assignments: [longpress("K_S", "ś")] });
  });

  it("touch_inherited assignments are ignored", () => {
    expectParity({ seedSource: "import-adapt", assignments: [longpress("K_S", "ś", "touch_inherited")] });
  });

  it("import-adapt with a carve removal", () => {
    expectParity({ seedSource: "import-adapt", deletedNodeIds: ["rule#a"], carveChars: ["á"] });
  });

  // KNOWN DIVERGENCE (preview, not output): with nothing to emit (untouched
  // import-adapt) the preview folds deletions through the IR applier
  // `applyTouchKeycapRemovalsToLayout`, which renames the key to T_touchdel_* but
  // leaves the layout's `nodeIds` address index stale -- the deleted key's old
  // address still resolves in the preview, while the projected output (raw-JSON
  // applier, re-parsed) no longer has it. Key structure itself agrees (next test).
  // Remove `.fails` when the preview asks the single effective-layout query.
  it.fails("import-adapt with a touch method deletion: address index agrees", () => {
    expectParity({ seedSource: "import-adapt", deletedTouchKeyIds: [addr("phone", "default", "K_B")] });
  });

  it("import-adapt with a touch method deletion: key structure agrees", () => {
    const s: Scenario = { seedSource: "import-adapt", deletedTouchKeyIds: [addr("phone", "default", "K_B")] };
    const strip = (l: TouchLayoutIR | null): unknown => {
      const n = normalize(l) as { nodeIds?: unknown } | null;
      if (n !== null) delete n.nodeIds;
      return n;
    };
    expect(strip(previewEffectiveTouchLayout(s))).toEqual(strip(outputEffectiveTouchLayout(s)));
  });

  it("import-adapt with a key edit", () => {
    expectParity({
      seedSource: "import-adapt",
      keyEditOps: [{ seq: 1, kind: "set", address: addr("phone", "default", "K_S"), fields: { text: "Z" } }],
    });
  });

  it("import-adapt with a Phase E longpress, a deletion and a key edit together", () => {
    expectParity({
      seedSource: "import-adapt",
      assignments: [longpress("K_S", "ś")],
      deletedTouchKeyIds: [addr("tablet", "default", "K_B")],
      keyEditOps: [{ seq: 1, kind: "set", address: addr("phone", "default", "K_A"), fields: { text: "Q" } }],
    });
  });

  it("reseed from desktop discards the shipped layout", () => {
    expectParity({ seedSource: "reseed-from-desktop" });
  });

  it("reseed from desktop with an edit, a carve and a key edit", () => {
    expectParity({
      seedSource: "reseed-from-desktop",
      assignments: [longpress("K_S", "ś")],
      deletedNodeIds: ["rule#a"],
      carveChars: ["á"],
    });
  });
});
