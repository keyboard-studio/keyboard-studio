// buildTouchLayoutJson — shared seed→apply→emit path so preview and output
// cannot drift. Both TouchGallery (live preview) and StudioShell
// (handlePhaseEComplete) call this single function.
//
// ONE implementation, on the raw-document operations (spec 035 R9: the shipped
// JSON stays verbatim outside the edited keys). The only choice is the document
// the replay starts from, made by `opts.seedSource` (spec 035 R4/R10):
//
//   Case B — import & adapt (seedSource === "import-adapt" AND baseTouchJson
//   present): the shipped JSON.
//   Case A — reseed from hardware layout, or the import-adapt fallback when there is
//   no shipped layout: the scaffolded skeleton (shipped touchLayout STRIPPED —
//   R10: scaffoldTouchLayout PRESERVES-AND-AUGMENTS an existing ir.touchLayout,
//   which would carry the copied keyboard's own platforms into a "reseed",
//   US2-AS4), emitted by the codec.
//
// Then, for both: applyDesktopModificationsToRawJson (carve removals + Phase C
// placements, spec 035 R3) → applyTouchAssignmentsToRawJson (Phase E).
//
// Callers must pre-filter `assignments` to exclude `touch_inherited` before
// passing them here; this function does not filter.
//
// This function always derives — it does not decide WHETHER the derived
// layout should be emitted/injected. That gating (spec 035 R11's emission
// matrix) lives in lib/effectiveTouchLayout.ts.
//
// `deriveSeedLayout` is the same seed JSON, before Phase E assignments, parsed
// into a TouchLayoutIR for callers that read the layout (TouchGallery's
// "already in touch layout" detection and its lint/completion-gate fallback).

import {
  buildTouchKeyRuleIndex,
  type KeyboardIR,
  type TouchAssignment,
  type TouchLayoutIR,
} from "@keyboard-studio/contracts";
import {
  applyDesktopModificationsToRawJson,
  applyTouchAssignmentsToRawJson,
  scaffoldTouchLayoutWithDiagnostics,
  emitTouchLayout,
  parseTouchLayout,
  type DesktopModifications,
} from "@keyboard-studio/engine";

export interface BuildTouchLayoutJsonResult {
  /**
   * Wire-format `.keyman-touch-layout` JSON string, ready to inject into VFS.
   * Null when the emit pipeline threw (malformed startIr or engine error) — callers
   * must treat null as "omit the touch layout" rather than injecting an empty file.
   */
  json: string | null;
  /** Diagnostic messages for unmatched host keys or unhandled assignments. */
  warnings: string[];
  /**
   * Characters the seed derivation (Case A only — `scaffoldTouchLayout`)
   * produces that are reachable NOWHERE in the derived layout — not on their
   * own key, the rightalt/numeric layer, or any key's sk[] longpress menu (see
   * `scaffoldTouchLayoutWithDiagnostics`'s `unplacedChars`, a TRUE
   * reachability check, not a log of internal placement decisions). Empty on
   * Case B (raw-JSON splice never runs the scaffolder) or when every
   * produced character is reachable somewhere. Advisory only.
   */
  unplacedChars: string[];
}

export interface BuildTouchLayoutJsonOpts {
  /**
   * Raw shipped `.keyman-touch-layout` JSON string from the base VFS, when the
   * base ships a touch layout. Required (and non-empty) for Case B to run —
   * absent/empty falls back to Case A regardless of `seedSource`.
   */
  baseTouchJson?: string;
  /**
   * Desktop modifications (Phase D carve removals + Phase C letter
   * placements) to replay onto the seed. Replayed on BOTH paths — see
   * spec 035 R3.
   */
  mods: DesktopModifications;
  /**
   * The author's seed-source choice (spec 035 R4). `"reseed-from-desktop"`
   * always takes Case A (with the shipped touchLayout stripped — R10);
   * `"import-adapt"` takes Case B when `baseTouchJson` is present, else falls
   * back to Case A.
   */
  seedSource: "import-adapt" | "reseed-from-desktop";
}

/** The Case A/B routing decision (spec 035 R4/R9/R10), narrowed so the raw
 *  `baseTouchJson` is typed as a non-empty string on the Case B arm — the ONE
 *  place this decision is made, shared by {@link buildTouchLayoutJson} and
 *  {@link deriveSeedLayout} so the two cannot disagree on which case applies. */
type SeedCase = { case: "A" } | { case: "B"; baseTouchJson: string };

function resolveSeedCase(opts: BuildTouchLayoutJsonOpts): SeedCase {
  const { baseTouchJson, seedSource } = opts;
  if (seedSource === "import-adapt" && baseTouchJson) {
    return { case: "B", baseTouchJson };
  }
  return { case: "A" };
}

/**
 * The seed as raw `.keyman-touch-layout` JSON with the desktop modifications
 * (spec 035 R3) replayed, before any Phase E assignments -- ONE path for both
 * seed cases, on the raw-document operations (spec 035 R9 keeps the shipped JSON
 * verbatim outside the edited keys):
 *
 *   Case B (import-adapt with a shipped layout): the shipped JSON, as is.
 *   Case A (reseed, or the import-adapt fallback): the scaffolded skeleton,
 *     emitted. Any shipped `ir.touchLayout` is STRIPPED first (R10):
 *     `scaffoldTouchLayout` preserves-and-augments an existing one, which would
 *     silently carry the copied keyboard's own platforms into a "reseed"
 *     (US2-AS4). Requests the tablet-style skeleton -- the one call site that
 *     does.
 *
 * Spec 104 FR-021: placement replay is resolver-addressed over the rule-bearing
 * IR the seed belongs to.
 */
function buildSeedJson(
  startIr: KeyboardIR,
  opts: BuildTouchLayoutJsonOpts,
): { json: string; warnings: string[]; unplacedChars: string[] } {
  const seedCase = resolveSeedCase(opts);
  if (seedCase.case === "B") {
    const { json, warnings } = applyDesktopModificationsToRawJson(seedCase.baseTouchJson, opts.mods, {
      ir: startIr,
      ruleIndex: buildTouchKeyRuleIndex(startIr),
    });
    // Case B never runs the scaffolder (it splices the shipped raw JSON), so
    // there is nothing for it to spill onto the "extras" grouping.
    return { json, warnings, unplacedChars: [] };
  }
  const { touchLayout: _stripped, ...rest } = startIr;
  const { layout: seed, unplacedChars } = scaffoldTouchLayoutWithDiagnostics(rest, "tablet");
  const { json, warnings } = applyDesktopModificationsToRawJson(emitTouchLayout(seed), opts.mods, {
    ir: rest,
    ruleIndex: buildTouchKeyRuleIndex(rest),
  });
  return { json, warnings, unplacedChars };
}

/**
 * Derive the effective touch seed layout -- the seed up to and including the
 * desktop-modification replay, BEFORE any Phase E touch assignments -- as a
 * `TouchLayoutIR` for callers that read the layout (e.g. "already in touch
 * layout" detection and the lint/completion-gate fallback). It is the parse of
 * the same JSON {@link buildTouchLayoutJson} goes on to edit, so the two cannot
 * disagree on which seed case applies.
 */
export function deriveSeedLayout(
  startIr: KeyboardIR,
  opts: BuildTouchLayoutJsonOpts,
): { layout: TouchLayoutIR; warnings: string[]; unplacedChars: string[] } {
  const { json, warnings, unplacedChars } = buildSeedJson(startIr, opts);
  return { layout: parseTouchLayout(json), warnings, unplacedChars };
}

/**
 * Derive a `.keyman-touch-layout` JSON string from a base KeyboardIR plus an
 * array of Phase E touch assignments. Pure — no side-effects, no VFS writes.
 *
 * @param startIr        Post-lockDesktop IR snapshot (the authoritative base for
 *                      both preview and output — do NOT pass the carve-working IR).
 * @param assignments   Non-inherited touch assignments from Phase E. Callers MUST
 *                      filter out `touch_inherited` entries before calling.
 * @param opts          Desktop-modification replay + seed-source choice — see
 *                      {@link BuildTouchLayoutJsonOpts}.
 */
export function buildTouchLayoutJson(
  startIr: KeyboardIR,
  assignments: ReadonlyArray<TouchAssignment>,
  opts: BuildTouchLayoutJsonOpts,
): BuildTouchLayoutJsonResult {
  try {
    const seed = buildSeedJson(startIr, opts);
    const { json, warnings: assignWarnings } = applyTouchAssignmentsToRawJson(seed.json, assignments);
    return { json, warnings: [...seed.warnings, ...assignWarnings], unplacedChars: seed.unplacedChars };
  } catch (err) {
    return {
      json: null,
      warnings: ["[buildTouchLayoutJson] failed: " + String(err)],
      unplacedChars: [],
    };
  }
}
