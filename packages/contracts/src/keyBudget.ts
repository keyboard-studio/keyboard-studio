// The single authoritative key-budget determination (spec 052 FR-016, SC-008): one measurement,
// read by every consumer. It is the facet index's `spare-key-budget` classifier relocated verbatim
// (algorithm, pinned key table, plane exclusions and the half-of-N boundary are unchanged), so the
// facet index's shipped values do not move; axis A7, whose values are §7.1 display strings, is now
// a projection of it (`keyBudgetToSpareKeyAvailability`). It lives in contracts because
// `utilities/facet-index` reads it and a package may not depend on a utility.

import type { KeyboardIR } from "./keyboard-ir";
import type { SpareKeyAvailability } from "./axes";
import { ruleKeystroke } from "./rule-shape";
import baseLayoutsData from "../data/base-layouts.json" with { type: "json" };

/** Programmatic band ids, safe as map keys. */
export type KeyBudgetBand = "many" | "ralt-only" | "fully-booked";

export interface KeyBudget {
  band: KeyBudgetBand;
  /** Unbound stock keys in the planes the band leaves available. */
  spareKeys: number;
  /** The plane counts in prose. */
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

export const DEFAULT_BASELAYOUT = "kbdus";

/**
 * `family -> (vkey -> unshifted char)`. Relocated from `utilities/facet-index/data/` by spec 052 so
 * both read the same bytes; the file and its sha256 pin are unchanged
 * (see `utilities/facet-index/data/SOURCES.json`).
 */
export const STOCK_BASE_LAYOUTS: Readonly<Record<string, Readonly<Record<string, string>>>> =
  baseLayoutsData as Record<string, Record<string, string>>;

// Ctrl/Alt chords are reserved system chords, not placement slots.
const RESERVED_MODIFIERS = new Set(["CTRL", "LCTRL", "RCTRL", "ALT", "LALT"]);

/**
 * Counts, over the pinned stock keys, the distinct keys the base's rules bind in the SHIFT and
 * AltGr planes; a plane is saturated at half of N. "many": SHIFT not saturated; "ralt-only": SHIFT
 * saturated, AltGr not; "fully-booked": both. The unshifted plane carries no spare budget.
 * `null` when no rule strikes a stock key, so the caller reports "undetermined", never "many".
 * Reads typed rules only: `RawKmnFragment` nodes are unmeasured.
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
 * boundary: §7.2 decision rule 10 (`A7 = "fully booked"` → append S-08) fires on the same inputs.
 * A7 keeps its §7.1 prose strings, which are unsafe as map keys: project first.
 */
export function keyBudgetToSpareKeyAvailability(band: KeyBudgetBand): SpareKeyAvailability {
  return A7_OF_BAND[band];
}
