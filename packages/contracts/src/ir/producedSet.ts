import type { KeyboardIR, IRStore, OutputElement } from "../keyboard-ir";

export interface BuildProducedSetOptions {
  includeSpace?: boolean;
}

// Characters the rules can emit, one NFC code point per entry. Control characters are never included.
export function buildProducedSet(ir: KeyboardIR, options?: BuildProducedSetOptions): Set<string> {
  const includeSpace = options?.includeSpace === true;
  const stores = new Map<string, IRStore>(ir.stores.map((store) => [store.name, store]));
  const produced = new Set<string>();

  const add = (text: string) => {
    for (const ch of text.normalize("NFC")) {
      const cp = ch.codePointAt(0)!;
      if (cp > 0x1f && cp !== 0x7f && (includeSpace || cp !== 0x20)) produced.add(ch);
    }
  };

  const walk = (output: readonly OutputElement[]) => {
    // Adjacent chars are normalised together so that base + combining mark yields the precomposed character.
    let run = "";
    for (const element of output) {
      if (element.kind === "char") {
        run += element.value;
        continue;
      }
      add(run);
      run = "";
      if (element.kind === "index" || element.kind === "outs") {
        for (const item of stores.get(element.storeRef)?.items ?? []) if (item.kind === "char") add(item.value);
      }
    }
    add(run);
  };

  for (const group of ir.groups) for (const rule of group.rules) walk(rule.output);
  for (const fragment of ir.raw) if (fragment.producedOutput !== undefined) walk(fragment.producedOutput);
  return produced;
}
