// Desktop base-layout fall-through resolution (spec 040).
//
// On desktop, a physical key a keyboard does not remap falls through to the OS
// base layout. A non-Latin keyboard that leaves alphabetic keys un-named
// therefore emits a small sliver of base-layout (Latin) output that the
// `script` classifier's rule-only histogram (`buildProducedSet`) misses. This
// module computes, deterministically and tool-locally, which base-layout keys
// leak and what character they leak.
//
// Design decisions (see specs/040-.../research.md):
//  - The leak source is ALWAYS the host-environment default `kbdus`. Upstream
//    (`../keyman`) confirms `baselayout('...')` is a context TEST against a
//    host-supplied `&baselayout` environment store (default `kbdus.dll`), not a
//    keyboard-settable declaration — a keyboard cannot declare its own base
//    layout, it can only branch on the active one. So any `baselayout('...')`
//    context is recorded as an audit hint (`branchesOn`) only, never a
//    leak-source override.
//  - "Named" (and therefore non-leaking) = some base-layer rule context names
//    the vkey. This covers remaps, `> nul` blocks, guarded, and group-routed
//    rules uniformly: any rule that names the vkey removes it from fall-through.
//  - The table is pinned reference data, not an import of the engine's
//    `US_UNSHIFTED` map: the leak-source table must be a checked-in,
//    sha256-pinnable reference-data file (recorded in the index manifest's
//    `referencePins` for deterministic freshness auditing), and a TS constant
//    imported from the engine cannot serve as pinned reference data.
//
//    **Relocated by spec 052 (FR-016)** from `utilities/facet-index/data/` to
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import type { ContextElement, KeyboardIR } from "@keyboard-studio/contracts";
import { DEFAULT_BASELAYOUT, STOCK_BASE_LAYOUTS } from "@keyboard-studio/contracts";
import { isBaseLayer } from "../../packages/engine/src/placement/filters.js";

// `packages/contracts/data/base-layouts.json`, so this tool and the single
// authoritative key-budget determination (`packages/contracts/src/keyBudget.ts`)
// read the SAME bytes rather than two tables that can drift. The file is
// byte-identical, its sha256 pin is unchanged, and it is still recorded in
// the manifest's `referencePins` — only its home moved, because a utility may
// not be depended upon by a package.
//
// No IR/codec/`buildProducedSet` change: this reads existing IR context signals
// (vkey + baselayout context elements) only.

/**
 * Where the pinned table lives on disk — used only to resolve the manifest's
 * `referencePins` sha256 and by the `loadBaseLayoutTable(path)` test hook. The
 * default (no-arg) load reads {@link STOCK_BASE_LAYOUTS} from contracts, so the
 * tool and `measureKeyBudget` cannot diverge (spec 052 FR-016).
 */
export const BASE_LAYOUTS_PATH = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../packages/contracts/data/base-layouts.json",
);

/** The host-environment default base layout — the only leak source in v1. */
export { DEFAULT_BASELAYOUT };

// ---------------------------------------------------------------------------
// Pinned-table loader
// ---------------------------------------------------------------------------

/** `family -> (vkey -> unshifted char)`, from the pinned `base-layouts.json`.
 *  Lower-cased layout family → vkey → the character that key produces unmodified. */
export type BaseLayoutTable = Map<string, Map<string, string>>;

let cachedTable: BaseLayoutTable | undefined;

/**
 * Load and validate the pinned base-layout table into a
 * `Map<family, Map<vkey, char>>`. Cached after the first read (pure data, no
 * environment dependency). Throws on any non-BMP/control/space value.
 *
 * The default (no-arg) load takes the table from `@keyboard-studio/contracts`
 * ({@link STOCK_BASE_LAYOUTS}) rather than reading the file itself, so this tool
 * and `measureKeyBudget` are provably measuring over the same key set (spec 052
 * FR-016). The fail-loud validation below is kept and still runs over it: the
 * relocation moved the data's home, not the tool's guarantees.
 *
 * `path`, when provided, bypasses the module cache and loads/validates that
 * file directly — a test hook for exercising the fail-loud validation path
 * against a fixture file. Default (no-arg) behavior is otherwise unchanged.
 */
export function loadBaseLayoutTable(path?: string): BaseLayoutTable {
  if (path === undefined && cachedTable) return cachedTable;
  const raw: Record<string, Record<string, string>> =
    path === undefined ? STOCK_BASE_LAYOUTS : JSON.parse(readFileSync(path, "utf8"));
  const table: BaseLayoutTable = new Map();
  for (const [family, chars] of Object.entries(raw)) {
    for (const [vkey, char] of Object.entries(chars)) {
      // Valid iff exactly one BMP codepoint and not a C0 control, DEL, or SPACE
      // (contract §1). Fails loud so a malformed pinned table can never
      // silently leak a control character.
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

// ---------------------------------------------------------------------------
// Resolution + leak detection
// ---------------------------------------------------------------------------

/** The result of resolving which base layout applies (data-model Entity 2). */
export interface BaseLayoutResolution {
  /** The leak-source family. Always `"kbdus"` (the environment default) in v1. */
  family: string;
  /** The family's vkey -> character map (from the pinned table). */
  charByVkey: Map<string, string>;
  /**
   * Distinct non-empty `baselayout('...')` context-guard values found in the
   * rules (normalized lowercase, sorted) — an audit hint for `notes` only. Does
   * NOT change the leak source (a guard is a conditional test, not a
   * declaration).
   */
  branchesOn: string[];
}

const contextElements = (ir: KeyboardIR): ContextElement[] =>
  ir.groups.flatMap((group) => group.rules.flatMap((rule) => rule.context));

/**
 * Resolve the leak-source base layout for one keyboard. The family is always
 * the environment default (`kbdus`); `branchesOn` records any base-layout
 * branch guards the rules carry, for the `notes` audit hint.
 */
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

/**
 * The set of vkeys named by ANY base-layer rule context — a base-layer element
 * being a `{ kind: "vkey"; name }` whose modifiers are empty or `NCAPS`-only.
 * A named vkey never leaks (it is remapped, `> nul`-blocked, guarded, or
 * group-routed — all forms of "the keyboard handles this key").
 */
export function namedBaseLayerVkeys(ir: KeyboardIR): Set<string> {
  return new Set(
    contextElements(ir).flatMap((el) => (el.kind === "vkey" && isBaseLayer(el.name, el.modifiers) ? [el.name] : [])),
  );
}

/**
 * Whether the IR carries at least one base-layer physical-key rule — the
 * explicit desktop-vs-touch-only signal the classifier's no-op guard keys on
 * (spec 040 T012). `leakedChars` emptiness alone cannot express this: a
 * touch-only IR names no base-layer vkey and therefore leaks the FULL alphabet,
 * so the classifier must consult this predicate BEFORE `leakedChars`.
 */
export function hasBaseLayerRuleSurface(ir: KeyboardIR): boolean {
  return namedBaseLayerVkeys(ir).size > 0;
}

/**
 * The leaked (un-blocked) base-layout characters for this keyboard: for each
 * vkey in the resolved family's table that NO base-layer rule context names,
 * the table's character. Remaps, `> nul` blocks, guarded, and group-routed
 * rules all count as "named" and therefore never leak.
 *
 * Note: for a touch-only IR (no base-layer rules) this returns the full
 * `K_A`…`K_Z` alphabet — suppression of that is a classifier-layer concern that
 * gates on `hasBaseLayerRuleSurface` (T012), not this pure helper.
 */
export function leakedChars(ir: KeyboardIR): string[] {
  const named = namedBaseLayerVkeys(ir);
  return [...resolveBaseLayout(ir).charByVkey].filter(([vkey]) => !named.has(vkey)).map(([, char]) => char);
}
