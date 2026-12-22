// Touch modifier-layers classifier (spec 041 US2, T027) — touch-layout evidence.
// (FR-021), independent of the desktop `.kmn`. A keyboard with no touch layout is
// `notApplicable` (FR-022).
import type { KeyboardIR } from "@keyboard-studio/contracts";
import { notApplicableMeasurement, CONFIDENT_CONSISTENCY } from "./measurement.js";
import { tagExceptionSet } from "./cause-predicates.js";
import { readTouchLayout, layerIds, modifierLayerIds, touchCategorization } from "./touch-layout.js";
import type { Categorization, ExceptionSite, FacetDefinition } from "./types.js";
import type { ScannedKeyboard } from "./scan.js";

export function classifyTouchModifierLayers(
  ir: KeyboardIR,
  def: FacetDefinition,
  kb: ScannedKeyboard,
): Categorization | null {
  void ir;
  return touchModifierLayersFallback(kb, def);
}

export function touchModifierLayersFallback(kb: ScannedKeyboard, def: FacetDefinition): Categorization {
  void def;
  const model = readTouchLayout(kb);
  if (model === null) return notApplicableMeasurement("no .keyman-touch-layout; touch-modifier-layers not applicable");
  const total = layerIds(model).length;
  const modifiers = modifierLayerIds(model);
  if (modifiers.length === 0) {
    return touchCategorization({ value: "none", evidenceSize: total, consistency: 1, notes: "no ALT/CTRL-family touch layers" });
  }
  // Each reproduced desktop-modifier layer is an exception to the touch-native norm, located as overflow.
  const exceptions = modifiers.map(
    (id): ExceptionSite => ({ location: `overflow:layer:${id}`, observedValue: "maps-desktop-modifiers", causeTag: "gap-omission" }),
  );
  const tag = tagExceptionSet(exceptions, { scriptFamily: null, casing: "caseless", analyzedCoverage: 1 }) ?? "gap-omission";
  const consistency = (total - modifiers.length) / total;
  return touchCategorization({
    value: "maps-desktop-modifiers",
    evidenceSize: total,
    consistency,
    causeTagCounts: { [tag]: modifiers.length },
    confidenceClass: consistency >= CONFIDENT_CONSISTENCY ? "confident" : "mixed",
    notes: `reproduced modifier layers: ${modifiers.join(", ")}`,
  });
}
