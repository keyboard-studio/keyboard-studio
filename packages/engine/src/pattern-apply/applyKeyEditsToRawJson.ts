/**
 * applyKeyEditsToRawJson — Case B applier for the key-level touch layout
 * edit overlay (spec 063 FR-031…FR-034, FR-036a…FR-036g): applies a
 * {@link KeyEditOperation} list directly onto a copy of the raw
 * `.keyman-touch-layout` JSON, splicing in place and never round-tripping
 * through `TouchLayoutIR`.
 *
 * Why raw JSON (spec 035 R9, applied to this overlay by spec 063
 * FR-033) — basis restated 2026-10-16. An earlier version of this header
 * claimed the IR round-trip (`parseTouchLayoutString` /
 * `emitTouchLayout`) drops per-key `layer`, per-key `default`
 * (longpress preselect on a sub-key), platform-level
 * `displayUnderlying` / `font` / `fontsize`, and normalizes
 * `sp`/`width`/`pad` from the wire format's string-or-number encoding
 * to a plain number. That was true when written and is false now:
 * since the full-fidelity codec landed (issue 2083), every modelled
 * field round-trips, string-or-number encodings included. This module
 * is Case B for the same three reasons as the other raw appliers in
 * this directory:
 *   1. R9's verbatim guarantee — splicing the parsed tree in place
 *      keeps unknown members at any level, and every field the parsed
 *      key object carries that this module does not explicitly touch
 *      survives with its value intact. Output is re-serialised in
 *      canonical form, so byte-level formatting is NOT preserved.
 *   2. The call contract — string/VFS-in, string/VFS-out. This runs at
 *      VFS-projection time (projectWorkingCopyVfs step 1.7, via
 *      `applyKeyEditsToVfs`) and in TouchGallery's Case B preview
 *      branch, where an IR exists in scope but is deliberately not
 *      emitted from — re-emitting there was the recorded R9 violation
 *      the raw branch exists to avoid.
 *   3. The parser's modelled-surface limits are the conversion price:
 *      members outside the closed platform set, unknown members below
 *      the top level, empty-string display fields treated as absent,
 *      string row ids regenerated as numbers, member/platform ordering
 *      and formatting normalised — the full enumerated list is in
 *      `applyTouchAssignmentsToRawJson.ts`'s header, and
 *      `parseTouchLayout` in contracts plus `codec/parse-touch.ts` are
 *      the authority for it.
 * So this module exists as the direct counterpart to
 * `applyKeyEditsToLayout.ts` (Case A, T045) rather than composing Case
 * A's output back through the codec; converting it is a judgement call
 * about accepting those losses on a shipped file, proven by the
 * twin-equivalence test — not a codec-fidelity fix.
 *
 * ## What is shared with Case A, and what is duplicated
 *
 * Per contracts/key-edit-overlay.md §5: the address **parser**
 * (`parseTouchKeyAddress`), the **resolver** (`resolveKeyAddress` /
 * `resolveSubKeyEntry`), the **field-semantics** function
 * (`applyFieldSemantics`), and the **`suppress` compound derivation**
 * (`applySuppressSemantics`, FR-029b) all come from `keyEditOps.ts`
 * UNCHANGED — this module must not re-derive any of them, including
 * hand-building `{ id: op.sentinelId, sp: op.spClass }` for `suppress`
 * itself, which is exactly the drift FR-029b exists to prevent. Traversal
 * (platform→layer→key index build) and write mechanics (in-place JSON
 * mutation vs. Case A's structural sharing + node-id minting) are each
 * applier's own.
 *
 * **A real gap in the shared resolver's generic bound, reported not
 * patched:** `resolveKeyAddress`/`resolveSubKeyEntry` are generic over
 * `TKey extends AddressableKeyLike`, which requires every `sk`/`multitap`/
 * `flick` sub-entry to itself carry a REQUIRED `id`. `RawSubKey` in
 * `touch-layout-wire-format.ts` declares `id` OPTIONAL (leniency for other
 * callers), so `RawKey` does not actually satisfy `TKey extends
 * AddressableKeyLike` and cannot be passed to either function directly —
 * confirmed by compiling the two shapes against each other. This module
 * works around it with a local `AddressableRawKey` type and boundary casts
 * (see below) rather than editing either shared file; a future
 * `RawSubKey.id: string` tightening in `touch-layout-wire-format.ts` would
 * let those casts be removed.
 *
 * ## `add` — always a genuine insertion
 *
 * `add` always splices a brand-new key object into `row.key` immediately
 * before/after the addressed anchor; it never promotes an adjacent blank
 * placeholder in place. **This is a deliberate deviation from this task's
 * own briefing**, which named `applyTouchAssignmentsToRawJson`'s
 * blank-placeholder promotion (`isBlankPlaceholder`) as something to reuse
 * here. Investigating that reuse surfaced a conflict with the load-bearing
 * invariant this whole sub-feature exists to protect (contract §5: the two
 * appliers must never independently drift): `applyKeyEditsToLayout.ts`
 * (Case A, landed concurrently) always inserts a new node for `add` and
 * has no promotion concept, so having Case B sometimes promote instead
 * would make the two appliers disagree on the resulting KEY COUNT for the
 * identical operation list — exactly the divergence the T047 twin
 * equivalence test exists to catch, and not a "modulo node ids" difference
 * it is scoped to tolerate. Symmetry with the landed Case A sibling won
 * out over the standalone instruction; **flagged for km-lead/km-synthesis
 * to confirm** rather than silently picked.
 *
 * ## Geometry (`remove`)
 *
 * `width`/`pad` are absent from `EditableKeyFields` — geometry is
 * read-only this increment (contract §3). `remove` writes geometry only
 * as a CONSEQUENCE of the edit, in two ways. Its `"redistribute"` outcome
 * is the one place this module writes `width` as a CONSEQUENCE: the
 * removed key's own `width` (when present) is split evenly across every
 * remaining key in the row; a removed key with no `width`, or a row left
 * with no remaining keys, has nothing to redistribute, so nothing is
 * written. Mirrors `applyKeyEditsToLayout.ts`'s `redistributeFreedWidth`
 * exactly (no implicit `DEFAULT_KEY_WIDTH` fallback on either side) for
 * the same twin-equivalence reason above. Its `"reflow"` outcome leaves
 * the freed width as trailing padding — a `T_SPACER` key at the end of
 * the row carrying the removed key's `width`/`pad` (#2360: deleting a key
 * used to leave the row under-full, and every renderer stretches the
 * last key of an under-full row to the layer maximum, so the last key
 * came out long) — except when the row's last remaining key is a modifier
 * key, which may absorb freed width up to (but not reaching) 3x a regular
 * key's width, with only the excess beyond that cap going into the
 * trailing spacer (PR #2583 follow-up; the cap is computed by keyEditOps'
 * shared `modifierReflowSpacerWidth`). Mirrors
 * `applyKeyEditsToLayout.ts`'s `leaveTrailingPadding` exactly, including
 * growing an existing trailing spacer instead of appending a second one.
 *
 * ## Resolution failures
 *
 * An operation whose `address` (or, for `setSubKey`/`removeSubKey`, whose
 * `sub`) does not resolve against the CURRENT layout is reported as a
 * warning and skipped — never thrown — matching `resolveKeyAddress`'s own
 * never-throw convention and FR-033b's re-derivation-resilience framing
 * (a stale address is an ordinary, reportable outcome). `setSubKey`
 * against a not-yet-existing sub-entry is one such case: this module does
 * NOT create a new `sk`/`multitap`/`flick` entry on a miss — the seven
 * operation kinds admit no eighth "add sub-key" kind, and increment 1's
 * sub-key editing is display/deletion-only per research.md R3e — so a
 * `setSubKey` targeting an absent sub-entry warns rather than inventing one.
 *
 * @see keyEditOps.ts                     — the operation union + shared resolver/field-semantics.
 * @see applyKeyEditsToLayout.ts           — Case A (TouchLayoutIR) sibling, T045.
 * @see applyTouchAssignmentsToRawJson.ts — the platform→layer→key index build this
 *   module follows the shape of (its blank-placeholder promotion is deliberately
 *   NOT reused here — see "`add` — always a genuine insertion" above).
 */

import type {
  AddKeyOp,
  CopyToLayerOp,
  KeyEditOperation,
  MoveKeyOp,
  MoveToLayerOp,
  ReflowKeyGeometry,
  RemoveKeyOp,
  SubKeyLocation,
  SubKeyRef,
  AddressableKeyLike,
  AddressableLayoutLike,
  EditableKeyFields,
} from "./keyEditOps.js";
import {
  applyFieldSemantics,
  applySuppressSemantics,
  modifierReflowSpacerWidth,
  proposeSuppressFields,
  resolveKeyAddress,
  resolveSubKeyEntry,
} from "./keyEditOps.js";
import { parseTouchKeyAddress } from "./touchKeyAddress.js";
import { DEFAULT_KEY_PAD_PCT, DEFAULT_KEY_WIDTH_PCT } from "./rowMetrics.js";
import {
  isRawLayer,
  isRawPlatform,
  parseTouchLayoutDocument,
  serializeTouchLayoutDocument,
  setRawSp,
  type RawKey,
  type RawSubKey,
  type RawTouchLayout,
} from "../touch-layout/touchLayoutDocument.js";

export interface ApplyKeyEditsToRawJsonResult {
  /** Updated `.keyman-touch-layout` JSON string. */
  json: string;
  /** Diagnostic messages for operations that could not be resolved/applied. */
  warnings: string[];
  /**
   * Operations that did not apply because their address (or a sub-entry or target
   * layer it names) did not resolve: a first-class outcome, never an exception.
   * A boundary ("no room to move", "already on its own layer") is a warning only.
   */
  orphaned: KeyEditOperation[];
}

/** The warnings array, carrying the orphaned operations alongside it through the helpers. */
type WarningLog = string[] & { orphaned: KeyEditOperation[] };

function newWarningLog(): WarningLog {
  return Object.assign([] as string[], { orphaned: [] as KeyEditOperation[] });
}

// ---------------------------------------------------------------------------
// A lightweight, index-based view over the raw JSON so the shared resolver
// (keyEditOps.ts) can be reused as-is. Every `keys`/`rows`/`layers` array
// below is the SAME array reference the parsed JSON tree owns — splicing
// into `row.keys` (an `add`/`remove`) mutates the real `row.key` array too;
// no rebuild is needed between operations since Increment 1 admits no row or
// layer operations (contract §3).
// ---------------------------------------------------------------------------

interface RawKeyRow {
  readonly keys: RawKey[];
}
interface RawKeyLayer {
  readonly id: string;
  readonly rows: RawKeyRow[];
}
interface RawKeyPlatform {
  readonly id: string;
  readonly layers: RawKeyLayer[];
}
interface RawLayoutView {
  readonly platforms: RawKeyPlatform[];
}

/**
 * Type-level view over a raw key satisfying the shared resolver's
 * `TKey extends AddressableKeyLike` bound — see the module docstring's
 * "real gap" note. Never a copy: every cast to/from this type re-labels the
 * identical runtime object.
 */
interface AddressableRawKey extends AddressableKeyLike {
  readonly [k: string]: unknown;
}

function buildLayoutView(layout: RawTouchLayout): RawLayoutView {
  const platforms: RawKeyPlatform[] = [];
  for (const [name, value] of Object.entries(layout)) {
    if (!isRawPlatform(value)) continue;
    const layers: RawKeyLayer[] = [];
    for (const layer of value.layer) {
      if (!isRawLayer(layer)) continue;
      const rows: RawKeyRow[] = [];
      for (const row of layer.row) {
        if (!Array.isArray(row.key)) continue;
        rows.push({ keys: row.key });
      }
      layers.push({ id: layer.id, rows });
    }
    platforms.push({ id: name, layers });
  }
  return { platforms };
}

interface ResolvedMainKey {
  readonly row: RawKeyRow;
  readonly keyIndex: number;
  readonly key: RawKey;
  /**
   * The containing layer's rows, and this row's index within them — needed by
   * `move` (spec 065 T032), which is the only operation that reaches beyond the
   * row it resolved into.
   *
   * These are VIEW rows: `buildLayoutView` skips any wire row whose `key` is not
   * an array, so an index here is not necessarily the wire row's own ordinal.
   * That is correct for a move, which steps between adjacent *well-formed* rows;
   * a malformed row is not somewhere a key could be placed anyway. Each view
   * row's `keys` IS the live wire array, so splicing it mutates the JSON.
   */
  readonly layerRows: RawKeyRow[];
  readonly rowIndex: number;
}

/** Resolve an operation's `address` against the CURRENT view. `undefined` on
 *  a malformed address or a miss — never throws (see module docstring). */
function resolveMainRawKey(view: RawLayoutView, address: string): ResolvedMainKey | undefined {
  const parts = parseTouchKeyAddress(address);
  if (!parts) return undefined;
  const located = resolveKeyAddress(
    view as unknown as AddressableLayoutLike<AddressableRawKey>,
    parts,
  );
  if (!located) return undefined;
  const platform = view.platforms[located.platformIndex]!;
  const layer = platform.layers[located.layerIndex]!;
  const row = layer.rows[located.rowIndex]!;
  const key = row.keys[located.keyIndex]!;
  return {
    row,
    keyIndex: located.keyIndex,
    key,
    layerRows: layer.rows,
    rowIndex: located.rowIndex,
  };
}

// ---------------------------------------------------------------------------
// Reading/writing EditableKeyFields onto a raw object — shared between a
// main RawKey and a RawSubKey (a resolved sub-entry is always id-matched, so
// its `id` is known to be a real string even though RawSubKey declares it
// optional for other callers' leniency).
// ---------------------------------------------------------------------------

type EditableRawTarget = {
  id?: string;
  text?: string;
  output?: string;
  nextlayer?: string;
  [k: string]: unknown;
};

/** Coerce a wire-format numeric field (string | number | unknown) to a finite number. */
function toWireNumber(v: unknown): number | undefined {
  if (v === undefined || v === null || v === "") return undefined;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : undefined;
}

function readEditableFields(target: EditableRawTarget): EditableKeyFields {
  // An sp value outside the legal {0,1,2,8,9,10} set is malformed input, not
  // a case this applier defends against — validity is a Layer A concern.
  const sp = (toWireNumber(target["sp"]) ?? 0) as EditableKeyFields["sp"];
  // Spec 065 T030 — the four newly editable fields. `width`/`pad` go through
  // `toWireNumber` because the wire format admits either a number or a numeric
  // string, the same tolerance `applyRemove` already relies on.
  const width = toWireNumber(target["width"]);
  const pad = toWireNumber(target["pad"]);
  return {
    id: target.id ?? "",
    text: typeof target.text === "string" ? target.text : "",
    sp,
    ...(typeof target.output === "string" ? { output: target.output } : {}),
    ...(typeof target.nextlayer === "string" ? { nextlayer: target.nextlayer } : {}),
    ...(typeof target["hint"] === "string" ? { hint: target["hint"] } : {}),
    ...(width !== undefined ? { width } : {}),
    ...(pad !== undefined ? { pad } : {}),
    ...(typeof target["layer"] === "string" ? { layer: target["layer"] } : {}),
  };
}

function writeEditableFields(target: EditableRawTarget, fields: EditableKeyFields): void {
  const hadText = typeof target.text === "string";
  const hadSp = target["sp"] !== undefined;
  target.id = fields.id;
  // A key with no text is not given `text: ""`; one that has an `output` and no text (a key the
  // studio made: `output` is not in the file format) gets its text from the output.
  if (fields.text !== "") target.text = fields.text;
  else if (fields.output !== undefined && fields.output !== "") target.text = fields.output;
  else if (hadText) target.text = "";
  else delete target.text;
  // `sp` 0 is the default: not written onto a key that had none.
  if (hadSp || fields.sp !== 0) setRawSp(target as { sp?: string | number }, fields.sp);
  if (fields.output !== undefined) target.output = fields.output;
  else delete target.output;
  if (fields.nextlayer !== undefined) target.nextlayer = fields.nextlayer;
  else delete target.nextlayer;
  // Spec 065 T030 — same present-or-deleted discipline as the two above, so a
  // field the merged set omits leaves no stale wire property behind.
  if (fields.hint !== undefined) target["hint"] = fields.hint;
  else delete target["hint"];
  // Written as numbers, and only when not the default: KeymanWeb applies width 100 and pad 15
  // to a key without them (activeLayout.ts, DEFAULT_KEY_WIDTH line 98, DEFAULT_PAD line 96,
  // applied at lines 300 and 305), so a default value is omitted.
  if (fields.width !== undefined && fields.width !== DEFAULT_KEY_WIDTH_PCT) target["width"] = fields.width;
  else delete target["width"];
  if (fields.pad !== undefined && fields.pad !== DEFAULT_KEY_PAD_PCT) target["pad"] = fields.pad;
  else delete target["pad"];
  if (fields.layer !== undefined) target["layer"] = fields.layer;
  else delete target["layer"];
}

function newRawKeyFromSpec(spec: EditableKeyFields): RawKey {
  const key: RawKey = { id: spec.id, text: spec.text };
  key["sp"] = spec.sp;
  // The standard default geometry, written EXPLICITLY (spec 065 T021, FR-016).
  //
  // `NewKeySpec` is `EditableKeyFields`, which carries no width or pad, so
  // there is nothing to inherit and nothing to honour — "regardless of what the
  // spec carries" is a statement about what this applier must NOT do instead:
  // it must not split the anchor key's width between the anchor and the new
  // key, and it must not renormalize the row so the totals stay put. Both were
  // plausible readings of "add a key without disturbing the layout", and both
  // are wrong: FR-016 wants the new key at the standard default and the row
  // legitimately wider, which is exactly what makes FR-014's "allow more keys,
  // but complain" a coherent pair.
  //
  // Materialized rather than left absent for the same reason `provenance` is in
  // the IR twin: an absent width renders at the default via the view model, so
  // the two paths agree on screen either way — but only an explicit value
  // survives into the emitted artifact, where the author (or Keyman Developer)
  // reads geometry with no view model in the loop.
  key["width"] = DEFAULT_KEY_WIDTH_PCT;
  key["pad"] = DEFAULT_KEY_PAD_PCT;
  if (spec.output !== undefined) key.output = spec.output;
  if (spec.nextlayer !== undefined) key.nextlayer = spec.nextlayer;
  return key;
}

// ---------------------------------------------------------------------------
// Per-kind appliers
// ---------------------------------------------------------------------------

function applyAdd(resolved: ResolvedMainKey, op: AddKeyOp): void {
  // Always a genuine insertion — see the module docstring's "`add` — always
  // a genuine insertion" section for why this does not promote an adjacent
  // blank placeholder despite this task's briefing naming that reuse.
  const insertAt = op.position === "before" ? resolved.keyIndex : resolved.keyIndex + 1;
  resolved.row.keys.splice(insertAt, 0, newRawKeyFromSpec(op.key));
}

/**
 * Case B's `move` (spec 065 T032) — the twin of `applyKeyEditsToLayout.ts`'s
 * `moveKeyWithinLayer`, and held to the same rules by
 * `applyKeyEdits.twin.test.ts`: swap within the row for `left`/`right`,
 * transfer to the adjacent row clamped to `min(keyIndex, targetRow.keys.length)`
 * for `up`/`down`, never wrap, and leave an emptied source row in place.
 *
 * Same splice discipline as the IR twin, and for the same FR-021 reason: the
 * EXISTING wire object is spliced out and back in, never rebuilt. In the raw
 * path that matters even more than in the IR one — a rebuilt object would drop
 * every wire field this applier does not know about, which is precisely the
 * Case B fidelity promise (spec 035) the whole raw path exists to keep.
 *
 * Returns false when the move would leave the layer, having changed nothing.
 */
function applyMove(resolved: ResolvedMainKey, direction: MoveKeyOp["direction"]): boolean {
  const { row, keyIndex, layerRows, rowIndex } = resolved;

  if (direction === "left" || direction === "right") {
    const target = direction === "left" ? keyIndex - 1 : keyIndex + 1;
    if (target < 0 || target >= row.keys.length) return false;
    const [node] = row.keys.splice(keyIndex, 1);
    row.keys.splice(target, 0, node as RawKey);
    return true;
  }

  const targetRow = layerRows[direction === "up" ? rowIndex - 1 : rowIndex + 1];
  if (!targetRow) return false;
  const [node] = row.keys.splice(keyIndex, 1);
  targetRow.keys.splice(Math.min(keyIndex, targetRow.keys.length), 0, node as RawKey);
  return true;
}

function applyRemove(resolved: ResolvedMainKey, op: RemoveKeyOp): void {

  const removedKey = resolved.key;
  resolved.row.keys.splice(resolved.keyIndex, 1);

  // "reflow": leave the freed width as trailing padding (#2360) — mirrors
  // applyKeyEditsToLayout.ts's leaveTrailingPadding exactly; see its own
  // comment for why a spacer, why it grows, and why a blank is never grown.
  // The removed key itself is passed (not just its numbers): the PR #2583
  // modifier narrowing needs its id — a removed modifier is not a regular
  // key for the cap's "regular width", and a removed key's nextlayer never
  // makes it one either.
  if (op.outcome === "reflow") {
    leaveTrailingPadding(resolved.row, removedKey, resolved.layerRows, resolved.rowIndex);
    return;
  }

  // "drop": nothing — the row simply has one fewer key (the Code tab
  // diff's scaffolding outcome; see RemoveKeyOp).
  if (op.outcome === "drop") return;

  // "redistribute": no width writes without a removed width to free — no
  // implicit default (mirrors applyKeyEditsToLayout.ts's
  // redistributeFreedWidth exactly; see module docstring).
  const removedWidth = toWireNumber(removedKey["width"]);
  if (op.outcome !== "redistribute" || !removedWidth) return;

  const remaining = resolved.row.keys;
  if (remaining.length === 0) return;
  const share = removedWidth / remaining.length;
  for (const key of remaining) {
    const current = toWireNumber(key["width"]) ?? 0;
    key["width"] = current + share;
  }
}

/**
 * Project a wire key onto the shared reflow geometry: wire numbers are
 * string-or-number tolerant (`toWireNumber`), exactly as `applyRemove`
 * already reads them — so a wire `"100"` and an IR `100` mean the same
 * thing to `modifierReflowSpacerWidth`. Absent values stay absent (the
 * conditional spreads), matching how Case A passes `TouchKeyIR` straight
 * through: an absent width still contributes its render-time default.
 */
function toReflowGeometry(key: RawKey): ReflowKeyGeometry {
  const sp = toWireNumber(key["sp"]);
  const width = toWireNumber(key["width"]);
  const pad = toWireNumber(key["pad"]);
  return {
    id: key.id ?? "",
    ...(sp !== undefined ? { sp } : {}),
    ...(width !== undefined ? { width } : {}),
    ...(pad !== undefined ? { pad } : {}),
    ...(key.nextlayer !== undefined ? { nextlayer: key.nextlayer } : {}),
  };
}

/**
 * Case B's twin of `applyKeyEditsToLayout.ts`'s `leaveTrailingPadding`
 * (#2360): append a `T_SPACER` key carrying the removed key's `width`/`pad`
 * at the end of the row — or grow the trailing spacer already there — so
 * the row keeps its total width and no remaining key stretches. Only the
 * removed key's EXPLICIT geometry is written; an absent width/pad still
 * contributes its default at render time, exactly as the removed key did.
 * A no-op when the row is left empty. The `sp`/`id` pairing comes from
 * {@link proposeSuppressFields} (`"spacer"`), never a hand-rolled literal.
 *
 * One exception (PR #2583 follow-up to #2360): when the row's last
 * remaining key is a modifier key, it may absorb freed width up to — but
 * not reaching — 3x a regular key's width, and only the excess beyond the
 * cap goes into the trailing spacer, as `width` with an explicit `pad: 0`
 * (so the spacer contributes exactly the excess — an absent pad would add
 * the 15 default). The cap itself is the shared
 * {@link modifierReflowSpacerWidth}; this function only decides the
 * spacer's shape, exactly as its Case A twin does.
 */
function leaveTrailingPadding(
  row: RawKeyRow,
  removedKey: RawKey,
  layerRows: RawKeyRow[],
  rowIndex: number,
): void {
  const remaining = row.keys;
  if (remaining.length === 0) return;
  const { spClass, sentinelId } = proposeSuppressFields("spacer");
  const last = remaining[remaining.length - 1]!;
  const removedWidth = toWireNumber(removedKey["width"]);
  const removedPad = toWireNumber(removedKey["pad"]);
  if (toWireNumber(last["sp"]) === spClass) {
    last["width"] =
      (toWireNumber(last["width"]) ?? DEFAULT_KEY_WIDTH_PCT) +
      (removedWidth ?? DEFAULT_KEY_WIDTH_PCT);
    last["pad"] =
      (toWireNumber(last["pad"]) ?? DEFAULT_KEY_PAD_PCT) +
      (removedPad ?? DEFAULT_KEY_PAD_PCT);
    return;
  }
  const modifierSpacer = modifierReflowSpacerWidth(
    remaining.map(toReflowGeometry),
    toReflowGeometry(removedKey),
    layerRows.filter((_, i) => i !== rowIndex).map((r) => r.keys.map(toReflowGeometry)),
  );
  if (modifierSpacer !== undefined) {
    if (modifierSpacer > 0) {
      const spacer: RawKey = { id: sentinelId };
      spacer["sp"] = spClass;
      // No `text`: a spacer renders nothing, and the parser leaves `text`
      // undefined when the wire value is absent — so Case A's IR twin (which
      // writes no `text` either) re-parses to the same key.
      // `pad: 0` is explicit, not absent: the spacer must contribute exactly
      // `modifierSpacer` to the row total (see the Case A twin).
      spacer["width"] = modifierSpacer;
      spacer["pad"] = 0;
      remaining.push(spacer);
    }
    return;
  }
  const spacer: RawKey = { id: sentinelId };
  spacer["sp"] = spClass;
  // No `text`: a spacer renders nothing, and the parser leaves `text`
  // undefined when the wire value is absent — so Case A's IR twin (which
  // writes no `text` either) re-parses to the same key.
  if (removedWidth !== undefined) spacer["width"] = removedWidth;
  if (removedPad !== undefined) spacer["pad"] = removedPad;
  remaining.push(spacer);
}

/**
 * Case B's `moveToLayer` — the twin of `applyKeyEditsToLayout.ts`'s
 * `moveToLayer` case, held to the same rules by `applyKeyEdits.twin.test.ts`:
 * splice the EXISTING wire object (never rebuild — Case B fidelity), refuse
 * on id collision, anchor before/after when it resolves on the target layer,
 * else append to the last row.
 */
function applyMoveToLayer(
  view: RawLayoutView,
  resolved: ResolvedMainKey,
  op: MoveToLayerOp,
  warnings: string[],
): void {
  if (op.scope === "family") {
    warnUnresolved(
      warnings,
      op,
      'scope "family" has no shared referent across a layer family for a moveToLayer',
    );
    return;
  }
  const srcParts = parseTouchKeyAddress(op.address);
  if (srcParts === undefined) {
    warnUnresolved(warnings, op, "malformed source address");
    return;
  }
  const platform = view.platforms.find((p) => p.id === srcParts.platform);
  if (platform === undefined) {
    warnUnresolved(warnings, op, `platform "${srcParts.platform}" not found`);
    return;
  }
  const targetLayer = platform.layers.find((l) => l.id === op.toLayer);
  if (targetLayer === undefined) {
    warnUnresolved(warnings, op, `target layer "${op.toLayer}" not found`);
    return;
  }
  if (resolved.layerRows === targetLayer.rows) {
    warnUnresolved(warnings, op, `target layer "${op.toLayer}" is the key's own layer — no change`, "no-change");
    return;
  }
  // An id-less spacer on the target layer never collides: undefined ===
  // undefined would false-collide with an id-less moved/copied key.
  const collides = targetLayer.rows.some((r) =>
    r.keys.some((k) => k.id !== undefined && k.id === resolved.key.id),
  );
  if (collides) {
    warnUnresolved(
      warnings,
      op,
      `target layer "${op.toLayer}" already has a key with id "${resolved.key.id}"`,
    );
    return;
  }
  // Splice out first, so a stale anchor pointing at the moved key itself
  // falls back to append instead of inserting the key next to itself.
  const [moved] = resolved.row.keys.splice(resolved.keyIndex, 1);
  if (moved === undefined) {
    warnUnresolved(warnings, op, "source key not found");
    return;
  }
  let inserted = false;
  if (op.anchorAddress !== undefined) {
    const anchor = resolveMainRawKey(view, op.anchorAddress);
    if (anchor !== undefined && anchor.layerRows === targetLayer.rows) {
      const at = anchor.keyIndex + (op.position === "after" ? 1 : 0);
      anchor.row.keys.splice(at, 0, moved);
      inserted = true;
    } else {
      warnings.push(
        `[key-edit-apply-raw] op #${op.seq} (moveToLayer) at "${op.address}": anchor "${op.anchorAddress}" did not resolve on layer "${op.toLayer}" — appended instead`,
      );
    }
  }
  if (!inserted) {
    const lastRow = targetLayer.rows[targetLayer.rows.length - 1];
    if (lastRow === undefined) {
      targetLayer.rows.push({ keys: [moved] });
    } else {
      lastRow.keys.push(moved);
    }
  }
}

/**
 * Case B's `copyToLayer` — the twin of `applyKeyEditsToLayout.ts`'s
 * `copyToLayer` case, held to the same rules by `applyKeyEdits.twin.test.ts`:
 * deep-clone the source wire object (never rebuild — Case B fidelity),
 * refuse on id collision, anchor before/after when it resolves on the
 * target layer, else append to the last row. The source key is NOT spliced
 * out. Raw JSON carries no `nodeId`, so the clone needs no fresh one (the
 * IR twin mints one; the twin test compares modulo `nodeId`).
 */
function applyCopyToLayer(
  view: RawLayoutView,
  resolved: ResolvedMainKey,
  op: CopyToLayerOp,
  warnings: string[],
): void {
  if (op.scope === "family") {
    warnUnresolved(
      warnings,
      op,
      'scope "family" has no shared referent across a layer family for a copyToLayer',
    );
    return;
  }
  const srcParts = parseTouchKeyAddress(op.address);
  if (srcParts === undefined) {
    warnUnresolved(warnings, op, "malformed source address");
    return;
  }
  const platform = view.platforms.find((p) => p.id === srcParts.platform);
  if (platform === undefined) {
    warnUnresolved(warnings, op, `platform "${srcParts.platform}" not found`);
    return;
  }
  const targetLayer = platform.layers.find((l) => l.id === op.toLayer);
  if (targetLayer === undefined) {
    warnUnresolved(warnings, op, `target layer "${op.toLayer}" not found`);
    return;
  }
  if (resolved.layerRows === targetLayer.rows) {
    warnUnresolved(warnings, op, `target layer "${op.toLayer}" is the key's own layer — no change`, "no-change");
    return;
  }
  // An id-less spacer on the target layer never collides: undefined ===
  // undefined would false-collide with an id-less moved/copied key.
  const collides = targetLayer.rows.some((r) =>
    r.keys.some((k) => k.id !== undefined && k.id === resolved.key.id),
  );
  if (collides) {
    warnUnresolved(
      warnings,
      op,
      `target layer "${op.toLayer}" already has a key with id "${resolved.key.id}"`,
    );
    return;
  }
  // Deep-clone the whole wire object — sub-keys, geometry, provenance and
  // every other field travel, so the clone cannot silently drop a field the
  // IR twin carries.
  const copied: RawKey = structuredClone(resolved.key);
  let inserted = false;
  if (op.anchorAddress !== undefined) {
    const anchor = resolveMainRawKey(view, op.anchorAddress);
    if (anchor !== undefined && anchor.layerRows === targetLayer.rows) {
      const at = anchor.keyIndex + (op.position === "after" ? 1 : 0);
      anchor.row.keys.splice(at, 0, copied);
      inserted = true;
    } else {
      warnings.push(
        `[key-edit-apply-raw] op #${op.seq} (copyToLayer) at "${op.address}": anchor "${op.anchorAddress}" did not resolve on layer "${op.toLayer}" — appended instead`,
      );
    }
  }
  if (!inserted) {
    const lastRow = targetLayer.rows[targetLayer.rows.length - 1];
    if (lastRow === undefined) {
      targetLayer.rows.push({ keys: [copied] });
    } else {
      lastRow.keys.push(copied);
    }
  }
}

/**
 * Case B's create half of `setSubKey`'s upsert (spec 065 T042, FR-026) — the
 * twin of `applyKeyEditsToLayout.ts`'s `appendSubKey`.
 *
 * `sk`/`multitap` append; `flick` sets its direction. The new entry is built
 * through the SAME `writeEditableFields` every other write here goes through,
 * so a created sub-key and an edited one carry exactly the same wire shape —
 * which is what lets the twin test compare the two appliers structurally after
 * an add.
 */
function appendRawSubKey(
  mainKey: RawKey,
  sub: SubKeyRef,
  fields: Partial<EditableKeyFields>,
): void {
  const created: RawSubKey = {};
  writeEditableFields(
    created as EditableRawTarget,
    applyFieldSemantics({ id: sub.id, text: "", sp: 0 }, fields),
  );

  if (sub.kind === "flick") {
    mainKey.flick = { ...(mainKey.flick ?? {}), [sub.id]: created };
    return;
  }
  const existing = mainKey[sub.kind] ?? [];
  mainKey[sub.kind] = [...existing, created];
}

function describeSub(sub: SubKeyRef): string {
  return `${sub.kind}:${sub.id}`;
}

function removeResolvedSubKey(
  mainKey: RawKey,
  subLoc: SubKeyLocation<AddressableRawKey>,
): void {
  if (subLoc.collection === "flick") {
    if (mainKey.flick) {
      delete mainKey.flick[subLoc.direction];
      if (Object.keys(mainKey.flick).length === 0) delete mainKey.flick;
    }
    return;
  }
  const arr = mainKey[subLoc.collection];
  if (Array.isArray(arr)) {
    arr.splice(subLoc.index, 1);
    if (arr.length === 0) delete mainKey[subLoc.collection];
  }
}

function warnUnresolved(
  warnings: string[],
  op: KeyEditOperation,
  reason: string,
  outcome: "orphaned" | "no-change" = "orphaned",
): void {
  warnings.push(
    `[key-edit-apply-raw] op #${op.seq} (${op.kind}) at "${op.address}": ${reason} — skipped`,
  );
  if (outcome === "orphaned") (warnings as Partial<WarningLog>).orphaned?.push(op);
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Apply a {@link KeyEditOperation} list, in order, directly onto a copy of
 * the raw `.keyman-touch-layout` JSON string. Pure — the input string is
 * never modified; returns a new JSON string plus per-operation warnings for
 * anything that failed to resolve.
 *
 * @param rawJson Raw `.keyman-touch-layout` JSON string from the working copy.
 * @param ops     The committed key edit operations, in commit order.
 */
export function applyKeyEditsToRawJson(
  rawJson: string,
  ops: readonly KeyEditOperation[],
): ApplyKeyEditsToRawJsonResult {
  const warnings = newWarningLog();
  if (ops.length === 0) return { json: rawJson, warnings: [], orphaned: [] };

  const layout = parseTouchLayoutDocument(rawJson);
  const view = buildLayoutView(layout);

  for (const op of ops) {
    const resolved = resolveMainRawKey(view, op.address);
    if (!resolved) {
      warnUnresolved(warnings, op, "address does not resolve against the current layout");
      continue;
    }

    switch (op.kind) {
      case "set": {
        const current = readEditableFields(resolved.key);
        writeEditableFields(resolved.key, applyFieldSemantics(current, op.fields));
        break;
      }
      case "rename": {
        const current = readEditableFields(resolved.key);
        writeEditableFields(resolved.key, applyFieldSemantics(current, { id: op.toId }));
        break;
      }
      case "suppress": {
        // Shared, exactly once, in keyEditOps.ts (FR-029b) — see the module
        // docstring's "What is shared with Case A" section.
        const current = readEditableFields(resolved.key);
        const semantics = applySuppressSemantics(current, op);
        if (!semantics.ok) {
          warnUnresolved(
            warnings,
            op,
            `sentinelId "${op.sentinelId}" is not a reserved ruleless sentinel`,
            "no-change",
          );
          break;
        }
        writeEditableFields(resolved.key, semantics.fields);
        break;
      }
      case "add": {
        applyAdd(resolved, op);
        break;
      }
      case "remove": {
        applyRemove(resolved, op);
        break;
      }
      case "move": {
        if (op.scope === "family") {
          warnUnresolved(
            warnings,
            op,
            'scope "family" has no shared referent across a layer family for a move',
          );
          break;
        }
        if (!applyMove(resolved, op.direction)) {
          // A boundary, not a failure — see the IR twin's own comment.
          warnUnresolved(warnings, op, `no room to move "${op.direction}"`, "no-change");
        }
        break;
      }
      case "moveToLayer": {
        applyMoveToLayer(view, resolved, op, warnings);
        break;
      }
      case "copyToLayer": {
        applyCopyToLayer(view, resolved, op, warnings);
        break;
      }
      case "setSubKey": {
        const subLoc = resolveSubKeyEntry(resolved.key as unknown as AddressableRawKey, op.sub);
        if (!subLoc) {
          // UPSERT (spec 065 T042, FR-026) — see the IR twin's own comment for
          // why the spec-063 warn-and-skip behaviour this replaced no longer
          // holds: key mode must be able to ADD a longpress, multitap or flick,
          // through the existing operations on the one overlay.
          appendRawSubKey(resolved.key, op.sub, op.fields);
          break;
        }
        const subKey = subLoc.key as unknown as RawSubKey;
        writeEditableFields(subKey, applyFieldSemantics(readEditableFields(subKey), op.fields));
        break;
      }
      case "removeSubKey": {
        const subLoc = resolveSubKeyEntry(resolved.key as unknown as AddressableRawKey, op.sub);
        if (!subLoc) {
          warnUnresolved(
            warnings,
            op,
            `sub-key "${describeSub(op.sub)}" not found on the resolved key`,
          );
          break;
        }
        removeResolvedSubKey(resolved.key, subLoc);
        break;
      }
    }
  }

  return { json: serializeTouchLayoutDocument(layout), warnings: [...warnings], orphaned: warnings.orphaned };
}
