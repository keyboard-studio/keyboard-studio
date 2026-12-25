// `.keyman-touch-layout` accessors for the touch construction facets (spec 041
// US2, T023; data-model Entity 6, research R1).
//
// The four touch construction facets (touch-combo-mechanism, touch-number-row,
// touch-symbol-layer, touch-modifier-layers) read evidence the desktop
// `KeyboardIR` cannot carry — the KMN recognizer is blind to touch (design brief
// §2). That evidence lives in the keyboard's `.keyman-touch-layout` JSON sibling,
// which the corpus scanner already collects into `kb.sources` (it is a declared
// `&LAYOUTFILE` header store — see scan.ts `collectSources`).
//
// Parsing is delegated to the CANONICAL `parseTouchLayoutString` in
// `@keyboard-studio/contracts` — the single source of truth already shared by the
// engine codec and keyboard-lint (do not hand-roll a fourth reader). This module
// adds only the tool-local pieces: a lenient wrapper that turns the canonical
// parser's throw-on-bad-input into the `null` the facet build expects, and the
// structural accessors the four classifiers reduce a `TouchLayoutIR` to.
//
// Absent file ⇒ `readTouchLayout` returns null; each classifier then emits a
// determinate `notApplicable` (FR-022, R3) — never a forced value. A
// present-but-unparseable file is treated the same as absent (returns null): a
// measurement starter cannot honestly classify touch construction it cannot read.
//
// Modality is touch-only: nothing here reads the IR. The accessors are pure
// functions of the parsed model, so classification is deterministic (FR-006).
import type { TouchLayoutIR, TouchKeyIR } from "@keyboard-studio/contracts";
import { parseTouchLayoutString } from "@keyboard-studio/contracts";
import type { ScannedKeyboard, ScannedSource } from "./scan.js";
import type { Categorization, CauseTag, ConfidenceClass } from "./types.js";

// The mechanisms a touch key can use to expose a character (FR-021).
export type TouchComboMechanism = "key" | "layer" | "longpress" | "flick" | "multitap";

// The `.keyman-touch-layout` sibling among the scanned sources, or null.
export function findTouchLayoutSource(kb: ScannedKeyboard): ScannedSource | null {
  return kb.sources.find((s) => /\.keyman-touch-layout$/i.test(s.path)) ?? null;
}

// Lenient parse: the canonical `parseTouchLayoutString` throws on invalid JSON /
// non-object input, but the facet build wants a determinate null (→ the caller
// emits `notApplicable`). Strip a leading BOM first — the canonical parser calls
// `JSON.parse`, which rejects one. Returns null when no known platform is present.
export function parseTouchLayout(text: string): TouchLayoutIR | null {
  try {
    const ir = parseTouchLayoutString(text.replace(/^﻿/, ""));
    return ir.platforms.length > 0 ? ir : null;
  } catch {
    return null;
  }
}

// Read + parse the keyboard's touch layout, or null when there is none.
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

// Occurrence count per mechanism across all keys (a key contributes once per
// mechanism it offers; a plain output key with none of the gestures counts as
// `key`). Zero-count mechanisms are omitted.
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

// Unique layer ids across all platforms, sorted (determinism).
export function layerIds(model: TouchLayoutIR): string[] {
  return [...new Set(allLayers(model).map((layer) => layer.id))].filter((id) => id.length > 0).sort();
}

// A dedicated symbol layer (id contains "symbol"), the Keyman convention.
export function hasSymbolLayer(model: TouchLayoutIR): boolean {
  return layerIds(model).some((id) => /symbol/i.test(id));
}

// Layer ids that reproduce a desktop modifier combination (ALT / CTRL family).
export function modifierLayerIds(model: TouchLayoutIR): string[] {
  return layerIds(model).filter((id) => /alt|ctrl/i.test(id));
}

// Classify a row's content by majority of its output keys (tie → digits).
function rowContentClass(keys: TouchKeyIR[]): "digits" | "letters" | null {
  const texts = keys.map(outputText);
  const digits = texts.filter((t) => t !== null && /^\p{Nd}+$/u.test(t)).length;
  const letters = texts.filter((t) => t !== null && /^\p{L}+$/u.test(t)).length;
  return digits + letters === 0 ? null : digits >= letters ? "digits" : "letters";
}

// Number-row value (FR-021): a layer has a number-row SLOT when its top row is
// digits, or when the layer carries an extra (5th) row. Collect the content of
// those slots across the primary platform's layers — `digits`, `letters`, both
// (`mixed`), or none (`absent`). The top row is the first row in document order
// (rows are emitted top-to-bottom by the canonical parser). The primary platform
// is phone, then tablet, then desktop, then whatever exists first (touch =
// mobile-first).
//
// Starter heuristic (documented): a normal 3–4-row letter layer has no
// number-row slot (its top row is the QWERTY letter row, not a number row), so
// it does not push `letters`; only a genuine extra row or a digit top row counts.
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

// Assemble a touch-facet `Categorization`. Coverage is always 1 / `fully`: a
// touch layout is a self-contained JSON read in full, so there is no opaque
// desktop-rule share to discount (unlike the IR-derived desktop facets, whose
// `assembleMeasurement` derives coverage from the codec's opaque fragments).
// Always `content-derived` — the value was read from the keyboard's own artifact.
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
