import type { KeyboardIR, IRStore, OutputElement } from "../keyboard-ir.js";

export interface BuildProducedSetOptions {
  includeSpace?: boolean;
}

// Characters the rules can emit, one NFC code point per entry. Control characters are never included.
export function buildProducedSet(ir: KeyboardIR, options?: BuildProducedSetOptions): Set<string> {
  const includeSpace = options?.includeSpace === true;
  const stores = new Map<string, IRStore>(ir.stores.map((s) => [s.name, s]));
  const produced = new Set<string>();

  const addAll = (normalized: string) => {
    for (const ch of normalized) {
      const cp = ch.codePointAt(0)!;
      if (cp > 0x1f && cp !== 0x7f && (includeSpace || cp !== 0x20)) produced.add(ch);
    }
  };

  const walk = (output: readonly OutputElement[]) => {
    // Adjacent chars are normalised together so that base + combining mark yields the precomposed character.
    const run: string[] = [];
    const flush = () => {
      if (run.length > 0) addAll(run.join("").normalize("NFC"));
      run.length = 0;
    };
    for (const elem of output) {
      switch (elem.kind) {
        case "char":
          run.push(elem.value);
          break;
        case "index":
        case "outs": {
          flush();
          const store = stores.get(elem.storeRef);
          if (store !== undefined) {
            for (const item of store.items) if (item.kind === "char") addAll(item.value.normalize("NFC"));
          }
          break;
        }
        default:
          flush();
      }
    }
    flush();
  };

  for (const group of ir.groups) for (const rule of group.rules) walk(rule.output);
  for (const frag of ir.raw) if (frag.producedOutput !== undefined) walk(frag.producedOutput);
  return produced;
}
