// touchAssignmentDraft -- the touch step's character-placement rules, as pure
// functions over the draft (character -> TouchAssignment).
//
// These were closures inside TouchGallery. They live here so the copy path (the
// in-progress `charTouch` draft) and the update path (the same placements written
// into the touch file) apply ONE set of rules, and so the rules are tested
// without rendering the gallery. Nothing here reads a store, holds state or
// touches a file; `touchPlacementEdits.ts` carries these rules through the write
// port.
//
// Rules (hold for every caller):
//  - No entry for `char` -> a new single-mechanism assignment.
//  - `touch_inherited` is mutually exclusive with a real method: appending it to a
//    character that already has a real one is a no-op.
//  - A ref that equals one the character already has is a no-op (never a duplicate chip).
//  - A real method REPLACES an inherited-only placeholder.
//  - Otherwise the ref is appended.

import type { MechanismRef, TouchAssignment } from "@keyboard-studio/contracts";
import { resolveTouchLayerId, touchLayerForChar } from "@keyboard-studio/engine";
import type { CasePairProposal } from "./casePairCompanion.ts";
import type { SiblingAccentPlacement } from "./siblingAccents.ts";

export type TouchDraft = Map<string, TouchAssignment>;

/** A character and the mechanism to place on it. */
export interface TouchPlacement {
  char: string;
  ref: MechanismRef;
}

// Selectable methods in the chooser. `touch_inherited` is intentionally NOT a
// chooser option: a character already reachable on the seed layout is shown
// read-only via the "Existing methods" section and needs no click to keep. The
// pattern-apply engine still understands the touch_inherited patternId for a
// draft persisted from a prior build of this gallery.
export type TouchMethod =
  | "touch_key_replace"
  | "longpress_alternates"
  | "flick_gestures"
  | "multitap";

/**
 * Slot values with an absent `layer` filled in as `"default"`.
 *
 * Both appliers treat an absent `layer` as `"default"`, and equality here has
 * to agree or the compatibility guarantee leaks: a ref stored in a draft
 * BEFORE the `layer` slot existed carries `{baseKey, char}`, while a freshly
 * built one carries `{baseKey, char, layer: "default"}`. Comparing raw key
 * sets would call those distinct and duplicate the chip on every revisit.
 * `{K_A, a-acute, default}` vs `{K_A, A-acute, shift}` stay correctly distinct.
 */
export function normalizeTouchSlots(slots: Record<string, string> | undefined): Record<string, string> {
  const base = slots ?? {};
  // Only mechanisms that actually carry a host key participate in layer
  // targeting; `touch_inherited` has no slotValues at all and must not gain
  // a phantom one.
  if (base["hostKey"] === undefined) return base;
  return base["layer"] === undefined ? { ...base, layer: resolveTouchLayerId(base) } : base;
}

/**
 * Pure mechanism builder. Always writes the RESOLVED physical key into
 * slotValues.hostKey (the pattern slot name), never the raw "__custom__"
 * sentinel or unresolved typed text. Returns null when `resolvedBaseKey` is
 * null, so the invariant is enforced here rather than only by the canApply gate
 * at the call site.
 */
export function buildTouchMechanismRef(
  method: TouchMethod,
  resolvedBaseKey: string | null,
  flickDirection: string,
  char: string,
  // Explicit touch-layer target for the layer combo builder, shared by all four
  // methods. Absent (or "") falls back to the case-derived default below.
  explicitLayer?: string,
): MechanismRef | null {
  if (resolvedBaseKey === null) return null;
  const hk = resolvedBaseKey;
  // An absent `layer` means "default" to both appliers, but writing it
  // explicitly is what makes `{K_A, a-acute, default}` and `{K_A, A-acute, shift}`
  // two distinct refs under mechanismRefEquals, which is exactly the distinction
  // a case pair needs.
  const layer = explicitLayer !== undefined && explicitLayer !== "" ? explicitLayer : touchLayerForChar(char);
  if (method === "longpress_alternates") {
    return { patternId: "longpress_alternates", slotValues: { hostKey: hk, char, layer } };
  }
  if (method === "flick_gestures") {
    return { patternId: "flick_gestures", slotValues: { hostKey: hk, direction: flickDirection, char, layer } };
  }
  if (method === "touch_key_replace") {
    return { patternId: "touch_key_replace", slotValues: { hostKey: hk, char, layer } };
  }
  // multitap
  return { patternId: "multitap", slotValues: { hostKey: hk, char, layer } };
}

/**
 * Structural equality for a MechanismRef: same `patternId` and the same
 * `slotValues` (compared by key set + per-key value, order-independent).
 * Deliberately not `JSON.stringify`: key order in `slotValues` is not
 * semantically meaningful.
 */
export function mechanismRefEquals(a: MechanismRef, b: MechanismRef): boolean {
  if (a.patternId !== b.patternId) return false;
  const aSlots = normalizeTouchSlots(a.slotValues);
  const bSlots = normalizeTouchSlots(b.slotValues);
  const aKeys = Object.keys(aSlots);
  const bKeys = Object.keys(bSlots);
  if (aKeys.length !== bKeys.length) return false;
  return aKeys.every((key) => aSlots[key] === bSlots[key]);
}

/** Append `ref` to `char`'s mechanisms in `prev` (a new Map; see the rules above). */
export function appendMechanism(prev: TouchDraft, char: string, ref: MechanismRef): Map<string, TouchAssignment> {
  const next = new Map(prev);
  const existing = next.get(char);
  if (existing === undefined) {
    next.set(char, { scope: "individual", target: char, modality: "touch", mechanisms: [ref], source: "user" });
    return next;
  }
  const hasRealMechanism = existing.mechanisms.some((m) => m.patternId !== "touch_inherited");
  if (ref.patternId === "touch_inherited" && hasRealMechanism) return next;
  if (existing.mechanisms.some((m) => mechanismRefEquals(m, ref))) return next;
  if (
    ref.patternId !== "touch_inherited" &&
    existing.mechanisms.length === 1 &&
    existing.mechanisms[0]?.patternId === "touch_inherited"
  ) {
    next.set(char, { ...existing, mechanisms: [ref] });
    return next;
  }
  next.set(char, { ...existing, mechanisms: [...existing.mechanisms, ref] });
  return next;
}

/** Place every placement, in order, on `draft`. */
export function placeMechanisms(draft: TouchDraft, placements: readonly TouchPlacement[]): Map<string, TouchAssignment> {
  let next = new Map(draft);
  for (const p of placements) next = appendMechanism(next, p.char, p.ref);
  return next;
}

/** The assignments of `draft` that carry a real method (an inherited-only placeholder writes nothing). */
export function realAssignments(draft: TouchDraft): TouchAssignment[] {
  return [...draft.values()].filter((a) => a.mechanisms.some((m) => m.patternId !== "touch_inherited"));
}

/**
 * The assignments that writing `placements` into the touch file adds: placed on
 * an empty draft (so the rules above dedupe the batch against itself) and with the
 * placeholder-only entries dropped. Empty means there is nothing to write.
 */
export function assignmentsToWrite(placements: readonly TouchPlacement[]): TouchAssignment[] {
  return realAssignments(placeMechanisms(new Map(), placements));
}

/**
 * Remove exactly the one mechanism at `idx` of `char`'s mechanisms. A character
 * left with none is dropped from the draft. Never cascades into a sibling-accent
 * group: those are independent long-press alternates.
 */
export function removeMechanism(draft: TouchDraft, char: string, idx: number): TouchDraft {
  const existing = draft.get(char);
  if (existing === undefined) return draft;
  const nextMechanisms = existing.mechanisms.filter((_, i) => i !== idx);
  const next = new Map(draft);
  if (nextMechanisms.length === 0) next.delete(char);
  else next.set(char, { ...existing, mechanisms: nextMechanisms });
  return next;
}

/**
 * Strip every bulk-added longpress mechanism for `members` on `baseKey` from the
 * draft (dropping any member left with no mechanisms). Touches ONLY the
 * longpress_alternates mechanism on that host key, never another method a member
 * might also carry.
 */
export function stripBulkMembers(draft: TouchDraft, members: readonly string[], baseKey: string): Map<string, TouchAssignment> {
  const next = new Map(draft);
  for (const member of members) {
    const existing = next.get(member);
    if (existing === undefined) continue;
    const kept = existing.mechanisms.filter((m) => {
      const slots = normalizeTouchSlots(m.slotValues);
      return !(m.patternId === "longpress_alternates" && slots["hostKey"] === baseKey);
    });
    if (kept.length === existing.mechanisms.length) continue;
    if (kept.length === 0) next.delete(member);
    else next.set(member, { ...existing, mechanisms: kept });
  }
  return next;
}

export type TouchCasePair = Extract<CasePairProposal, { mechanism: "touch" }>;

/** The capital's placement a confirmed case pair makes: the base ref, re-pointed at the counterpart. */
export function casePairPlacement(proposal: TouchCasePair): TouchPlacement {
  const { counterpart, baseKey, targetLayer, baseRef } = proposal;
  return {
    char: counterpart,
    ref: {
      patternId: baseRef.patternId,
      slotValues: { ...(baseRef.slotValues ?? {}), char: counterpart, hostKey: baseKey, layer: targetLayer },
    },
  };
}

/**
 * Accept a case pair on the draft. Stale-base guard (FR-008): the placement the
 * proposal was raised for must still be present, by object reference (not by
 * target or index), else the draft is returned as it was. The counterpart is a
 * DIFFERENT character, so it lands in its own entry and cannot interact with the
 * source character's `touch_inherited` exclusivity.
 */
export function acceptCasePair(draft: TouchDraft, proposal: TouchCasePair): TouchDraft {
  const existing = draft.get(proposal.originalChar);
  if (existing === undefined || !existing.mechanisms.includes(proposal.baseRef)) return draft;
  const p = casePairPlacement(proposal);
  return appendMechanism(draft, p.char, p.ref);
}

/** True when `char` already has a mechanism on `baseKey` + `layer` (the "already produced" test). */
export function isProducedOnKeyLayer(draft: TouchDraft, char: string, baseKey: string, layer: string): boolean {
  return (draft.get(char)?.mechanisms ?? []).some((m) => {
    const slots = normalizeTouchSlots(m.slotValues);
    return slots["hostKey"] === baseKey && slots["layer"] === layer;
  });
}

/**
 * The siblings a sibling-accent accept NEWLY adds: one already produced on its
 * target baseKey + layer is skipped (dedupe, the case-pair companion's own
 * "already produced" test) and is not a member of the group.
 */
export function siblingsToPlace(draft: TouchDraft, placements: readonly SiblingAccentPlacement[]): SiblingAccentPlacement[] {
  return placements.filter((p) => !isProducedOnKeyLayer(draft, p.char, p.baseKey, p.layer));
}

/** The longpress placements for `siblings` (one that cannot build a ref is skipped). */
export function siblingPlacements(siblings: readonly SiblingAccentPlacement[]): TouchPlacement[] {
  const out: TouchPlacement[] = [];
  for (const s of siblings) {
    const ref = buildTouchMechanismRef("longpress_alternates", s.baseKey, "", s.char, s.layer);
    if (ref !== null) out.push({ char: s.char, ref });
  }
  return out;
}
