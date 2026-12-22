import type { KeyboardIR, IRStore, OutputElement } from "@keyboard-studio/contracts";
import { buildProducedSet, collectFromElements } from "@keyboard-studio/contracts";

export interface ProducedGlyphsOptions {
  /** Include U+0020 SPACE; default false. */
  includeSpace?: boolean;
}

/** Distinct NFC glyphs the keyboard produces (spec §8), in ascending code-point order. */
export function producedGlyphs(
  ir: KeyboardIR,
  options: ProducedGlyphsOptions = {},
): string[] {
  return [...buildProducedSet(ir, options)].sort((a, b) => (a.codePointAt(0) ?? 0) - (b.codePointAt(0) ?? 0));
}

export function collectFromOutput(
  output: readonly OutputElement[],
  storeMap: ReadonlyMap<string, IRStore>,
  collector: Set<string>,
  includeSpace: boolean,
): void {
  collectFromElements(output, new Map(storeMap), collector, includeSpace);
}

export type { KeyboardIR };
