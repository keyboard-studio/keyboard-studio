import type { TouchLayoutIR, TouchKeyIR } from "./keyboard-ir.js";
import { toUPlusNotation } from "./utils/charUtils.js";

export interface TouchCoverageResult {
  uncovered: readonly string[];
}

export function isSpacerKeyClass(sp: number | undefined): boolean {
  return sp === 8 || sp === 10;
}

// "U_0061" or multi-code-point "U_0061_0303"; undefined unless every group is 4-6 hex digits naming a scalar value.
export function decodeUnicodeKeyId(id: string): string | undefined {
  if (!id.startsWith("U_")) return undefined;
  let decoded = "";
  for (const hex of id.slice(2).split("_")) {
    if (!/^[0-9A-Fa-f]{4,6}$/.test(hex)) return undefined;
    const cp = parseInt(hex, 16);
    if (cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return undefined;
    decoded += String.fromCodePoint(cp);
  }
  return decoded;
}

// Calls `enter` on the key, then on its sk/multitap/flick sub-keys unless `enter` returned false.
function visit(key: TouchKeyIR, enter: (key: TouchKeyIR) => boolean): void {
  if (!enter(key)) return;
  for (const sub of key.sk ?? []) visit(sub, enter);
  for (const sub of key.multitap ?? []) visit(sub, enter);
  if (key.flick) {
    for (const sub of Object.values(key.flick)) if (sub) visit(sub, enter);
  }
}

export function formatUncoveredTouchMessage(char: string): string {
  return `${toUPlusNotation(char)} ${char} has no touch mechanism`;
}

// Only layers reachable from "default" through nextlayer links count; comparison is on NFC forms.
export function computeTouchCoverage(layout: TouchLayoutIR, inventory: readonly string[]): TouchCoverageResult {
  const covered = new Set<string>();
  const cover = (text?: string) => {
    if (text !== undefined && text.length > 0 && !text.startsWith("*")) covered.add(text.normalize("NFC"));
  };
  const collectChars = (key: TouchKeyIR) => {
    if (isSpacerKeyClass(key.sp)) return false;
    cover(key.text);
    cover(key.output);
    const decoded = decodeUnicodeKeyId(key.id);
    if (decoded !== undefined) covered.add(decoded.normalize("NFC"));
    return true;
  };

  for (const platform of layout.platforms) {
    const layerById = new Map(platform.layers.map((layer) => [layer.id, layer] as const));
    const reachable = new Set<string>(layerById.has("default") ? ["default"] : []);
    const followLinks = (key: TouchKeyIR) => {
      if (key.nextlayer) {
        const next = key.nextlayer;
        if (layerById.has(next)) reachable.add(next);
      }
      return true;
    };
    // First pass grows `reachable` while iterating it: a Set also yields the ids added during the loop.
    for (const enter of [followLinks, collectChars]) {
      for (const id of reachable) {
        const layer = layerById.get(id)!;
        for (const row of layer.rows) for (const key of row.keys) visit(key, enter);
      }
    }
  }

  const uncovered: string[] = [];
  for (const char of inventory) if (!covered.has(char.normalize("NFC"))) uncovered.push(char);
  return { uncovered };
}
