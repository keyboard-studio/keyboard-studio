/**
 * Generate a base KvksIR (visual keyboard) from a KeyboardIR.
 *
 * Ports the intent of TIKE's `TframeOnScreenKeyboardEditor.cmdVKImportKMXClick` /
 * `AddUnderlyingLayoutKeys` (which walks a compiled .kmx), but reads Studio's
 * KeyboardIR instead of a KMX binary.
 *
 * For each rule with a vkey in context (typically the last element):
 * - vkey name + modifiers → .kvks shift layer + vkey
 * - output chars → key label and `chars` attribute
 * - deadkey output → human-readable label (never `dk(...)`)
 *
 * Modifier mapping (IR → .kvks shift code):
 *   [] → "", ["SHIFT"] → "S", ["CTRL"] → "C", ["ALT"] → "A",
 *   combinations concatenate (e.g. ["SHIFT","CTRL"] → "SC").
 *   LCTRL/RCTRL → C, LALT/RALT → A. CAPS/NCAPS/RSHIFT map to S.
 */

import type { KeyboardIR, KvksIR } from "@keyboard-studio/contracts";
import { kvksKeyOutputs } from "../ir-query/index.js";
import { NodeIdMinter } from "../shared/node-ids.js";

/** Sort order for shift codes: "" first, then S, C, A, then combos. */
function shiftCodeOrder(code: string): number {
  const order = ["", "S", "C", "A", "SC", "SA", "CA", "SCA"];
  const idx = order.indexOf(code);
  return idx === -1 ? 99 : idx;
}

/**
 * Generate a base KvksIR from a KeyboardIR.
 *
 * @param ir  The keyboard IR (rules, deadkeys).
 * @param kbdname  Keyboard name for the .kvks header.
 */
export function generateKvksFromIR(ir: KeyboardIR, kbdname: string): KvksIR {
  const minter = new NodeIdMinter();
  // Key -> output per layer is the ir-query .kvks variant (all groups, loose
  // keystroke, first rule wins per shift code + vkey).
  const layers = kvksKeyOutputs(ir);

  // Sort layers by shift-code order, keys by vkey name.
  const sortedLayers = [...layers.entries()]
    .sort((a, b) => shiftCodeOrder(a[0]) - shiftCodeOrder(b[0]))
    .map(([shift, keys]) => ({
      shift,
      keys: [...keys.values()].sort((a, b) => a.vkey.localeCompare(b.vkey)),
    }));

  const nodeIds: Array<[string, { kind: "kvksKey"; nodeId: string }]> = [];
  for (const layer of sortedLayers) {
    for (const key of layer.keys) {
      nodeIds.push([`${layer.shift}:${key.vkey}`, { kind: "kvksKey", nodeId: minter.mint("kvksKey") }]);
    }
  }

  return {
    kvksVersion: "10.0",
    kbdname,
    layers: sortedLayers,
    usealtgr: false,
    nodeIds: nodeIds as KvksIR["nodeIds"],
  };
}
