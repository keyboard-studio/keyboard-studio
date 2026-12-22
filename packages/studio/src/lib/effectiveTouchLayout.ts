// effectiveTouchLayout -- the one owner of "what touch layout does this working
// copy have right now" (Copy mode). The live preview, the completion gate and
// the completion effect (the layout the download is projected from) all ask
// here, instead of each re-assembling the seed case, the R11 emission gate, the
// inherited filter, the reseed strip and the deletion/key-edit folds in the
// order projectWorkingCopyVfs happens to run them.
//
// Stages, in projection order (projectWorkingCopyVfs steps 0, 1.5/1.6, 1.7):
//
//   1. deriveTouchEmission   -- inherited filter, Entity-5 seed-source default,
//        R10 reseed strip, R11 emission gate, buildTouchLayoutJson. This is the
//        text the projection injects at step 0 (`touchLayoutJson`); the
//        completion effect stores exactly this. null = "emit nothing".
//   2. deriveTouchSeed       -- the seed layout BEFORE Phase E edits, for "is it
//        already in the layout" detection and as the gate's fallback when
//        nothing is emitted; rawSeed keeps deleted methods so they can be named.
//   3. effectiveTouchLayout  -- emission (with the method deletions of step 1.6
//        applied) or the seed, then the committed key-edit overlay (step 1.7).
//
// TouchGallery calls these stages from separate memos (so a Phase E edit does not
// re-derive the seed); `effectiveTouchLayout` composes them in the same order and
// is what the parity test compares with the projected download. The stage order
// is therefore still held by the gallery's memo dependencies, not by one call.
//
// Open mode (the file IS the layout) is not derived here: nothing is replayed
// over a file the author opened, so those callers keep reading it directly.

import type { KeyboardIR, TouchAssignment, TouchLayoutIR, VirtualFS } from "@keyboard-studio/contracts";
import {
  applyTouchKeycapRemovalsToLayout,
  applyTouchKeycapRemovalsToRawJson,
  parseTouchLayout,
  replayKeyEditOverlay,
  type DesktopModifications,
  type KeyEditOperation,
  type KeyEditOverlay,
} from "@keyboard-studio/engine";
import { buildTouchLayoutJson, deriveSeedLayout, type BuildTouchLayoutJsonOpts } from "./buildTouchLayoutJson.ts";
import { resolveStartTouchJson } from "./resolveStartTouchJson.ts";
import {
  resolveTouchSeedSource,
  shouldEmitTouchLayout,
  type TouchSeedSourceChoice,
} from "./touchEmission.ts";

/** What every stage derives from. */
export interface TouchLayoutSource {
  /** Post-lockDesktop snapshot; null until instantiation has run. */
  startIr: KeyboardIR | null;
  /** The starting point's files, for the shipped touch layout. */
  startVfs: VirtualFS | null;
  /** Hardware-layout work the seed replays (carve removals + Phase C placements). */
  mods: DesktopModifications;
  /** The author's stored fork choice; null falls back to the Entity-5 default. */
  seedSource: TouchSeedSourceChoice | null;
}

/** The seed case: the resolved source, and the shipped layout only when it applies (R10). */
function resolveSeed(source: TouchLayoutSource): BuildTouchLayoutJsonOpts {
  const shipped = resolveStartTouchJson(source.startVfs);
  const seedSource = resolveTouchSeedSource(source.seedSource, shipped !== undefined);
  return {
    ...(seedSource !== "reseed-from-desktop" && shipped !== undefined ? { baseTouchJson: shipped } : {}),
    mods: source.mods,
    seedSource,
  };
}

/** An assignment with at least one real (non-inherited) mechanism is an edit. */
const isRealEdit = (a: TouchAssignment): boolean => a.mechanisms.some((m) => m.patternId !== "touch_inherited");

/** The Phase E assignments that are real edits: drops `touch_inherited` placeholders. */
export function realTouchEdits(assignments: Iterable<TouchAssignment>): TouchAssignment[] {
  return [...assignments].filter(isRealEdit);
}

export interface TouchEmission {
  /** The touch layout text to inject, or null when nothing is emitted. */
  json: string | null;
  warnings: string[];
}

/**
 * The text the projection injects as `touchLayoutJson` (before method
 * deletions, which the projection applies itself at step 1.6). `edits` must
 * already be the real edits ({@link realTouchEdits}); the R11 gate counts them.
 */
export function deriveTouchEmission(source: TouchLayoutSource, edits: readonly TouchAssignment[]): TouchEmission {
  if (source.startIr === null) return { json: null, warnings: [] };
  const opts = resolveSeed(source);
  if (!shouldEmitTouchLayout(opts.seedSource, source.mods, edits.length > 0)) return { json: null, warnings: [] };
  return buildTouchLayoutJson(source.startIr, edits, opts);
}

export interface TouchSeed {
  /** The seed with desktop mods replayed, and NOT the method deletions. */
  rawSeed: TouchLayoutIR;
  /** `rawSeed` with the author's method deletions applied. */
  seed: TouchLayoutIR;
}

/**
 * The seed layout with desktop mods replayed, before Phase E edits and method
 * deletions. Null until there is a starting IR. Independent of the author's
 * deletions on purpose, so the restore affordance can still name a deleted method.
 */
export function deriveRawTouchSeed(source: TouchLayoutSource): TouchLayoutIR | null {
  if (source.startIr === null) return null;
  return deriveSeedLayout(source.startIr, resolveSeed(source)).layout;
}

/** A seed with the author's method deletions applied. */
export function withoutDeletedTouchMethods(rawSeed: TouchLayoutIR, deletedTouchKeyIds: ReadonlySet<string>): TouchLayoutIR {
  return applyTouchKeycapRemovalsToLayout(rawSeed, deletedTouchKeyIds).layout;
}

/** Both seed forms. */
export function deriveTouchSeed(source: TouchLayoutSource, deletedTouchKeyIds: ReadonlySet<string>): TouchSeed | null {
  const rawSeed = deriveRawTouchSeed(source);
  return rawSeed === null ? null : { rawSeed, seed: withoutDeletedTouchMethods(rawSeed, deletedTouchKeyIds) };
}

/** The emission with the method deletions applied, as the preview shows it. */
export function applyTouchDeletionsToEmission(emission: TouchEmission, deletedTouchKeyIds: ReadonlySet<string>): TouchEmission {
  if (emission.json === null) return emission;
  return {
    json: applyTouchKeycapRemovalsToRawJson(emission.json, deletedTouchKeyIds).json,
    warnings: emission.warnings,
  };
}

/**
 * The layout the lint, the completion gate and the key grid audit: the emitted
 * layout when something is emitted, else the seed. A emitted text that cannot be
 * parsed falls back to the seed.
 */
export function gateTouchLayout(emittedJson: string | null, seed: TouchLayoutIR | null, onError?: (err: unknown) => void): TouchLayoutIR | null {
  if (emittedJson === null) return seed;
  try {
    return parseTouchLayout(emittedJson);
  } catch (err) {
    onError?.(err);
    return seed;
  }
}

export interface FoldedTouchLayout {
  layout: TouchLayoutIR | null;
  /** Key edits whose address no longer resolves (FR-036e); not applied. */
  orphaned: readonly KeyEditOperation[];
}

/** Fold the committed key-edit overlay onto a layout (step 1.7). */
export function foldKeyEdits(layout: TouchLayoutIR | null, overlay: KeyEditOverlay): FoldedTouchLayout {
  if (layout === null || overlay.ops.length === 0) return { layout, orphaned: [] };
  const { layout: folded, orphaned } = replayKeyEditOverlay(layout, overlay);
  return { layout: folded, orphaned };
}

export interface EffectiveTouchLayout extends FoldedTouchLayout {
  /** The text the projection injects, before method deletions (see {@link deriveTouchEmission}). */
  emission: TouchEmission;
  /** The emission with method deletions applied: the text the preview shows. */
  shown: TouchEmission;
  seed: TouchSeed | null;
  /** The layout the lint, gate and key grid audit, before the key-edit fold. */
  gate: TouchLayoutIR | null;
}

/**
 * The effective touch layout: every stage above, composed in projection order.
 * The ONE composition the preview calls (TouchGallery, in a single memo); the
 * completion effect stores its `emission`; the projection injects that text and
 * applies deletions and key edits itself, on the raw document, in the same order
 * (parity-tested against this). `onError` reports a stage that threw; that stage
 * degrades (no seed, unparsed emission falls back to the seed, no fold).
 */
export function effectiveTouchLayout(input: {
  source: TouchLayoutSource;
  assignments: readonly TouchAssignment[];
  deletedTouchKeyIds: ReadonlySet<string>;
  keyEditOverlay: KeyEditOverlay;
  onError?: (stage: "seed" | "gate" | "keyEdits", err: unknown) => void;
}): EffectiveTouchLayout {
  const { source, deletedTouchKeyIds, keyEditOverlay, onError } = input;
  const emission = deriveTouchEmission(source, realTouchEdits(input.assignments));
  let seed: TouchSeed | null = null;
  try {
    seed = deriveTouchSeed(source, deletedTouchKeyIds);
  } catch (err) {
    onError?.("seed", err);
  }
  const shown = applyTouchDeletionsToEmission(emission, deletedTouchKeyIds);
  const gate = gateTouchLayout(shown.json, seed?.seed ?? null, (err) => onError?.("gate", err));
  let folded: FoldedTouchLayout;
  try {
    folded = foldKeyEdits(gate, keyEditOverlay);
  } catch (err) {
    onError?.("keyEdits", err);
    folded = { layout: gate, orphaned: [] };
  }
  return { emission, shown, seed, gate, ...folded };
}
