import type { KeyboardIR, InventoryChar } from "@keyboard-studio/contracts";
import { producedGlyphs } from "./producedGlyphs.js";

export interface InventoryDelta {
  /** Needed chars the base does not produce. */
  missing: InventoryChar[];
  covered: InventoryChar[];
  /** False when an opaque raw fragment hides its output, so `missing` may hold false positives. */
  coverageComplete: boolean;
}

/** Shared with character-discovery/punctuationProposal.ts so both agree on "the base's output is fully known". */
export function hasUnaccountedOpaqueFragment(ir: KeyboardIR): boolean {
  return ir.raw.some((frag) => frag.producedOutput === undefined || frag.producedOutput.length === 0);
}

/** Spec §8 Phase B coverage diff, tested on the NFC form; returned items keep the caller's `char`. */
export function computeInventoryDelta(
  needed: InventoryChar[],
  startIr: KeyboardIR,
  options: { includeSpace?: boolean } = {},
): InventoryDelta {
  const produced = new Set(producedGlyphs(startIr, options));
  const delta: InventoryDelta = {
    missing: [],
    covered: [],
    coverageComplete: !hasUnaccountedOpaqueFragment(startIr),
  };
  for (const item of needed) {
    const inBaseOutput = produced.has(item.char.normalize("NFC"));
    delta[inBaseOutput ? "covered" : "missing"].push({ ...item, inBaseOutput });
  }
  return delta;
}
