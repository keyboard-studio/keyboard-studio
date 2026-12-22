// Desktop base-layout fall-through resolution (spec 040).
// **Relocated by spec 052 (FR-016)** from `utilities/facet-index/data/` to
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import type { ContextElement, KeyboardIR } from "@keyboard-studio/contracts";
import { DEFAULT_BASELAYOUT, STOCK_BASE_LAYOUTS } from "@keyboard-studio/contracts";
import { isBaseLayer } from "../../packages/engine/src/placement/filters.js";

// tool and `measureKeyBudget` cannot diverge (spec 052 FR-016).
export const BASE_LAYOUTS_PATH = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../packages/contracts/data/base-layouts.json",
);

export { DEFAULT_BASELAYOUT };

/** Lower-cased layout family → vkey → the character that key produces unmodified. */
export type BaseLayoutTable = Map<string, Map<string, string>>;

let cachedTable: BaseLayoutTable | undefined;

// and `measureKeyBudget` are provably measuring over the same key set (spec 052
// FR-016). The fail-loud validation below is kept and still runs over it: the
export function loadBaseLayoutTable(path?: string): BaseLayoutTable {
  if (path === undefined && cachedTable) return cachedTable;
  const raw: Record<string, Record<string, string>> =
    path === undefined ? STOCK_BASE_LAYOUTS : JSON.parse(readFileSync(path, "utf8"));
  const table: BaseLayoutTable = new Map();
  for (const [family, chars] of Object.entries(raw)) {
    for (const [vkey, char] of Object.entries(chars)) {
      // One BMP code point that is neither a C0 control, SPACE nor DEL.
      if (!/^[!-~\u0080-￿]$/u.test(char)) {
        throw new Error(
          `base-layouts.json: family "${family}" vkey "${vkey}" has an invalid ` +
            `base-layout character ${JSON.stringify(char)} (must be a single BMP ` +
            `non-control, non-space codepoint)`,
        );
      }
    }
    table.set(family.toLowerCase(), new Map(Object.entries(chars)));
  }
  if (path === undefined) cachedTable = table;
  return table;
}

export interface BaseLayoutResolution {
  family: string;
  charByVkey: Map<string, string>;
  branchesOn: string[];
}

const contextElements = (ir: KeyboardIR): ContextElement[] =>
  ir.groups.flatMap((group) => group.rules.flatMap((rule) => rule.context));

export function resolveBaseLayout(ir: KeyboardIR): BaseLayoutResolution {
  const branches = contextElements(ir).flatMap((el) =>
    el.kind === "baselayout" && el.value.trim() !== "" ? [el.value.trim().toLowerCase()] : [],
  );
  return {
    family: DEFAULT_BASELAYOUT,
    charByVkey: loadBaseLayoutTable().get(DEFAULT_BASELAYOUT) ?? new Map(),
    branchesOn: [...new Set(branches)].sort(),
  };
}

export function namedBaseLayerVkeys(ir: KeyboardIR): Set<string> {
  return new Set(
    contextElements(ir).flatMap((el) => (el.kind === "vkey" && isBaseLayer(el.name, el.modifiers) ? [el.name] : [])),
  );
}

// (spec 040 T012). `leakedChars` emptiness alone cannot express this: a
export function hasBaseLayerRuleSurface(ir: KeyboardIR): boolean {
  return namedBaseLayerVkeys(ir).size > 0;
}

export function leakedChars(ir: KeyboardIR): string[] {
  const named = namedBaseLayerVkeys(ir);
  return [...resolveBaseLayout(ir).charByVkey].filter(([vkey]) => !named.has(vkey)).map(([, char]) => char);
}
