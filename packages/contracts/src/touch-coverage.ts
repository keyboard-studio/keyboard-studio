import type { TouchLayoutIR, TouchKeyIR } from "./keyboard-ir";
import { toUPlusNotation } from "./utils/charUtils";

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
  const flick: Array<TouchKeyIR | undefined> = key.flick ? Object.values(key.flick) : [];
  for (const sub of [...(key.sk ?? []), ...(key.multitap ?? []), ...flick]) if (sub) visit(sub, enter);
}

export function formatUncoveredTouchMessage(char: string): string {
  return `${toUPlusNotation(char)} ${char} has no touch mechanism`;
}

// Only layers reachable from "default" through nextlayer links count; comparison is on NFC forms.
export function computeTouchCoverage(layout: TouchLayoutIR, inventory: readonly string[]): TouchCoverageResult {
  const covered = new Set<string>();
  const cover = (text: string | undefined) => {
    if (text && !text.startsWith("*")) covered.add(text.normalize("NFC"));
  };

  for (const platform of layout.platforms) {
    const layers = new Map(platform.layers.map((layer) => [layer.id, layer] as const));
    const reachable = new Set<string>(layers.has("default") ? ["default"] : []);
    // A Set also iterates the ids added during the loop.
    for (const id of reachable) {
      for (const row of layers.get(id)?.rows ?? []) {
        for (const key of row.keys) {
          visit(key, (k) => {
            if (k.nextlayer && layers.has(k.nextlayer)) reachable.add(k.nextlayer);
            return true;
          });
          visit(key, (k) => {
            if (isSpacerKeyClass(k.sp)) return false;
            cover(k.text);
            cover(k.output);
            const decoded = decodeUnicodeKeyId(k.id);
            if (decoded !== undefined) covered.add(decoded.normalize("NFC"));
            return true;
          });
        }
      }
    }
  }

  return { uncovered: inventory.filter((char) => !covered.has(char.normalize("NFC"))) };
}
