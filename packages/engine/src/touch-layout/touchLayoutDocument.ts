/**
 * touchLayoutDocument -- the one place the raw `.keyman-touch-layout` JSON
 * document is typed, read, walked and written.
 *
 * The raw-JSON touch appliers (pattern-apply, caps, touch-upgrades, the carve
 * and keycap-label projections) used to each declare their own copy of the wire
 * shape, `JSON.parse` the text, hand-walk platform -> layer -> row -> key, and
 * `JSON.stringify` it back. They now share this module for all four.
 *
 * What it guarantees (spec 035 R9): the document is edited in place and written
 * back as the same object graph, so every member an editor does not touch --
 * unknown platform fields, key fields the IR does not model -- survives
 * verbatim, and an edit that changes nothing returns the INPUT STRING
 * untouched ({@link spliceTouchLayoutText}). What goes away is the duplicated
 * traversal and the private copies of the types; it is NOT a decode to the IR,
 * which would lose members the IR cannot model.
 *
 * The touch layout is a fluid document (layers, rows, key ids, widths,
 * longpress). It shares nothing with the `.kvks`, whose keys are locked to
 * physical keys and addressed by vkey + shift state; this module does not
 * touch `.kvks`.
 */

import type { VirtualFS } from "@keyboard-studio/contracts";
import { TOUCH_LAYOUT_JSON_INDENT } from "../codec/parse-touch.js";
import { readVfsText, resolveOskAssetPaths } from "../pattern-apply/oskAssetShared.js";

// ---------------------------------------------------------------------------
// Wire shape
// ---------------------------------------------------------------------------

/** A single sub-key entry (`sk[]`/`flick{}`/`multitap[]`) in the raw JSON. */
export interface RawSubKey {
  id?: string;
  text?: string;
  output?: string;
  nextlayer?: string;
  [k: string]: unknown;
}

/** A single key object as it appears in the raw `.keyman-touch-layout` JSON. */
export interface RawKey {
  /**
   * Absent on spacer keys (`sp:"10"` with no id is legal Keyman and ships in
   * real layouts, e.g. sudest). Raw-path code must never assume a string
   * here, and must not materialize an id onto such a key (R9 verbatim).
   */
  id?: string;
  text?: string;
  output?: string;
  sp?: string | number;
  width?: string | number;
  pad?: string | number;
  nextlayer?: string;
  sk?: RawSubKey[];
  flick?: Record<string, RawSubKey>;
  multitap?: RawSubKey[];
  [k: string]: unknown;
}

/** A row object inside a layer. */
export interface RawRow {
  id?: number | string;
  key: RawKey[];
  [k: string]: unknown;
}

/** A layer object inside a platform. */
export interface RawLayer {
  id: string;
  row: RawRow[];
  [k: string]: unknown;
}

/** A platform entry in the raw JSON (e.g. "tablet", "phone", "desktop"). */
export interface RawPlatform {
  layer: RawLayer[];
  defaultHint?: string;
  [k: string]: unknown;
}

/** The top-level raw `.keyman-touch-layout` object: platform name -> platform. */
export type RawTouchLayout = Record<string, unknown>;

export function isRawLayer(value: unknown): value is RawLayer {
  return (
    !!value &&
    typeof value === "object" &&
    typeof (value as RawLayer).id === "string" &&
    Array.isArray((value as RawLayer).row)
  );
}

export function isRawPlatform(value: unknown): value is RawPlatform {
  return !!value && typeof value === "object" && Array.isArray((value as RawPlatform).layer);
}

// ---------------------------------------------------------------------------
// Read / write
// ---------------------------------------------------------------------------

/** Parse the text; throws like `JSON.parse` when it is not JSON. */
export function parseTouchLayoutDocument(text: string): RawTouchLayout {
  return JSON.parse(text) as RawTouchLayout;
}

/**
 * Parse the text, or `undefined` when it is not JSON or not an object.
 * For callers that fail safe to "nothing to do" rather than report.
 */
export function tryParseTouchLayoutDocument(text: string): RawTouchLayout | undefined {
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    return undefined;
  }
  return doc !== null && typeof doc === "object" ? (doc as RawTouchLayout) : undefined;
}

/** The wire text for a document, in the tabulated form every writer emits. */
export function serializeTouchLayoutDocument(doc: unknown): string {
  return JSON.stringify(doc, null, TOUCH_LAYOUT_JSON_INDENT);
}

/**
 * Edit the document in place; `edit` returns whether it changed anything. A
 * text that is not a JSON object, or an edit that changed nothing, comes back
 * as the same string.
 */
export function spliceTouchLayoutText(
  text: string,
  edit: (doc: RawTouchLayout) => boolean,
): { json: string; changed: boolean } {
  const doc = tryParseTouchLayoutDocument(text);
  if (doc === undefined || !edit(doc)) return { json: text, changed: false };
  return { json: serializeTouchLayoutDocument(doc), changed: true };
}

/**
 * Read the keyboard's `.keyman-touch-layout` from the VFS, run `transform`, and
 * write the result back only when its text changed. No-op when the file is
 * absent or binary. A throw from `transform` (not valid JSON) is reported
 * through `onInvalid` as a warning.
 */
export function transformTouchLayoutInVfs<R extends { json: string; warnings: string[] }>(
  vfs: VirtualFS,
  keyboardId: string,
  transform: (raw: string) => R,
  onInvalid: (touchPath: string, err: unknown) => string,
): string[] {
  const { touchPath } = resolveOskAssetPaths(vfs, keyboardId);
  const raw = readVfsText(vfs, touchPath);
  if (raw === undefined) return [];
  let result: R;
  try {
    result = transform(raw);
  } catch (err: unknown) {
    return [onInvalid(touchPath, err)];
  }
  if (result.json !== raw) vfs.set(touchPath, result.json, false);
  return result.warnings;
}

// ---------------------------------------------------------------------------
// Walking
// ---------------------------------------------------------------------------

/** The document's platforms, in document order, skipping members that are not platforms. */
export function touchPlatforms(doc: RawTouchLayout): Array<[string, RawPlatform]> {
  const out: Array<[string, RawPlatform]> = [];
  for (const [id, value] of Object.entries(doc)) {
    if (isRawPlatform(value)) out.push([id, value]);
  }
  return out;
}

/** Every main key of a layer, in row order. Rows without a `key` array are skipped. */
export function touchLayerKeys(layer: { row?: unknown }): RawKey[] {
  if (!Array.isArray(layer.row)) return [];
  return (layer.row as Array<{ key?: unknown }>).flatMap((r) =>
    Array.isArray(r.key) ? (r.key as RawKey[]) : [],
  );
}

/** Visit every main key of every layer of every platform. */
export function forEachTouchKey(
  doc: RawTouchLayout,
  visit: (key: RawKey, at: { platform: string; layer: RawLayer }) => void,
): void {
  for (const [platform, p] of touchPlatforms(doc)) {
    for (const layer of p.layer) {
      for (const key of touchLayerKeys(layer)) visit(key, { platform, layer });
    }
  }
}

/**
 * Visit every key AND subkey (`sk[]`, `flick{}`, `multitap[]`) of every
 * layer of every platform: each main key first, then its subkeys in
 * sk/flick/multitap order. Layer and row ids are never visited — only
 * objects that carry a key id. Malformed subkey members (a non-array
 * `sk`, a non-object flick entry) are skipped, never materialized.
 */
export function forEachTouchKeyWithSubkeys(
  doc: RawTouchLayout,
  visit: (key: RawKey | RawSubKey, at: { platform: string; layer: RawLayer }) => void,
): void {
  forEachTouchKey(doc, (key, at) => {
    visit(key, at);
    const subkeys: unknown[] = [
      ...(Array.isArray(key.sk) ? key.sk : []),
      ...(key.flick !== null && typeof key.flick === "object" ? Object.values(key.flick) : []),
      ...(Array.isArray(key.multitap) ? key.multitap : []),
    ];
    for (const sub of subkeys) {
      if (sub !== null && typeof sub === "object") visit(sub as RawSubKey, at);
    }
  });
}

/** The wire property carrying per-key provenance (see the codec's PROVENANCE_WIRE_KEY). */
const PROVENANCE_TAG = "p";

/**
 * Whether any key of the document carries a provenance tag. Provenance tags survive into shipped
 * output, so this says the layout carries them, not that the codec just emitted it; callers
 * must change only the keys they write.
 */
export function documentTagsProvenance(doc: RawTouchLayout): boolean {
  let tagged = false;
  forEachTouchKey(doc, (key) => {
    if (PROVENANCE_TAG in key) tagged = true;
  });
  return tagged;
}

/** Tag a raw key as a suggestion the physical layout placed (re-propagation may refresh it). */
export function tagPhysicalSuggested(entry: Record<string, unknown>): void {
  entry["p"] = "physical-suggested";
}

/** A new sub-key `{ id, p, text }`, tagged when the document tags provenance. */
export function newRawSubKey(id: string, text: string, tagged: boolean): RawSubKey {
  return tagged ? { id, p: "physical-suggested", text } : { id, text };
}

// The codec's key-property order. A key with no `sp` is written one in its canonical slot
// when the key itself carries a provenance tag, so the result matches what the codec writes for
// a tagged key; any other key gets it appended, as the shipped order was free. Only the key
// being written is reordered.
const AFTER_SP = ["width", "pad", "nextlayer", "layer", "default", "font", "fontsize", "dk", "sk", "flick", "multitap"];

/**
 * Write a numeric `sp` (key class) keeping the spelling already on the key: a
 * string stays a string (`"10"`), a number stays a number, and a key with no `sp`
 * gets a number.
 */
export function setRawSp(key: { sp?: string | number; p?: unknown }, value: number): void {
  if (key.sp !== undefined) {
    key.sp = typeof key.sp === "string" ? String(value) : value;
    return;
  }
  if (!(PROVENANCE_TAG in key)) {
    key.sp = value;
    return;
  }
  const entries = Object.entries(key);
  for (const [k] of entries) delete (key as Record<string, unknown>)[k];
  let placed = false;
  for (const [k, v] of entries) {
    if (!placed && AFTER_SP.includes(k)) {
      key.sp = value;
      placed = true;
    }
    (key as Record<string, unknown>)[k] = v;
  }
  if (!placed) key.sp = value;
}
