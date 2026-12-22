// The single authoritative key-budget determination (spec 052 FR-016, SC-008): one measurement,
// read by every consumer; nothing computes key availability independently. Before this module the
// project carried three competing notions, only one of which actually computed anything:
//   - the numeric `spareKeys` parameter on the marks-station prefill — a hole with no producer,
//     so a fully-booked base was always reported affordable;
//   - axis A7 `spareKeyAvailability` — also no producer, and its literal values are §7.1 prose
//     DISPLAY strings documented as unsafe for use as map keys;
//   - the facet-index `spare-key-budget` classifier — the only real, deterministic, tested
//     measurement.
// The third is promoted here verbatim. This is a RELOCATION, not a redesign: the algorithm, the
// pinned key table, the plane exclusions and the half-of-N boundary are unchanged, so the facet
// index's shipped values do not move. The classifier becomes a thin delegate, and A7 a documented
// projection (`keyBudgetToSpareKeyAvailability`).
//
// Contracts is the right home rather than engine because `utilities/facet-index` must keep
// reading it and a utility may not be depended upon by a package; contracts is the shared floor
// both already import, and it already hosts comparable IR-analysis helpers (`buildProducedSet`).

import type { KeyboardIR } from "./keyboard-ir";
import type { SpareKeyAvailability } from "./axes";
import { ruleKeystroke } from "./rule-shape";
import baseLayoutsData from "../data/base-layouts.json" with { type: "json" };

/** The three availability bands. Programmatic form — safe as a map key. */
export type KeyBudgetBand = "many" | "ralt-only" | "fully-booked";

export interface KeyBudget {
  band: KeyBudgetBand;
  /** Unbound stock keys in the planes the band leaves available. */
  spareKeys: number;
  /** Measurement provenance: the plane counts over the pinned stock layout, in prose. */
  notes: string;
  /**
   * The plane counts in machine-readable form. Additive to the three fields that
   * [contracts/key-budget.md](../../../specs/052-marks-treatment-question/contracts/key-budget.md)
   * pins: the facet-index classifier reports the bound-key count, and re-deriving it there is the
   * duplication FR-016 removes.
   */
  planes: {
    /** Distinct stock keys bound in the SHIFT plane. */
    shiftBound: number;
    /** Distinct stock keys bound in the AltGr plane. */
    altgrBound: number;
    /** N, the size of the pinned stock char-key universe. */
    stockKeys: number;
  };
}

/** The host-environment default base layout — the placement universe's family. */
export const DEFAULT_BASELAYOUT = "kbdus";

/**
 * The pinned stock base-layout table, `family -> (vkey -> unshifted char)`. Relocated from `utilities/facet-index/data/` by spec 052 so
 * both read the same bytes; the file and its sha256 pin are unchanged
 * (see `utilities/facet-index/data/SOURCES.json`).
 */
export const STOCK_BASE_LAYOUTS: Readonly<Record<string, Readonly<Record<string, string>>>> =
  baseLayoutsData as Record<string, Record<string, string>>;

// Ctrl/Alt chords are reserved system chords, not placement slots.
const RESERVED_MODIFIERS = new Set(["CTRL", "LCTRL", "RCTRL", "ALT", "LALT"]);

/**
 * Measure a base keyboard's spare-key budget from its typed `KeyboardIR`.
 *
 * The base (unshifted) plane is EXCLUDED: on desktop every physical char key either produces
 * directly or falls through to the OS layout, so it carries no spare budget. Reserved Ctrl/Alt
 * chords are excluded too (not available placement slots), though such a rule still counts as the
 * base HAVING a physical-key surface to measure. Half-of-N is the saturation boundary (the same
 * deterministic banding style `added-char-count` uses for axis A1).
 *
 * Counts, over the pinned stock keys, the distinct keys the base's rules bind in the SHIFT and
 * AltGr planes; a plane is saturated at half of N. "many": SHIFT not saturated; "ralt-only": SHIFT
 * saturated, AltGr not; "fully-booked": both. The unshifted plane carries no spare budget.
 * Returns `null` when no rule strikes a stock key (empty or opaque-only base), so the caller falls
 * through to its own honest "undetermined", never silently to "many". Never throws.
 * Reads the IR only, never `.kmn` text: `RawKmnFragment` nodes are unmeasured coverage the caller
 * reports, never silently dropped.
 */
export function measureKeyBudget(ir: KeyboardIR): KeyBudget | null {
  const stock = new Set(Object.keys(STOCK_BASE_LAYOUTS[DEFAULT_BASELAYOUT] ?? {}));
  const stockKeys = stock.size;
  const shift = new Set<string>();
  const altgr = new Set<string>();
  let strikesStockKey = false;

  for (const group of ir.groups)
    for (const rule of group.rules) {
      const key = ruleKeystroke(rule, group);
      if (!key || key.kind !== "vkey" || !stock.has(key.name)) continue;
      strikesStockKey = true;
      const { modifiers } = key;
      if (modifiers.includes("RALT") || modifiers.includes("ALTGR")) altgr.add(key.name);
      else if (modifiers.includes("SHIFT") && !modifiers.some((m) => RESERVED_MODIFIERS.has(m)))
        shift.add(key.name);
    }
  if (!strikesStockKey) return null;

  const shiftFull = shift.size >= stockKeys / 2;
  const altgrFull = altgr.size >= stockKeys / 2;
  // spareKeys counts unbound stock keys in the planes still available: a saturated plane
  // contributes nothing, so `fully-booked` is always exactly 0 and the count never goes negative.
  return {
    band: !shiftFull ? "many" : altgrFull ? "fully-booked" : "ralt-only",
    spareKeys: (shiftFull ? 0 : stockKeys - shift.size) + (altgrFull ? 0 : stockKeys - altgr.size),
    notes: `${shift.size}/${stockKeys} shift-plane and ${altgr.size}/${stockKeys} AltGr-plane keys bound over stock ${DEFAULT_BASELAYOUT}`,
    planes: { shiftBound: shift.size, altgrBound: altgr.size, stockKeys },
  };
}

const A7_OF_BAND: Record<KeyBudgetBand, SpareKeyAvailability> = {
  many: "many",
  "ralt-only": "RAlt only",
  "fully-booked": "fully booked",
};

/**
 * Projects the band onto axis A7's display strings. Total and bijective, which preserves the FR-016
 * boundary: §7.2 decision rule 10 (`A7 = "fully booked"` → append S-08) fires on exactly the
 * inputs it fires on today.
 *
 * The two naming systems are reconciled HERE, at the boundary, not by renaming either side: the
 * programmatic form keeps hyphenated lowercase ids, and A7 keeps its §7.1 prose display strings,
 * which `axes.ts` documents as unsafe for use as object keys. Do not use `SpareKeyAvailability`
 * values as map keys — project first.
 */
export function keyBudgetToSpareKeyAvailability(band: KeyBudgetBand): SpareKeyAvailability {
  return A7_OF_BAND[band];
}
