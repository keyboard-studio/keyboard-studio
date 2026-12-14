// kvksProjection — the single producer for assignment-decided .kvks cells.
//
// ADR 0005 (docs/adr/0005-kvks-single-producer.md): one output-projection
// step produces the .kvks from the existing file (base), the cells the
// rules decide (regenerated), and the author's saved review choices
// (overlay). This module is that step for the assignment slice: physical
// mechanism assignments decide a set of (shift, vkey) cells, and those
// cells are merged into the parsed base file and re-emitted through the
// kvks codec. It replaces the regex text patcher this path used before
// the codec reached byte fidelity (emit(parse(x)) === x across the
// shipped corpus, pinned by codec/kvks-fidelity.test.ts); edit locality
// (codec/kvks-edit-locality.test.ts) is what keeps the merge from
// reformatting the author's file.
//
// Preservation (the ADR list, for this slice): everything a cell does not
// decide is carried through the IR untouched — header flags, font name
// and size, bitmaps, keys the assignments don't touch, and hand-set
// labels on those keys (deadkey labels, dotted-circle combining marks,
// deliberately blank keys). A cell the assignment DOES decide gets the
// assignment's label: that is the author's own gallery choice, visible
// and changeable there, not a silent overwrite. Two hand-set surfaces on
// a decided cell are handled explicitly rather than silently:
//   - `chars` (what an OSK click emits) is updated with the label, so the
//     click cannot keep inserting the pre-assignment character.
//   - a bitmap key keeps its picture and the cell is skipped with a
//     warning: the picture is hand-set, and a label under a bitmap would
//     not render anyway.
//
// Preview, .kmp, .zip and PR all read the projected VFS this writes
// into (projectWorkingCopyVfs is the one projection ordering), so there
// is no preview-only rendering of these cells.

import { parseKvks } from "../codec/parse-kvks.js";
import { emitKvks } from "../codec/emit-kvks.js";

/** One (shift, vkey) cell a physical assignment decides. */
export interface KvksAssignmentCell {
  /** Virtual key identifier, e.g. "K_A". */
  vkey: string;
  /** The keycap label the assignment's output produces. */
  label: string;
  /** .kvks shift token for the layer, e.g. "" | "S" | "RA" | "SRA". */
  shift: string;
  /**
   * Whether a missing layer for `shift` may be created. Modifier-layer
   * assignments synthesize (their layer may not exist in the base file);
   * direct-key assignments do not — base/shift layers are assumed to
   * exist, matching the behaviour this producer replaced.
   */
  synthesizeLayer: boolean;
  /**
   * Whether a synthesized layer needs the header's usealtgr flag so the
   * desktop OSK exposes it (only right-alt combos). Ignored when the
   * layer already exists.
   */
  useAltGr: boolean;
}

export interface KvksProjectionResult {
  /** The projected .kvks text; byte-identical to the base when nothing changed. */
  text: string;
  /** Whether any cell actually changed the file. */
  changed: boolean;
  /** Non-fatal diagnostics (e.g. a decided cell kept its bitmap). */
  warnings: string[];
}

/**
 * Merge assignment-decided cells into a base .kvks document.
 *
 * Pure text-in/text-out: the caller owns locating the file in the VFS
 * and writing the result back (gated on `changed`, so an assignment that
 * decides nothing new leaves the author's bytes untouched).
 */
export function projectKvksText(
  baseText: string,
  cells: ReadonlyArray<KvksAssignmentCell>,
): KvksProjectionResult {
  const warnings: string[] = [];
  const ir = parseKvks(baseText);
  let changed = false;

  for (const cell of cells) {
    let layer = ir.layers.find((l) => l.shift === cell.shift)
      ?? ir.layers.find((l) => l.shift.toUpperCase() === cell.shift.toUpperCase());
    if (layer === undefined) {
      if (!cell.synthesizeLayer) continue;
      layer = { shift: cell.shift, keys: [] };
      ir.layers.push(layer);
      changed = true;
      if (cell.useAltGr && !ir.usealtgr) {
        ir.usealtgr = true;
      }
    }

    const key = layer.keys.find((k) => k.vkey === cell.vkey)
      ?? layer.keys.find((k) => k.vkey.toUpperCase() === cell.vkey.toUpperCase());
    if (key === undefined) {
      layer.keys.push({ vkey: cell.vkey, label: cell.label });
      changed = true;
      continue;
    }
    if (key.bitmap !== undefined) {
      warnings.push(
        `[kvksProjection] ${cell.vkey} on layer "${cell.shift}" carries a hand-set bitmap; ` +
          `keeping the picture instead of relabelling it "${cell.label}"`,
      );
      continue;
    }
    if (key.label !== cell.label) {
      key.label = cell.label;
      changed = true;
    }
    if (key.chars !== undefined && key.chars !== cell.label) {
      key.chars = cell.label;
      changed = true;
    }
  }

  if (!changed) {
    return { text: baseText, changed: false, warnings };
  }
  return { text: emitKvks(ir), changed: true, warnings };
}
