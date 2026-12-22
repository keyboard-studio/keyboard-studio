// Mnemonic-vs-positional classifier (spec 041 US1, T015).
// mnemonic, otherwise positional. This is a GATE facet (FR-016, AS-3): it is
// deferred rather than guessed — an honest single-value read (FR-016 favours
import type { KeyboardIR } from "@keyboard-studio/contracts";
import { isMnemonicLayout } from "../../packages/engine/src/pattern-apply/shiftRules.js";
import { assembleMeasurement, neutralContext, undeterminedFallback } from "./measurement.js";
import type { Categorization, FacetDefinition } from "./types.js";
import type { ScannedKeyboard } from "./scan.js";

export function classifyMnemonicVsPositional(ir: KeyboardIR, def: FacetDefinition): Categorization | null {
  void def;
  const mnemonic = isMnemonicLayout(ir);
  const value = mnemonic ? "mnemonic" : "positional";
  return assembleMeasurement({
    sites: [{ location: "keyboard", value }],
    ctx: neutralContext(ir),
    ir,
    dominant: value,
    notes: `gate facet: measured/surfaced only, never offered for transform; &MNEMONICLAYOUT ${mnemonic ? "set" : "unset"}`,
  });
}

export function mnemonicVsPositionalFallback(kb: ScannedKeyboard, def: FacetDefinition): Categorization {
  void kb;
  void def;
  return undeterminedFallback("no rule structure; mnemonic-vs-positional undetermined");
}
