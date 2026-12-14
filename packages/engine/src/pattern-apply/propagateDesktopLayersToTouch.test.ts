// Tests for propagateDesktopLayersToTouch — surfaces arbitrary desktop
// modifier-combo layers (generalized S-08) onto a shipped
// `.keyman-touch-layout`.

import { describe, it, expect, beforeAll } from "vitest";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { propagateDesktopLayersToTouch } from "./propagateDesktopLayersToTouch.js";
import { applyAssignments } from "./applyAssignments.js";
import { loadPatterns, getById } from "../pattern-library/index.js";
import { parse as parseKmn, conformTouchLayoutToKeymanSchema } from "../codec/index.js";
import type { KeyboardIR, IRGroup, IRRule, MechanismAssignment } from "@keyboard-studio/contracts";
import { irGroup, makeTestIR, vkeyRule } from "@keyboard-studio/contracts/fixtures";

// ---------------------------------------------------------------------------
// Fixture helpers
// ---------------------------------------------------------------------------

let _nodeSeq = 0;
function freshId(prefix: string): string {
  return `${prefix}:${++_nodeSeq}`;
}

function makeMinimalIR(groups: IRGroup[]): KeyboardIR {
  return makeTestIR(groups, [], [], { header: { keyboardId: "test_kb", name: "Test KB" } });
}

function makeRule(vkey: string, modifiers: string[], output: string): IRRule {
  return vkeyRule({ nodeId: freshId("rule"), vkey, modifiers, output });
}

function makeGroup(rules: IRRule[]): IRGroup {
  return irGroup({ nodeId: freshId("group"), rules });
}

function makeAltgrAssignment(target: string, keySpec: string): MechanismAssignment {
  return {
    scope: "individual",
    target,
    modality: "physical",
    mechanisms: [
      { patternId: "modifier_as_layer_switch", slotValues: { altgrKeyList: keySpec } },
    ],
  };
}

/** A minimal default-layer-only phone platform, one row, one key. */
function makeDefaultOnlyTouchJson(): string {
  return JSON.stringify({
    phone: {
      layer: [
        {
          id: "default",
          row: [
            {
              id: 1,
              key: [
                { id: "K_A", text: "a" },
                { id: "K_NUMLOCK", text: "*123*", nextlayer: "numeric" },
              ],
            },
          ],
        },
        { id: "numeric", row: [{ id: 1, key: [{ id: "K_1", text: "1" }] }] },
      ],
    },
  });
}

// ---------------------------------------------------------------------------
// Synthesizing a missing layer
// ---------------------------------------------------------------------------

describe("propagateDesktopLayersToTouch — synthesizing a missing layer", () => {
  it("clones the default layer's geometry for a combo already used in the IR", () => {
    const ir = makeMinimalIR([makeGroup([makeRule("K_A", ["CTRL"], "x")])]);
    const rawJson = makeDefaultOnlyTouchJson();

    const { json, warnings } = propagateDesktopLayersToTouch(rawJson, ir, []);
    const data = JSON.parse(json);

    const ctrlLayer = data.phone.layer.find((l: { id: string }) => l.id === "ctrl");
    expect(ctrlLayer).toBeDefined();
    expect(ctrlLayer.row).toHaveLength(1);
    // K_A gets the combo's output.
    expect(ctrlLayer.row[0].key[0].id).toBe("K_A");
    expect(ctrlLayer.row[0].key[0].text).toBe("x");
    // Working copy keeps `output` for the studio key-grid UI (per-layer disambiguator);
    // conformTouchLayoutToKeymanSchema strips it on the output projection (KM04000).
    expect(ctrlLayer.row[0].key[0]).toHaveProperty("output", "x");
    // K_NUMLOCK had no CTRL-combo output — blank text, and its nextlayer is
    // repointed to "default" (the synthesized layer's way back).
    expect(ctrlLayer.row[0].key[1].id).toBe("K_NUMLOCK");
    expect(ctrlLayer.row[0].key[1].text).toBe("");
    expect(ctrlLayer.row[0].key[1].nextlayer).toBe("default");
    expect(warnings).toHaveLength(0);
  });

  it("strips sk/flick/multitap from cloned keys", () => {
    const ir = makeMinimalIR([makeGroup([makeRule("K_A", ["ALT"], "y")])]);
    const rawJson = JSON.stringify({
      phone: {
        layer: [
          {
            id: "default",
            row: [
              {
                id: 1,
                key: [{ id: "K_A", text: "a", sk: [{ id: "U_00E2", text: "â" }] }],
              },
            ],
          },
        ],
      },
    });

    const { json } = propagateDesktopLayersToTouch(rawJson, ir, []);
    const data = JSON.parse(json);
    const altLayer = data.phone.layer.find((l: { id: string }) => l.id === "alt");
    expect(altLayer.row[0].key[0].sk).toBeUndefined();
  });

  it("adds a reachable longpress switch key on an anchor key when none exists", () => {
    const ir = makeMinimalIR([makeGroup([makeRule("K_A", ["CTRL"], "x")])]);
    const rawJson = makeDefaultOnlyTouchJson();

    const { json } = propagateDesktopLayersToTouch(rawJson, ir, []);
    const data = JSON.parse(json);

    const defaultLayer = data.phone.layer.find((l: { id: string }) => l.id === "default");
    const numlockKey = defaultLayer.row[0].key.find((k: { id: string }) => k.id === "K_NUMLOCK");
    // Primary function untouched.
    expect(numlockKey.nextlayer).toBe("numeric");
    expect(numlockKey.text).toBe("*123*");
    // A longpress sub-key added for the new layer.
    expect(numlockKey.sk).toEqual([
      expect.objectContaining({ nextlayer: "ctrl" }),
    ]);
  });

  it("skips adding a switch key when one already exists anywhere in the platform", () => {
    const ir = makeMinimalIR([makeGroup([makeRule("K_A", ["CTRL"], "x")])]);
    const rawJson = JSON.stringify({
      phone: {
        layer: [
          {
            id: "default",
            row: [
              {
                id: 1,
                key: [
                  { id: "K_A", text: "a" },
                  { id: "K_LOPT", text: "*Menu*", sk: [{ id: "T_existing", nextlayer: "ctrl" }] },
                ],
              },
            ],
          },
        ],
      },
    });

    const { json } = propagateDesktopLayersToTouch(rawJson, ir, []);
    const data = JSON.parse(json);
    const lopt = data.phone.layer[0].row[0].key.find((k: { id: string }) => k.id === "K_LOPT");
    // Still exactly the one pre-existing sk entry — nothing appended.
    expect(lopt.sk).toEqual([{ id: "T_existing", nextlayer: "ctrl" }]);
  });

  it("warns when no anchor key is available and leaves the layer unreachable but valid", () => {
    const ir = makeMinimalIR([makeGroup([makeRule("K_A", ["CTRL"], "x")])]);
    const rawJson = JSON.stringify({
      phone: {
        layer: [{ id: "default", row: [{ id: 1, key: [{ id: "K_A", text: "a" }] }] }],
      },
    });

    const { json, warnings } = propagateDesktopLayersToTouch(rawJson, ir, []);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("unreachable");
    const data = JSON.parse(json);
    expect(data.phone.layer.find((l: { id: string }) => l.id === "ctrl")).toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// Editing an existing layer
// ---------------------------------------------------------------------------

describe("propagateDesktopLayersToTouch — editing an existing layer", () => {
  it("only updates text on keys the combo defines — never restructures", () => {
    const ir = makeMinimalIR([
      makeGroup([makeRule("K_A", ["RALT"], "new-a"), makeRule("K_B", ["RALT"], "new-b")]),
    ]);
    const rawJson = JSON.stringify({
      phone: {
        layer: [
          { id: "default", row: [{ id: 1, key: [{ id: "K_A", text: "a" }] }] },
          {
            id: "rightalt",
            row: [
              {
                id: 1,
                key: [
                  { id: "K_A", text: "old-a", customField: "keep-me" },
                  { id: "K_UNRELATED", text: "untouched" },
                ],
              },
            ],
          },
        ],
      },
    });

    const { json, warnings } = propagateDesktopLayersToTouch(rawJson, ir, []);
    const data = JSON.parse(json);
    const layer = data.phone.layer.find((l: { id: string }) => l.id === "rightalt");

    expect(layer.row).toHaveLength(1); // no rows added/removed
    expect(layer.row[0].key).toHaveLength(2); // no keys added/removed
    expect(layer.row[0].key[0].text).toBe("new-a");
    expect(layer.row[0].key[0]).toHaveProperty("output", "new-a");
    expect(layer.row[0].key[0].customField).toBe("keep-me"); // unknown field preserved
    expect(layer.row[0].key[1].text).toBe("untouched"); // K_B not present in this layer — no-op
    expect(warnings).toHaveLength(0);
  });

  it("preserves unknown top-level and layer fields verbatim", () => {
    const ir = makeMinimalIR([makeGroup([makeRule("K_A", ["SHIFT"], "A")])]);
    const rawJson = JSON.stringify({
      _comment: "hand-authored layout",
      phone: {
        defaultHint: "dot",
        layer: [
          { id: "default", row: [{ id: 1, key: [{ id: "K_A", text: "a" }] }] },
          { id: "shift", customLayerField: 42, row: [{ id: 1, key: [{ id: "K_A", text: "old" }] }] },
        ],
      },
    });

    const { json } = propagateDesktopLayersToTouch(rawJson, ir, []);
    const data = JSON.parse(json);
    expect(data._comment).toBe("hand-authored layout");
    expect(data.phone.defaultHint).toBe("dot");
    const shiftLayer = data.phone.layer.find((l: { id: string }) => l.id === "shift");
    expect(shiftLayer.customLayerField).toBe(42);
    expect(shiftLayer.row[0].key[0].text).toBe("A");
  });
});

// ---------------------------------------------------------------------------
// Combo sourcing: union of IR + assignments
// ---------------------------------------------------------------------------

describe("propagateDesktopLayersToTouch — combo sourcing", () => {
  it("picks up a combo referenced only by a modifier_as_layer_switch assignment (not yet in the IR)", () => {
    const ir = makeMinimalIR([]); // no rules at all yet
    const rawJson = makeDefaultOnlyTouchJson();
    const assignments = [makeAltgrAssignment("Q", "[CTRL K_A]")];

    const { json } = propagateDesktopLayersToTouch(rawJson, ir, assignments);
    const data = JSON.parse(json);
    expect(data.phone.layer.find((l: { id: string }) => l.id === "ctrl")).toBeDefined();
  });

  it("synthesizes a touch layer for a combo containing CAPS — CAPS is a genuine navigable touch layer, not desktop-only", () => {
    const ir = makeMinimalIR([]);
    const rawJson = makeDefaultOnlyTouchJson();
    const assignments = [makeAltgrAssignment("Q", "[CAPS CTRL K_A]")];

    const { json, warnings } = propagateDesktopLayersToTouch(rawJson, ir, assignments);
    const data = JSON.parse(json);
    // canonicalizeCombo(["CAPS","CTRL"]) -> ["CTRL","CAPS"]; touch-layer-id
    // precedence order joins them as "ctrl-caps".
    const capsLayer = data.phone.layer.find((l: { id: string }) => l.id === "ctrl-caps");
    expect(capsLayer).toBeDefined();
    expect(data.phone.layer).toHaveLength(3); // default + numeric + ctrl-caps
    expect(warnings).toHaveLength(0);
  });

  it("skips the literal 'desktop' platform key", () => {
    const ir = makeMinimalIR([makeGroup([makeRule("K_A", ["CTRL"], "x")])]);
    const rawJson = JSON.stringify({
      desktop: { layer: [{ id: "default", row: [{ id: 1, key: [{ id: "K_A", text: "a" }] }] }] },
      phone: { layer: [{ id: "default", row: [{ id: 1, key: [{ id: "K_A", text: "a" }] }] }] },
    });

    const { json } = propagateDesktopLayersToTouch(rawJson, ir, []);
    const data = JSON.parse(json);
    expect(data.desktop.layer).toHaveLength(1); // untouched — no "ctrl" layer added
    expect(data.phone.layer.find((l: { id: string }) => l.id === "ctrl")).toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// Idempotency
// ---------------------------------------------------------------------------

describe("propagateDesktopLayersToTouch — idempotency", () => {
  it("produces no further changes on a second run with the same inputs", () => {
    const ir = makeMinimalIR([makeGroup([makeRule("K_A", ["CTRL"], "x")])]);
    const rawJson = makeDefaultOnlyTouchJson();

    const first = propagateDesktopLayersToTouch(rawJson, ir, []);
    const second = propagateDesktopLayersToTouch(first.json, ir, []);

    expect(second.json).toBe(first.json);
    expect(second.warnings).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// P0 regression — the REAL production S-08 pattern's store-indirection shape
// (`store(altgrKeys)` / `store(altgrOutput)` + `any()`/`index()`, as opposed
// to one `[MODS VKEY] > 'char'` rule per key). buildComboKeyMap must resolve
// this shape or the synthesized touch layer ships with blank keycaps.
// ---------------------------------------------------------------------------

const REAL_CONTENT_DIR = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../../content/patterns",
);

describe("propagateDesktopLayersToTouch — real S-08 pattern (any/index store indirection)", () => {
  beforeAll(async () => {
    await loadPatterns(REAL_CONTENT_DIR);
  });

  it("surfaces real key text (not blank) for a SHIFT+RALT combo authored via the production pattern", () => {
    const pattern = getById("modifier_as_layer_switch");
    expect(pattern).toBeDefined();

    const baseKmn =
      "store(&VERSION) '10.0'\n" +
      "store(&NAME) 'Test'\n" +
      "store(&TARGETS) 'any'\n" +
      "begin Unicode > use(main)\n" +
      "\n" +
      "group(main) using keys\n" +
      "\n" +
      "+ [K_E] > 'e'\n";

    const assignment: MechanismAssignment = {
      scope: "individual",
      target: "é",
      modality: "physical",
      mechanisms: [
        {
          patternId: "modifier_as_layer_switch",
          strategyId: "S-08",
          slotValues: { altgrKeyList: "[SHIFT RALT K_E]", altgrOutputList: "é" },
        },
      ],
      source: "user",
    };

    const { kmn, warnings } = applyAssignments(
      [assignment],
      (id) => (id === pattern!.id ? pattern : undefined),
      baseKmn,
    );
    expect(warnings).toEqual([]);

    const { ir } = parseKmn(kmn, "test_kb");

    const rawTouchJson = JSON.stringify({
      phone: {
        layer: [
          {
            id: "default",
            row: [{ id: 1, key: [{ id: "K_E", text: "e" }, { id: "K_LOPT", text: "*Menu*" }] }],
          },
        ],
      },
    });

    const { json } = propagateDesktopLayersToTouch(rawTouchJson, ir, [assignment]);
    const data = JSON.parse(json);

    const layer = data.phone.layer.find((l: { id: string }) => l.id === "rightalt-shift");
    expect(layer).toBeDefined();
    const eKey = layer.row[0].key.find((k: { id: string }) => k.id === "K_E");
    expect(eKey.text).toBe("é");
    expect(eKey).toHaveProperty("output", "é");
  });
});

// ---------------------------------------------------------------------------
// Legacy-alias regression — a `.keyman-touch-layout` produced by a PRE-rename
// build of scaffoldTouchLayout.ts (e.g. an in-progress working copy / draft
// persisted before this migration) that still carries the RALT-only layer
// under the old id "altgr" rather than "rightalt" (comboToTouchLayerId's id
// for the same combo). scaffoldTouchLayout.ts's Case A now emits the canonical
// "rightalt" id directly — see its rename fixing the reseed-from-desktop
// touch-apply mismatch — so this scenario can no longer arise from a *fresh*
// scaffold. No shipped corpus keyboard has ever used "altgr", so
// LEGACY_TOUCH_LAYER_ID_ALIASES exists purely to keep loading those pre-fix
// Studio-generated drafts. Propagation must still patch that existing "altgr"
// layer rather than synthesizing a duplicate "rightalt" one.
// ---------------------------------------------------------------------------

/** A minimal phone platform with a legacy "altgr" layer, as a pre-rename
 *  Studio-generated draft would carry (no shipped keyboard uses this id). */
function makeLegacyAltgrTouchJson(): string {
  return JSON.stringify({
    phone: {
      layer: [
        {
          id: "default",
          row: [
            {
              id: 1,
              key: [
                { id: "K_Q", text: "q" },
                { id: "K_NUMLOCK", text: "*123*", nextlayer: "numeric" },
              ],
            },
          ],
        },
        {
          id: "altgr",
          row: [{ id: 1, key: [{ id: "K_Q", text: "1" }, { id: "K_E", text: "" }] }],
        },
        { id: "numeric", row: [{ id: 1, key: [{ id: "K_1", text: "1" }] }] },
      ],
    },
  });
}

describe("propagateDesktopLayersToTouch — legacy 'altgr' layer-id alias (pre-rename Studio-generated draft)", () => {
  it("patches a pre-fix draft's 'altgr' layer, no duplicate 'rightalt' layer", () => {
    const rawTouchJson = makeLegacyAltgrTouchJson();

    // The author assigns a second RALT key via the mechanism gallery — the
    // freshly re-parsed/updated IR carries both RALT rules.
    const updatedIr = makeMinimalIR([
      makeGroup([
        makeRule("K_Q", ["RALT"], "1"),
        makeRule("K_Q", [], "q"),
        makeRule("K_E", ["RALT"], "é"),
        makeRule("K_E", [], "e"),
      ]),
    ]);

    const { json } = propagateDesktopLayersToTouch(rawTouchJson, updatedIr, []);
    const data = JSON.parse(json);

    const altLayers = data.phone.layer.filter(
      (l: { id: string }) => l.id === "altgr" || l.id === "rightalt",
    );
    expect(altLayers).toHaveLength(1);
    expect(altLayers[0].id).toBe("altgr");

    const eKey = altLayers[0].row
      .flatMap((r: { key: { id: string }[] }) => r.key)
      .find((k: { id: string }) => k.id === "K_E");
    expect(eKey).toBeDefined();
    expect(eKey.text).toBe("é");
    expect(eKey).toHaveProperty("output", "é");
  });
});

// ---------------------------------------------------------------------------
// Keyman schema conformance (KM04000)
// ---------------------------------------------------------------------------

describe("propagateDesktopLayersToTouch — Keyman touch-layout schema", () => {
  it("keeps working-copy output for the key-grid UI; conform strips it for Keyman Developer", () => {
    // The sil_bafut shape: an existing `shift` layer is patched, and the
    // `rightalt` / `rightalt-shift` layers are synthesized from `default`.
    const ir = makeMinimalIR([
      makeGroup([
        makeRule("K_Q", ["SHIFT"], "Q"),
        makeRule("K_Q", ["RALT"], "ɛ"),
        makeRule("K_Q", ["RALT", "SHIFT"], "Ɛ"),
      ]),
    ]);
    const rawJson = JSON.stringify({
      tablet: {
        layer: [
          {
            id: "default",
            row: [
              {
                id: 1,
                key: [
                  { id: "K_Q", text: "q", pad: 55 },
                  { id: "K_SHIFT", text: "*Shift*", sp: 1, nextlayer: "shift" },
                ],
              },
            ],
          },
          {
            id: "shift",
            row: [{ id: 1, key: [{ id: "K_Q", text: "Q", pad: 55, nextlayer: "default" }] }],
          },
        ],
      },
    });

    const { json } = propagateDesktopLayersToTouch(rawJson, ir, []);
    const layerIds = JSON.parse(json).tablet.layer.map((l: { id: string }) => l.id);
    expect(layerIds).toEqual(expect.arrayContaining(["shift", "rightalt", "rightalt-shift"]));
    // Working copy carries output for the studio UI; the output projection strips it (KM04000).
    const conformed = conformTouchLayoutToKeymanSchema(json);
    expect(conformed.removed.filter((r) => r.endsWith(".output")).length).toBeGreaterThan(0);
    expect(conformed.removed.every((r) => r.endsWith(".output"))).toBe(true);
  });

  it("keeps per-layer output distinct so the key-grid UI does not show the union on every cell", () => {
    // Regression for km-qc #1873: without `output`, keyGridViewModel's
    // producedChars falls back to producedByKeyId's union across ALL layers,
    // showing q/Q/ɛ/Ɛ on every K_Q cell of a modifier_as_layer_switch keyboard.
    const ir = makeMinimalIR([
      makeGroup([
        makeRule("K_Q", [], "q"),
        makeRule("K_Q", ["SHIFT"], "Q"),
        makeRule("K_Q", ["RALT"], "ɛ"),
        makeRule("K_Q", ["RALT", "SHIFT"], "Ɛ"),
      ]),
    ]);
    const rawJson = JSON.stringify({
      phone: {
        layer: [
          { id: "default", row: [{ id: 1, key: [{ id: "K_Q", text: "q" }] }] },
          { id: "shift", row: [{ id: 1, key: [{ id: "K_Q", text: "old" }] }] },
        ],
      },
    });

    const { json } = propagateDesktopLayersToTouch(rawJson, ir, []);
    const data = JSON.parse(json);
    const byId = new Map(data.phone.layer.map((l: { id: string }) => [l.id, l]));
    const qOf = (layerId: string) =>
      byId.get(layerId).row[0].key.find((k: { id: string }) => k.id === "K_Q");

    expect(qOf("shift").output).toBe("Q");
    expect(qOf("rightalt").output).toBe("ɛ");
    expect(qOf("rightalt-shift").output).toBe("Ɛ");
  });
});

// ---------------------------------------------------------------------------
// Spec 104 FR-021 (T018) — combo propagation addresses keys through the
// resolver: cloned layers preserve the ids + productions of T_/U_ keys the
// combo does not redefine, and the BARE combo (where T_ bare rules live)
// is part of the propagation set, patching the default layer.
// ---------------------------------------------------------------------------

interface ParsedKey { id: string; text?: string; output?: string }
interface ParsedLayer { id: string; row: Array<{ key: ParsedKey[] }> }

function layersOf(json: string, platform = "phone"): ParsedLayer[] {
  const parsed = JSON.parse(json) as Record<string, { layer: ParsedLayer[] }>;
  return parsed[platform]!.layer;
}

function keysOf(json: string, layerId: string, platform = "phone"): ParsedKey[] {
  return layersOf(json, platform)
    .find((l) => l.id === layerId)!
    .row.flatMap((r) => r.key);
}

function layoutWithDefaultKeys(keys: ParsedKey[]): string {
  return JSON.stringify({
    phone: {
      layer: [
        { id: "default", row: [{ id: 1, key: keys }] },
      ],
    },
  });
}

describe("propagateDesktopLayersToTouch — spec 104 T018 resolver-addressed clones", () => {
  it("a cloned combo layer preserves a U_ key's decoded production instead of blanking it", () => {
    const ir = makeMinimalIR([makeGroup([makeRule("K_Q", ["RALT"], "œ")])]);
    const raw = layoutWithDefaultKeys([
      { id: "K_Q", text: "q" },
      { id: "K_W", text: "w" },
      { id: "U_20AC", text: "€" },
      { id: "K_LOPT", text: "*opt*" },
    ]);

    const { json } = propagateDesktopLayersToTouch(raw, ir, []);
    const ralt = keysOf(json, "rightalt");

    expect(ralt.find((k) => k.id === "K_Q")?.text).toBe("œ");
    // U_ decodes in every state: the clone keeps its production.
    expect(ralt.find((k) => k.id === "U_20AC")?.text).toBe("€");
    expect(ralt.find((k) => k.id === "U_20AC")?.output).toBe("€");
    // A K_ key the combo does not redefine keeps the legacy blank (no
    // fallback exists in the RALT state to preserve).
    expect(ralt.find((k) => k.id === "K_W")?.text).toBe("");
  });

  it("a cloned combo layer preserves a T_ key whose combo-state production is a deadkey (invisible to the char key map)", () => {
    const deadkeyRule: IRRule = {
      nodeId: freshId("rule"),
      context: [{ kind: "vkey", name: "T_DK", modifiers: ["RALT"] }],
      output: [{ kind: "deadkey", id: 1 }],
    };
    const ir = makeMinimalIR([
      makeGroup([makeRule("K_Q", ["RALT"], "œ"), deadkeyRule]),
    ]);
    const raw = layoutWithDefaultKeys([
      { id: "K_Q", text: "q" },
      { id: "T_DK", text: "´" },
      { id: "K_LOPT", text: "*opt*" },
    ]);

    const { json } = propagateDesktopLayersToTouch(raw, ir, []);
    const ralt = keysOf(json, "rightalt");
    // The key map has no character for T_DK (its production is a deadkey),
    // but the resolver credits it with a production in this state — the
    // clone must not blank a producing key.
    expect(ralt.find((k) => k.id === "T_DK")?.text).toBe("´");
  });

  it("a cloned combo layer still blanks a T_ key with NO production in the combo state (bare rule only)", () => {
    const ir = makeMinimalIR([
      makeGroup([makeRule("K_Q", ["RALT"], "œ"), makeRule("T_0300", [], "̀")]),
    ]);
    const raw = layoutWithDefaultKeys([
      { id: "K_Q", text: "q" },
      { id: "T_0300", text: "◌̀" },
      { id: "K_LOPT", text: "*opt*" },
    ]);

    const { json } = propagateDesktopLayersToTouch(raw, ir, []);
    const ralt = keysOf(json, "rightalt");
    // Bare rules do not fire under RALT and T_ has no fallback: none.
    expect(ralt.find((k) => k.id === "T_0300")?.text).toBe("");
  });

  it("the bare combo patches the default layer: a ruled T_ key gains its rule production as output, keycap preserved", () => {
    const ir = makeMinimalIR([
      makeGroup([
        makeRule("K_Q", [], "q"),
        makeRule("K_Q", ["RALT"], "œ"),
        makeRule("T_0300", [], "̀"),
      ]),
    ]);
    const raw = layoutWithDefaultKeys([
      { id: "K_Q", text: "q" },
      { id: "T_0300", text: "◌̀" },
      { id: "K_LOPT", text: "*opt*" },
    ]);

    const { json } = propagateDesktopLayersToTouch(raw, ir, []);
    const def = keysOf(json, "default");
    // The bare rules' productions surface as the working-copy output...
    expect(def.find((k) => k.id === "T_0300")?.output).toBe("̀");
    expect(def.find((k) => k.id === "K_Q")?.output).toBe("q");
    // ...without re-keycapping the author's shipped default layer.
    expect(def.find((k) => k.id === "T_0300")?.text).toBe("◌̀");
    expect(def.find((k) => k.id === "K_Q")?.text).toBe("q");
  });
});

// ---------------------------------------------------------------------------
// Id-less spacer keys (sp:"10", no id — legal Keyman): combo propagation
// must never materialize an id onto a spacer (R9) — neither the bare-combo
// patch of the default layer nor the synthesized combo clone.
// ---------------------------------------------------------------------------

describe("propagateDesktopLayersToTouch — id-less spacer keys", () => {
  it("leaves the spacer verbatim on default and id-less in the cloned combo layer", () => {
    const ir = makeMinimalIR([makeGroup([makeRule("K_A", ["CTRL"], "x")])]);
    const rawJson = JSON.stringify({
      phone: {
        layer: [
          {
            id: "default",
            row: [
              {
                id: 1,
                key: [
                  { id: "K_A", text: "a" },
                  { sp: "10", width: "50" },
                  { id: "K_LOPT", text: "*opt*" },
                ],
              },
            ],
          },
        ],
      },
    });

    const { json, warnings } = propagateDesktopLayersToTouch(rawJson, ir, []);
    const data = JSON.parse(json);
    const layerKeys = (layerId: string) =>
      data.phone.layer.find((l: { id: string }) => l.id === layerId).row[0].key;

    // Default layer: byte-for-byte the shipped spacer, no id materialized.
    expect(layerKeys("default")[1]).toEqual({ sp: "10", width: "50" });
    expect("id" in layerKeys("default")[1]).toBe(false);
    // Cloned combo layer: geometry preserved, still id-less (the clone
    // blanks `text` like any key the combo does not redefine).
    expect(layerKeys("ctrl")[1]).toEqual({ sp: "10", width: "50", text: "" });
    expect("id" in layerKeys("ctrl")[1]).toBe(false);
    expect(layerKeys("ctrl")[0].text).toBe("x");
    expect(warnings).toHaveLength(0);
  });
});
