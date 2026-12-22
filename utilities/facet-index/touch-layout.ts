// `.keyman-touch-layout` accessors for the touch construction facets (spec 041
// determinate `notApplicable` (FR-022, R3) — never a forced value. A
// functions of the parsed model, so classification is deterministic (FR-006).
import type { TouchLayoutIR, TouchKeyIR } from "@keyboard-studio/contracts";
import { parseTouchLayoutString } from "@keyboard-studio/contracts";
import type { ScannedKeyboard, ScannedSource } from "./scan.js";
import type { Categorization, CauseTag, ConfidenceClass } from "./types.js";

// The mechanisms a touch key can use to expose a character (FR-021).
export type TouchComboMechanism = "key" | "layer" | "longpress" | "flick" | "multitap";

export function findTouchLayoutSource(kb: ScannedKeyboard): ScannedSource | null {
  return kb.sources.find((s) => /\.keyman-touch-layout$/i.test(s.path)) ?? null;
}

export function parseTouchLayout(text: string): TouchLayoutIR | null {
  try {
    const ir = parseTouchLayoutString(text.replace(/^﻿/, ""));
    return ir.platforms.length > 0 ? ir : null;
  } catch {
    return null;
  }
}

export function readTouchLayout(kb: ScannedKeyboard): TouchLayoutIR | null {
  const src = findTouchLayoutSource(kb);
  return src && parseTouchLayout(src.bytes.toString("utf8"));
}

// Keys labelled `*Name*` are special (shift, enter, …) and produce no text.
const outputText = (key: TouchKeyIR): string | null => {
  const text = key.text ?? key.output ?? "";
  return text.length > 0 && !/^\*.+\*$/.test(text) ? text : null;
};

const allLayers = (model: TouchLayoutIR) => model.platforms.flatMap((platform) => platform.layers);

export function comboMechanismCounts(model: TouchLayoutIR): Partial<Record<TouchComboMechanism, number>> {
  const counts: Partial<Record<TouchComboMechanism, number>> = {};
  const bump = (mechanism: TouchComboMechanism): void => {
    counts[mechanism] = (counts[mechanism] ?? 0) + 1;
  };
  for (const key of allLayers(model).flatMap((layer) => layer.rows.flatMap((row) => row.keys))) {
    const gestures: [TouchComboMechanism, unknown][] = [
      ["longpress", key.sk?.length],
      ["flick", key.flick && Object.keys(key.flick).length],
      ["multitap", key.multitap?.length],
      ["layer", key.nextlayer !== undefined],
    ];
    const used = gestures.filter(([, present]) => present);
    for (const [mechanism] of used) bump(mechanism);
    if (used.length === 0 && outputText(key) !== null) bump("key");
  }
  return counts;
}

export function layerIds(model: TouchLayoutIR): string[] {
  return [...new Set(allLayers(model).map((layer) => layer.id))].filter((id) => id.length > 0).sort();
}

export function hasSymbolLayer(model: TouchLayoutIR): boolean {
  return layerIds(model).some((id) => /symbol/i.test(id));
}

export function modifierLayerIds(model: TouchLayoutIR): string[] {
  return layerIds(model).filter((id) => /alt|ctrl/i.test(id));
}

function rowContentClass(keys: TouchKeyIR[]): "digits" | "letters" | null {
  const texts = keys.map(outputText);
  const digits = texts.filter((t) => t !== null && /^\p{Nd}+$/u.test(t)).length;
  const letters = texts.filter((t) => t !== null && /^\p{L}+$/u.test(t)).length;
  return digits + letters === 0 ? null : digits >= letters ? "digits" : "letters";
}

// Number-row value (FR-021): a layer has a number-row SLOT when its top row is
export function classifyNumberRow(model: TouchLayoutIR): "absent" | "digits" | "letters" | "mixed" {
  const platform =
    ["phone", "tablet", "desktop"].map((id) => model.platforms.find((p) => p.id === id)).find((p) => p) ??
    model.platforms[0];
  const found = new Set<"digits" | "letters">();
  for (const { rows } of platform?.layers ?? []) {
    const topRow = rows.length > 0 ? rowContentClass(rows[0]!.keys) : null;
    if (topRow === "digits" || (topRow && rows.length >= 5)) found.add(topRow);
  }
  return found.size === 0 ? "absent" : found.size > 1 ? "mixed" : [...found][0]!;
}

export function touchCategorization(opts: {
  value: unknown;
  evidenceSize: number;
  distribution?: Record<string, number>;
  consistency?: number;
  causeTagCounts?: Partial<Record<CauseTag, number>>;
  confidenceClass?: ConfidenceClass;
  notes?: string;
}): Categorization {
  return {
    value: opts.value,
    ...(opts.distribution ? { distribution: opts.distribution } : {}),
    confidence: null,
    confidenceClass: opts.confidenceClass ?? "confident",
    provenanceTier: "content-derived",
    evidenceSize: opts.evidenceSize,
    analyzedCoverage: 1,
    analysisOutcome: "fully",
    ...(opts.consistency !== undefined ? { consistency: opts.consistency } : {}),
    ...(opts.causeTagCounts ? { causeTagCounts: opts.causeTagCounts } : {}),
    ...(opts.notes ? { notes: opts.notes } : {}),
  };
}
