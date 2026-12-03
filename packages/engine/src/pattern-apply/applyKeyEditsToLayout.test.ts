/**
 * applyKeyEditsToLayout -- the IR form of the key-edit operation. There is ONE
 * implementation (the raw-document one, `applyKeyEditsToRawJson`); this is its result
 * parsed, plus the state the wire cannot carry. These tests pin that interface: the
 * result is the parse of the raw output, the orphaned/warnings outcomes, and what a key
 * keeps (node id, keycap-authored flag, platform order) across an edit.
 */

import { describe, expect, it } from "vitest";
import type { TouchKeyIR, TouchLayoutIR } from "@keyboard-studio/contracts";
import { makeTouchKeyRuleJoinLayout, TOUCH_JOIN_IDS } from "@keyboard-studio/contracts/fixtures";
import { emitTouchLayout, parseTouchLayout } from "../codec/parse-touch.js";
import { applyKeyEditsToLayout, replayKeyEditOverlay } from "./applyKeyEditsToLayout.js";
import { applyKeyEditsToRawJson } from "./applyKeyEditsToRawJson.js";
import type { KeyEditOperation } from "./keyEditOps.js";
import { touchKeyAddress } from "./touchKeyAddress.js";

const start = (): TouchLayoutIR => parseTouchLayout(emitTouchLayout(makeTouchKeyRuleJoinLayout()));
const addr = (id: string, layer = "default") => touchKeyAddress("phone", layer, id);

function phoneKeys(layout: TouchLayoutIR, layer = "default"): TouchKeyIR[] {
  return layout.platforms.find((p) => p.id === "phone")!.layers.find((l) => l.id === layer)!.rows.flatMap((r) => r.keys);
}

/** Node ids are per-parse; compare layouts without them. */
function withoutNodeIds(layout: TouchLayoutIR): unknown {
  return JSON.parse(JSON.stringify({ platforms: layout.platforms }, (k, v: unknown) => (k === "nodeId" ? undefined : v)));
}

describe("applyKeyEditsToLayout", () => {
  it("is the raw-document operation, parsed", () => {
    const layout = start();
    const ops: KeyEditOperation[] = [
      { seq: 1, kind: "set", address: addr(TOUCH_JOIN_IDS.longpressBase), fields: { width: 175, text: "Q" } },
      { seq: 2, kind: "move", address: addr(TOUCH_JOIN_IDS.longpressBase), direction: "down" },
    ];
    const viaIr = applyKeyEditsToLayout(layout, ops);
    const viaRaw = applyKeyEditsToRawJson(emitTouchLayout(layout), ops);
    expect(withoutNodeIds(viaIr.layout)).toEqual(withoutNodeIds(parseTouchLayout(viaRaw.json)));
    expect(viaIr.warnings).toEqual(viaRaw.warnings);
    expect(viaIr.orphaned).toEqual(viaRaw.orphaned);
  });

  it("returns the layout itself for an empty list, and for ops that all orphan", () => {
    const layout = start();
    expect(applyKeyEditsToLayout(layout, []).layout).toBe(layout);
    const orphan = applyKeyEditsToLayout(layout, [{ seq: 1, kind: "set", address: addr("T_NOPE_057"), fields: { text: "x" } }]);
    expect(orphan.layout).toBe(layout);
  });

  it("reports an unresolvable address as orphaned, and a boundary as a warning only", () => {
    const layout = start();
    const bad = applyKeyEditsToLayout(layout, [{ seq: 1, kind: "set", address: addr("T_NOPE_057"), fields: { text: "x" } }]);
    expect(bad.orphaned).toHaveLength(1);
    expect(bad.orphaned[0]).toMatchObject({ seq: 1 });
    expect(bad.warnings).toHaveLength(1);
    expect(bad.warnings[0]).toContain("T_NOPE_057");

    const notSentinel = applyKeyEditsToLayout(layout, [
      { seq: 1, kind: "suppress", address: addr(TOUCH_JOIN_IDS.longpressBase), spClass: 9, sentinelId: "T_NOT_A_RESERVED_SENTINEL" },
    ]);
    expect(notSentinel.orphaned).toEqual([]);
    expect(notSentinel.warnings).toHaveLength(1);
  });

  it("keeps a key's node id and keycap-authored flag through an edit, a rename and a move", () => {
    const layout = start();
    const id = TOUCH_JOIN_IDS.longpressBase;
    const tagged: TouchLayoutIR = {
      ...layout,
      platforms: layout.platforms.map((p) => ({
        ...p,
        layers: p.layers.map((l) => ({
          ...l,
          rows: l.rows.map((r) => ({ ...r, keys: r.keys.map((k) => (k.id === id ? { ...k, keycapAuthored: true } : k)) })),
        })),
      })),
    };
    const original = phoneKeys(tagged).find((k) => k.id === id)!;

    const edited = applyKeyEditsToLayout(tagged, [{ seq: 1, kind: "set", address: addr(id), fields: { width: 175 } }]);
    const moved = applyKeyEditsToLayout(tagged, [{ seq: 1, kind: "move", address: addr(id), direction: "down" }]);
    const renamed = applyKeyEditsToLayout(tagged, [{ seq: 1, kind: "rename", address: addr(id), toId: "T_RENAMED_057" }]);

    for (const result of [edited, moved]) {
      const key = phoneKeys(result.layout).find((k) => k.id === id)!;
      expect(key.nodeId).toBe(original.nodeId);
      expect(key.keycapAuthored).toBe(true);
      expect(key.sk?.map((s) => s.nodeId)).toEqual(original.sk?.map((s) => s.nodeId));
      expect(key.multitap?.map((s) => s.nodeId)).toEqual(original.multitap?.map((s) => s.nodeId));
      expect(Object.values(key.flick ?? {}).map((s) => s?.nodeId)).toEqual(Object.values(original.flick ?? {}).map((s) => s?.nodeId));
    }
    const renamedKey = phoneKeys(renamed.layout).find((k) => k.id === "T_RENAMED_057")!;
    expect(renamedKey.nodeId).toBe(original.nodeId);
    expect(renamedKey.keycapAuthored).toBe(true);
  });

  it("gives a new key a node id no other key has, and keeps the address index in step", () => {
    const layout = start();
    const id = TOUCH_JOIN_IDS.longpressBase;
    const { layout: copied } = applyKeyEditsToLayout(layout, [
      { seq: 1, kind: "copyToLayer", address: addr(id), toLayer: "shift" },
    ]);
    const ids = copied.platforms.flatMap((p) => p.layers.flatMap((l) => l.rows.flatMap((r) => r.keys.map((k) => k.nodeId))));
    expect(new Set(ids).size).toBe(ids.length);
    expect(copied.nodeIds.map(([a]) => a)).toEqual(parseTouchLayout(emitTouchLayout(copied)).nodeIds.map(([a]) => a));
  });

  it("keeps the platform order of the layout it was given", () => {
    const layout = start();
    const reversed: TouchLayoutIR = { ...layout, platforms: [...layout.platforms].reverse() };
    const { layout: out } = applyKeyEditsToLayout(reversed, [
      { seq: 1, kind: "set", address: addr(TOUCH_JOIN_IDS.longpressBase), fields: { width: 175 } },
    ]);
    expect(out.platforms.map((p) => p.id)).toEqual(reversed.platforms.map((p) => p.id));
  });

  it("replays an overlay in commit order", () => {
    const layout = start();
    const id = TOUCH_JOIN_IDS.longpressBase;
    const later: KeyEditOperation = { seq: 2, kind: "set", address: addr(id), fields: { width: 200 } };
    const earlier: KeyEditOperation = { seq: 1, kind: "set", address: addr(id), fields: { width: 100 } };
    const { layout: out } = replayKeyEditOverlay(layout, { ops: [later, earlier] });
    expect(phoneKeys(out).find((k) => k.id === id)!.width).toBe(200);
  });

  it("does not give a removed key's node id or keycap-authored flag to a key added in its place", () => {
    const layout = start();
    const id = TOUCH_JOIN_IDS.longpressBase;
    const row = layout.platforms.find((p) => p.id === "phone")!.layers.find((l) => l.id === "default")!.rows.find((r) => r.keys.some((k) => k.id === id))!;
    // Put the added key exactly where the removed one was: after its left neighbour, or, when it
    // was first, before its right neighbour.
    const at = row.keys.findIndex((k) => k.id === id);
    const [anchor, position] = at > 0 ? [row.keys[at - 1]!, "after" as const] : [row.keys[at + 1]!, "before" as const];
    const tagged: TouchLayoutIR = {
      ...layout,
      platforms: layout.platforms.map((p) => ({
        ...p,
        layers: p.layers.map((l) => ({
          ...l,
          rows: l.rows.map((r) => ({ ...r, keys: r.keys.map((k) => (k.id === id ? { ...k, keycapAuthored: true } : k)) })),
        })),
      })),
    };
    const original = phoneKeys(tagged).find((k) => k.id === id)!;
    // Same row, same number of keys afterwards: the slot is reused, the key is not.
    const { layout: out } = applyKeyEditsToLayout(tagged, [
      { seq: 1, kind: "remove", address: addr(id), outcome: "drop" },
      { seq: 2, kind: "add", address: addr(anchor.id), position, key: { id: "T_ADDED_057", text: "y", sp: 0 } },
    ]);
    const added = phoneKeys(out).find((k) => k.id === "T_ADDED_057")!;
    expect(added).toBeDefined();
    expect(added.nodeId).not.toBe(original.nodeId);
    expect(added.keycapAuthored).toBeUndefined();
    const ids = out.platforms.flatMap((p) => p.layers.flatMap((l) => l.rows.flatMap((r) => r.keys.map((k) => k.nodeId))));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("keeps the other keys' node ids when a layer changes shape", () => {
    const layout = start();
    const id = TOUCH_JOIN_IDS.longpressBase;
    const oldIds = phoneKeys(layout).map((k) => k.nodeId);
    const { layout: out } = applyKeyEditsToLayout(layout, [
      { seq: 1, kind: "add", address: addr(id), position: "before", key: { id: "T_NEW_057", text: "n", sp: 0 } },
    ]);
    const newKeys = phoneKeys(out);
    const added = newKeys.find((k) => k.id === "T_NEW_057")!;
    expect(added).toBeDefined();
    expect(oldIds).not.toContain(added.nodeId);
    // Every old key is still there under its own node id.
    expect(newKeys.filter((k) => k !== added).map((k) => k.nodeId).sort()).toEqual([...oldIds].sort());
  });

  it("keeps a node id per sub-key when a host has two sub-keys with the same id", () => {
    const dup = parseTouchLayout(
      JSON.stringify({
        phone: {
          layer: [
            {
              id: "default",
              row: [{ id: 1, key: [{ id: "K_P", text: "p", sk: [{ id: "U_00E7", text: "ç" }, { id: "U_00E7", text: "ç" }] }] }],
            },
          ],
        },
      }),
    );
    const original = dup.platforms[0]!.layers[0]!.rows[0]!.keys[0]!;
    expect(original.sk![0]!.nodeId).not.toBe(original.sk![1]!.nodeId);
    const { layout } = applyKeyEditsToLayout(dup, [{ seq: 1, kind: "set", address: touchKeyAddress("phone", "default", "K_P"), fields: { text: "P" } }]);
    const key = layout.platforms[0]!.layers[0]!.rows[0]!.keys[0]!;
    expect(key.sk!.map((c) => c.nodeId)).toEqual(original.sk!.map((c) => c.nodeId));
  });

  it("an edit to a text-less key that has `output` writes `text` and `sp` onto it (pinned: the owner decides)", () => {
    const only = parseTouchLayout(
      JSON.stringify({ phone: { layer: [{ id: "default", row: [{ id: 1, key: [{ id: "K_O", output: "o" }] }] }] } }),
    );
    const rename = applyKeyEditsToRawJson(emitTouchLayout(only), [
      { seq: 1, kind: "set", address: touchKeyAddress("phone", "default", "K_O"), fields: { width: 120 } },
    ]);
    const key = (JSON.parse(rename.json) as { phone: { layer: Array<{ row: Array<{ key: Array<Record<string, unknown>> }> }> } }).phone.layer[0]!.row[0]!.key[0]!;
    expect(key["output"]).toBe("o");
    expect(key["text"]).toBe("");
    expect(key["sp"]).toBe(0);
    expect(key["width"]).toBe(120);
  });
});

