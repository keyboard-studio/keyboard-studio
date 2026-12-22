/**
 * collectCharContributors — capability-agnostic contributor discovery for carve cascade-delete.
 *
 * Finds every place in the IR that must be pruned when a set of carved graphemes
 * R is removed (issue #1809, km-lead ruling 2026-09-28):
 *   - ruleNodeIds:  whole-rule delete candidates (a literal context/output element
 *                   tainted by R, or no rows left)
 *   - storeSlotIds: store slot ids to remove ("<storeNodeId>#<i>") — any tainted
 *                   `char` item, input or output side
 *   - locations:    human-readable origin labels for the confirmation dialog
 *   - blocked:      producers that cannot be surgically removed without stranding
 *                   a kept character (multi-char/partial literal runs whose kept
 *                   output chars lack another producer; opaque fragments)
 *   - descriptors:  structured, author-friendly view of the above (spec follow-up —
 *                   engine returns STRUCTURED fields, never a pre-rendered English
 *                   string or a raw internal identifier; the studio composes the
 *                   localized display label). See `ContributorDescriptor` below for
 *                   exactly what's cheaply derivable vs. left absent for a template
 *                   fallback.
 *
 * Two entry points share one core:
 *   - `collectTaintedContributors(ir, carved)` — the set-based core. `carved`
 *     is the carved set R (one aggregated pass over all rules/stores; no
 *     iterated fixpoint — ruling §1, §8).
 *   - `collectCharContributors(ir, targetChar)` — the historical single-character
 *     wrapper (R = { targetChar }), preserving the gallery's per-character
 *     contract.
 *
 * The taint test (ruling §2) replaces exact-NFC matching everywhere: item `s`
 * is tainted by R iff ∃ g ∈ R with NFD(g) a contiguous code-point subsequence
 * of NFD(s). Canonical NFD only — never NFKD. Only `char`-kind items are ever
 * text-tested; `raw`, `deadkey`, `any`, `vkey` items are never text-tested.
 *
 * Design constraints (from km-strategy, treated as requirements):
 *   - CAPABILITY-AGNOSTIC: does not gate on RemovalCapability; a misclassified
 *     RAlt/S-08 duplicate must still be found.
 *   - S-02 TRIGGER RULE EXCLUSION: the `+ deadkeyKey > dk(X)` trigger rule must
 *     NEVER enter the contributor set; only the fan-out rule's single matching
 *     SLOT is a contributor. A trigger rule is detected as: output is exactly one
 *     `{kind:"deadkey"}` element.
 *   - OUTPUT + INPUT STORE SLOTS ("remove everywhere", #525 v2): every tainted
 *     slot index in an output store (`index()`/`outs()`) AND every tainted
 *     slot index in an `any()`-consumed INPUT store is added to `storeSlotIds`
 *     — a character removal must reach every store it appears in, not just the
 *     one it's emitted through. `notany()` stores get a carve-scoped hygiene
 *     nomination (ruling §3): dropping a tainted char from a `notany()` store
 *     is behavior-neutral under carve's closed model (the char can't occur in
 *     context anymore), so tainted `notany()` items are pruned for hygiene.
 *     The general `notany-widens` block in applyStoreSlotRemovals is preserved;
 *     the carve apply path opts in via `carveNotAnyHygiene`. This function only
 *     ever names the DIRECTLY tainted slot on each store; applyStoreSlotRemovals
 *     is still the one that resolves the pairing graph and coordinates the drop
 *     across any OTHER paired store at the same position, so the caller doesn't
 *     need to (and shouldn't) duplicate that resolution here.
 *   - "IS IT A METHOD?" IS NOT "DOES IT DEPEND ON THE CHAR?": these two
 *     questions have separate answers, and conflating them was a shipped
 *     defect. A backspace-reached slot (`any(composed) + [K_BKSP] >
 *     index(comp-dia,1)`, either spelling — see
 *     `contributorInputHasBackspace`) is NOT a producing method, so it is
 *     tagged `producedRole: 'used'` and never surfaces as an "existing
 *     method". But such a store is a DECONSTRUCTION table whose rows exist
 *     only for as long as their characters do, so its slots ARE nominated for
 *     removal. Omitting them instead left the carved character behind in the
 *     store, which kept it inside `buildProducedSet` and so left its keycap
 *     standing in both touch paths — see `carveDependentCombos.test.ts` for
 *     the worked `sil_cameroon_qwerty` `æ` case and the two consumers it
 *     broke. Whole-rule deletion and the `blocked` classification remain
 *     excluded for such rules: the surgical unit is the slot, since the rule's
 *     other rows serve other characters.
 *   - UNREFERENCED STORES: a store DECLARED but referenced by no rule is
 *     invisible to the rule walk, so a carved character would survive there in
 *     the emitted `.kmn` (sil_cameroon_qwerty declares `letter`, `lc` and `uc`
 *     this way — each appears exactly once in the file, its own declaration).
 *     A final sweep nominates those slots. Scoped to ZERO-reference stores
 *     precisely because that makes the drop provably behaviour-neutral (a
 *     `notany()`-consumed store is referenced, so it never lands here — it is
 *     covered by the carve-scoped `notany()` hygiene nomination instead).
 *     System stores (`store.isSystem`) are never nominated — the codec strips
 *     the `&` prefix and flags `isSystem` separately, so a name-prefix check
 *     would be dead code.
 *   - PRODUCED vs. USED (the §0 "used" gate): a rule's `any()`-consumed INPUT
 *     store occurrence of a tainted char is only tagged `producedRole: "used"`
 *     (blue, non-deletable) when that SAME rule does NOT also produce a tainted
 *     char on its output side. A rule that outputs a tainted char is green/
 *     "produced" for it even when a tainted char also happens to sit in that
 *     rule's own input store (e.g. an identity-mapped deadkey combination, or
 *     a fan-out whose input and output stores share an item) — see
 *     `ruleProducesTainted` below, the single predicate both this gate and
 *     the canonical deadkey example (`A + ◌̂ → Â`: green on Â's card, blue on
 *     A's) are decided from.
 *   - WHOLE-RULE DELETE: a rule is a whole-rule-delete candidate when a literal
 *     context/output element is tainted (one unmatchable literal kills the
 *     rule; literals aren't partially rewritable), when its entire NFC output
 *     is tainted, or when it has no rows left. A partially-tainted literal
 *     output goes to `blocked` unless every KEPT output char remains producible
 *     elsewhere (producer guard — a kept, still-typeable character must never
 *     lose a production method).
 *   - OPAQUE FRAGMENTS: RawKmnFragment producers can only be whole-fragment-
 *     deleted; listed in `blocked`.
 */

import type { ContextElement, IRRule, KeyboardIR, StoreItem } from "@keyboard-studio/contracts";
import { collectFromElements, contextHasDirectBackspace, isBackspaceVkeyName } from "@keyboard-studio/contracts";
import { storeHasOuts, withoutOutsStores } from "@keyboard-studio/contracts";
import { elementAtOffset, isDeadkeyOnlyOutput, ruleContextElements } from "../shared/rule-shape.js";
import { analyzeStores, classifyStoreSlotEdit } from "./applyStoreSlotRemovals.js";
import { makeSlotId } from "./slotId.js";
import { buildProducerIndex } from "../ir-query/producerIndex.js";
import type { ProducerIndex } from "../ir-query/producerIndex.js";

// ---------------------------------------------------------------------------
// Public contract (shared with km-frontend — do not deviate)
// ---------------------------------------------------------------------------

export interface CharContributors {
  /**
   * The NFC-normalized carved grapheme(s) this record was computed for —
   * the single target for `collectCharContributors`, the joined R for
   * `collectTaintedContributors`. Prefer `carvedDiagnostics` for per-grapheme
   * detail on the set-based path.
   */
  targetChar: string;
  /**
   * Per-carved-grapheme classification (ruling §5). Mn/Mc/Me → `diacritic`;
   * everything else (incl. Lm/Sk spacing marks) → `base`. Diagnostics ONLY —
   * pruning never branches on it; the taint test is uniform.
   */
  carvedDiagnostics?: { grapheme: string; kind: 'diacritic' | 'base' }[];
  /** nodeIds of whole-rule-delete candidates (tainted literal context/output, or no rows left). */
  ruleNodeIds: string[];
  /** "<storeNodeId>#<index>" output-store slots to remove (one slot per matching position). */
  storeSlotIds: string[];
  /**
   * Parallel, role-tagged view of `storeSlotIds` (spec 051 T006).
   *
   * INVARIANT D1: `storeSlots.map(s => s.slotId)` equals `storeSlotIds`,
   * element-for-element. This is a projection, never a different set.
   *
   * `storeSlotIds` merges input and output slots by design (a removal must reach
   * every store a char appears in), which leaves callers unable to ask "is this
   * slot a PRODUCER?". The collateral guard needs exactly that. Additive rather
   * than a shape change to `storeSlotIds`, which is threaded positionally through
   * `cascadeDelete` and the restore path.
   *
   * A slot reached by both roles (a store any()-consumed in one rule and an
   * index() target in another) is tagged "output" — the producing role dominates,
   * since that is what the guard asks about.
   */
  storeSlots: { slotId: string; role: 'input' | 'output' }[];
  /** Human-readable origin labels for the confirmation dialog. */
  locations: { kind: 'group' | 'pattern' | 'store'; label: string; nodeId: string }[];
  /** Opaque or multi-char producers that cannot be surgically removed. */
  blocked: { reason: string; label: string }[];
  /**
   * Structured, author-friendly view of every contributor — one entry per
   * `ruleNodeIds` element (`kind: "keystroke"`), one per `storeSlots` element
   * in the SAME order (`kind: "deadkey"` or `kind: "store-slot"`), and one per
   * `blocked` element in the same order (`kind: "blocked"`). Deliberately
   * INDEX-PARALLEL to those three arrays/views rather than a re-keyed map, so
   * a caller that already walks `ruleNodeIds`/`storeSlots`/`blocked` can zip
   * this array alongside without a lookup.
   *
   * Fields the studio can't derive cheaply (an unresolvable deadkey mark/base,
   * an un-humanizable store name) are left ABSENT rather than guessed — the
   * studio falls back to a generic template in that case (see field docs).
   */
  descriptors: ContributorDescriptor[];
}

/**
 * One structured, author-friendly description of a contributor to
 * `targetChar`. Never a pre-rendered English string (engine code must not
 * hardcode UI copy — the studio composes the localized label from these
 * fields next).
 */
export interface ContributorDescriptor {
  /**
   * `'composition'` and `'unattributed'` are never produced by
   * {@link collectCharContributors} itself (its job is cascade-DELETE
   * contributor discovery over the base IR) — they are synthesized by the
   * studio ("Existing methods" SHOW-ALL floor, spec follow-up) via the
   * engine's `collectCompositionMethod` (`'composition'`) or directly by the
   * gallery (`'unattributed'`), reusing this same shared descriptor/label
   * shape so the two galleries render every kind through one composer
   * (`composeContributorLabel`).
   */
  kind: 'keystroke' | 'deadkey' | 'store-slot' | 'blocked' | 'composition' | 'unattributed';
  /** The character this contributor produces (or, for `blocked`, that it can't cleanly remove). */
  producedChar: string;
  /**
   * Whether this contributor genuinely PRODUCES `producedChar` (`'produced'`)
   * or merely USES it as input (`'used'`) — the §0 "Input-store occurrences"
   * branch, where the char sits in an `any()`-consumed INPUT store the rule
   * matches (a deadkey's base char, or a non-deadkey rule's own input-store
   * slot). A `'used'` contributor's rule may produce a DIFFERENT character
   * entirely; it is never a removal target for `producedChar` and the studio
   * renders it as informational, not deletable.
   *
   * Set explicitly at every construction site in this module (never derived
   * later) so the value always reflects the visit that WON for a given
   * descriptor. For a `storeSlots` entry, that visit is decided by the SAME
   * output-dominance rule `addStoreSlot` already applies to `role`: a slot
   * reached by BOTH an input-side match (one rule) and an output-side
   * production (another rule) always ends up `'produced'`, in either visit
   * order — the output-side descriptor (always tagged `'produced'`)
   * unconditionally overwrites a prior input-side one when `addStoreSlot` is
   * called with `role: 'output'`, and an input-side visit never overwrites
   * an existing entry at all. So a genuinely-produced slot is never
   * downgraded to `'used'` just because some other rule also consumes it as
   * input.
   *
   * Always set (never absent) on every descriptor this module constructs
   * (`'keystroke'`, `'deadkey'`, `'store-slot'`, `'blocked'`). Optional only
   * for the two kinds this module never constructs itself — `'composition'`
   * and `'unattributed'`, synthesized by the studio — which are always
   * `'produced'` too; absence there is equivalent to `'produced'`, never to
   * `'used'`.
   */
  producedRole?: 'produced' | 'used';
  /**
   * `kind: "keystroke"` only — a "Shift+A"-style rendering of the rule's
   * triggering vkey + modifiers. Absent when the rule's context isn't a
   * single simple vkey match (an elaborate context isn't cheaply
   * summarizable as one keystroke) — the studio falls back to a generic
   * "Press a key" phrasing in that case.
   */
  keystrokeDisplay?: string;
  /**
   * `kind: "deadkey"` only — the keystroke that sets the deadkey (e.g.
   * "Semicolon"), when the triggering rule for this deadkey id is resolvable
   * and expressible as one keystroke. Absent when not cheaply derivable —
   * the studio falls back to "Part of a two-step combination".
   */
  mark?: string;
  /**
   * `kind: "deadkey"` only — the base character combined with `mark`,
   * resolved from the aligned `any()`-consumed store at the SAME slot
   * position as the matched output. Absent when not cheaply derivable.
   */
  base?: string;
  /**
   * `kind: "store-slot"` only — a human-readable rendering of the store's
   * own name (Keyman-y prefixes stripped, camelCase split into words),
   * never the raw variable name. Absent when nothing legible could be
   * derived — the studio falls back to "Also produces {char}".
   */
  storeDisplayName?: string;
  /**
   * `kind: "store-slot"` only — the literal char typed to reach this slot,
   * resolved from the SAME aligned `any()`-consumed store item `base` uses
   * for a `"deadkey"` descriptor (the item at the matched output's slot
   * index), when that item is itself a `{kind:"char"}` store item. Mutually
   * exclusive with `inputKeystroke` (a slot's aligned item is one StoreItem
   * kind, never both). Absent when there is no aligned item, or it isn't a
   * `char` — the studio falls back to `storeDisplayName`/generic phrasing.
   */
  inputChar?: string;
  /**
   * `kind: "store-slot"` only — a friendly keystroke rendering (via the same
   * `vkeyDisplayName` helper `keystrokeDisplay` uses) of the aligned item,
   * when that item is a `{kind:"vkey"}` store item instead of a `char`.
   * Mutually exclusive with `inputChar`. Absent when not applicable/cheaply
   * derivable.
   */
  inputKeystroke?: string;
  /** `kind: "blocked"` only — which of the two blocked shapes this is. */
  blockedReasonCode?: 'opaque-fragment' | 'multi-char-output';
  /**
   * `kind: "composition"` only — the NFD-decomposed components (in NFD
   * order) that, together, canonical-compose to `producedChar` — e.g. `["U",
   * "̂"]` for "Û". Synthesized by the studio's `collectCompositionMethod`
   * (spec follow-up: a green-badged composable char must still show >=1
   * "Existing methods" row) — never produced by `collectCharContributors`
   * itself.
   */
  components?: string[];
  /**
   * The FULL ordered, friendly input sequence for this contributor's rule —
   * one token per `rule.context` element, e.g. `["A", "Shift+B"]` or
   * `["´", "a"]` (deadkey mark then base). Present only when EVERY context
   * element rendered to a friendly token (see `buildContextInputSequence`);
   * absent — never fabricated — the moment one element can't be (e.g. a
   * `context(n)`/`notany()`/`baselayout`/`raw` element, or an `any()`/deadkey
   * element with nothing cheaply resolvable). The studio falls back to the
   * per-`kind` generic template in that case.
   */
  inputSequence?: string[];
  /**
   * The exact produced output string for this contributor, paired with
   * `inputSequence` (present iff `inputSequence` is). For a whole-rule
   * keystroke contributor this is the rule's full literal output (e.g.
   * `"GHG"`); for a store-slot/deadkey contributor it is `producedChar`.
   */
  output?: string;
}

/** The three per-array views {@link sliceContributorDescriptors} slices `descriptors` back into. */
export interface SlicedContributorDescriptors {
  ruleDescriptors: ContributorDescriptor[];
  storeSlotDescriptors: ContributorDescriptor[];
  blockedDescriptors: ContributorDescriptor[];
}

/**
 * Slice a `CharContributors`-shaped record's index-parallel `descriptors`
 * array back into its three per-array views — one descriptor per
 * `ruleNodeIds` entry, then one per `storeSlots` entry, then one per
 * `blocked` entry, in that order (the invariant `descriptors` documents
 * above). The inverse of the concatenation {@link collectCharContributors}
 * performs when it builds `descriptors`.
 *
 * Single canonical implementation — was previously duplicated (identical
 * slicing math) in the studio's irToCarveNodes.ts (`mergeCharContributors`,
 * folding case-pair records) and MechanismGallery.tsx (rendering "existing
 * methods" rows).
 *
 * `descriptors` defensively defaults to `[]` — real `collectCharContributors`
 * output always includes it, but this also runs over test-double
 * `CharContributors` fixtures that omit it since those tests never assert on
 * descriptors.
 *
 * @param contributors An object with `ruleNodeIds`/`storeSlots` (only their
 *   `.length` is used) and the `descriptors` array to slice.
 */
export function sliceContributorDescriptors(contributors: {
  ruleNodeIds: readonly unknown[];
  storeSlots: readonly unknown[];
  descriptors?: readonly ContributorDescriptor[];
}): SlicedContributorDescriptors {
  const descriptors = contributors.descriptors ?? [];
  const { ruleNodeIds, storeSlots } = contributors;
  return {
    ruleDescriptors: descriptors.slice(0, ruleNodeIds.length),
    storeSlotDescriptors: descriptors.slice(
      ruleNodeIds.length,
      ruleNodeIds.length + storeSlots.length,
    ),
    blockedDescriptors: descriptors.slice(ruleNodeIds.length + storeSlots.length),
  };
}

// ---------------------------------------------------------------------------
// Internal helpers — friendly-name derivation
// ---------------------------------------------------------------------------

/**
 * True when a rule is an S-02 trigger rule: output is exactly one `{kind:"deadkey"}` element.
 * Such rules must NEVER be added to the contributor set — removing them destroys the
 * whole deadkey family.
 */
const isTriggerRule = isDeadkeyOnlyOutput;

/**
 * True when a contributor's INPUT includes the backspace virtual key
 * (`K_BKSP`) by EITHER of the two known paths — the ONE place both are
 * decided, so they can't drift apart:
 *
 *   1. DIRECT: `{kind:"vkey", name:"K_BKSP"}` appears literally in the rule's
 *      `context` — the diacritic-removal / correction shape ("type é then
 *      backspace -> e"). Keys off the CONTEXT (input), never the output: a
 *      rule whose output happens to include a deadkey/backspace-adjacent
 *      construct but whose INPUT is a normal keystroke is a legitimate
 *      producer and must not be dropped by this check. Delegates to the
 *      shared `contextHasDirectBackspace` (`@keyboard-studio/contracts`) —
 *      the SAME predicate `buildProducedSet`'s opt-in
 *      `excludeBackspaceCorrections` uses, so the two can't diverge.
 *   2. STORE-RESOLVED: the rule consumes an `any()`-context store whose item
 *      at the slot ALIGNED with the currently-evaluated output ({@link
 *      resolveAlignedAnyElement}'s pairing — the SAME item `base`/
 *      `inputKeystroke` are derived from) resolves to
 *      `{kind:"vkey", name:"K_BKSP"}` — a store-slot contributor reached only
 *      by pressing backspace, never typed directly in the context, but still
 *      genuinely a "press Backspace" method rather than a producing one.
 *      This half is per-slot (depends on which output slot is being
 *      evaluated) and stays local to this module.
 *
 * `resolvedItem` is the aligned store item for the SPECIFIC contributor slot
 * being evaluated right now (absent for a plain literal-output rule with no
 * aligned slot, or for the whole-rule direct-context check, which has no
 * single slot) — pass `undefined` when there is none.
 */
function contributorInputHasBackspace(
  context: readonly ContextElement[],
  resolvedItem: StoreItem | undefined,
): boolean {
  if (contextHasDirectBackspace(context)) return true;
  return resolvedItem !== undefined && resolvedItem.kind === 'vkey' && isBackspaceVkeyName(resolvedItem.name);
}

/** Friendly names for the handful of non-letter vkeys likely to trigger a deadkey/keystroke. */
const VKEY_DISPLAY_NAMES: Record<string, string> = {
  K_BKSP: 'Backspace',
  K_ENTER: 'Enter',
  K_TAB: 'Tab',
  K_ESC: 'Escape',
  K_SPACE: 'Space',
  K_DEL: 'Delete',
  K_LEFT: 'Left',
  K_RIGHT: 'Right',
  K_UP: 'Up',
  K_DOWN: 'Down',
  K_LBRKT: '[',
  K_RBRKT: ']',
  K_BKQUOTE: '`',
  K_COLON: ';',
  K_QUOTE: "'",
  K_SLASH: '/',
  K_BKSLASH: '\\',
  K_COMMA: ',',
  K_PERIOD: '.',
  K_HYPHEN: '-',
  K_EQUAL: '=',
};

/**
 * "K_A" -> "a", "K_0" -> "0", "K_BKSP" -> "Backspace", "K_SEMICOLON" ->
 * "SEMICOLON" (unrecognized name, stripped-prefix fallback). Returns
 * undefined only for a blank name.
 *
 * Letter keys are lowercased (physical-key-naming ambiguity fix): a bare
 * uppercase "A" in a keystroke diagnostic like "Shift+A" reads as the
 * capital CHARACTER A, not the physical a key that, held with Shift,
 * PRODUCES that capital. Digits/symbols/named keys are unchanged; any
 * casing is conveyed by the modifier word ("Shift+") in the surrounding
 * diagnostic, never by casing the key letter itself. See the studio's
 * matching UI-side convention in lib/keyLabel.ts.
 */
function vkeyDisplayName(name: string): string | undefined {
  if (!name) return undefined;
  const upper = name.toUpperCase();
  const named = VKEY_DISPLAY_NAMES[upper];
  if (named !== undefined) return named;
  const simple = /^K_([A-Z0-9])$/.exec(upper);
  if (simple?.[1] !== undefined) return simple[1].toLowerCase();
  const stripped = upper.startsWith('K_') ? upper.slice(2) : upper;
  return stripped || undefined;
}

const MODIFIER_DISPLAY_NAMES: Record<string, string> = {
  SHIFT: 'Shift',
  RSHIFT: 'Shift',
  RALT: 'AltGr',
  RIGHTALT: 'AltGr',
  CTRL: 'Ctrl',
  LCTRL: 'Ctrl',
  RCTRL: 'Ctrl',
  ALT: 'Alt',
  LALT: 'Alt',
  CAPS: 'Caps',
  NCAPS: 'NCaps',
};

/** "Shift+Ctrl"-style modifier prefix, deduplicated, in token order. Empty string for none. */
function modifierDisplayPrefix(modifiers: readonly string[]): string {
  const seen = new Set<string>();
  const parts: string[] = [];
  for (const tok of modifiers) {
    const pretty = MODIFIER_DISPLAY_NAMES[tok.toUpperCase()] ?? tok;
    if (!seen.has(pretty)) {
      seen.add(pretty);
      parts.push(pretty);
    }
  }
  return parts.join('+');
}

/**
 * Build a "Shift+A"-style keystroke display from a rule's context — only
 * when the context carries EXACTLY ONE `vkey` element (the common single-key
 * case this feature targets). Returns undefined for anything more elaborate
 * rather than fabricating a summary — the studio falls back to a generic
 * phrasing in that case.
 */
function keystrokeDisplayForContext(context: IRRule['context']): string | undefined {
  const vkeyEls = context.filter(
    (el): el is { kind: 'vkey'; name: string; modifiers: string[] } => el.kind === 'vkey',
  );
  if (vkeyEls.length !== 1) return undefined;
  const vkeyEl = vkeyEls[0]!;
  const keyName = vkeyDisplayName(vkeyEl.name);
  if (keyName === undefined) return undefined;
  const prefix = modifierDisplayPrefix(vkeyEl.modifiers);
  return prefix ? `${prefix}+${keyName}` : keyName;
}

/**
 * Render ONE `rule.context` element to a friendly input-sequence token, or
 * `undefined` when it isn't cheaply resolvable (the caller then aborts the
 * WHOLE sequence rather than fabricate a placeholder):
 *   - `char`    — the literal character itself.
 *   - `vkey`    — modifier-prefixed friendly key label (`vkeyDisplayName` +
 *                 `modifierDisplayPrefix`, same helpers as the single-vkey
 *                 `keystrokeDisplay` above, extended to a MULTI-element
 *                 context here).
 *   - `deadkey` — the triggering rule's keystroke display, from the same
 *                 `triggerKeystrokeByDeadkeyId` pre-pass that fills the
 *                 `mark` field; undefined (abort) when that trigger rule
 *                 isn't cheaply resolvable.
 *   - `any`     — the aligned store item at `slotIndex`, but ONLY for the
 *                 element identified as `alignedAnyElement` (resolved by
 *                 {@link resolveAlignedAnyElement} from the matched output's
 *                 `index()` offset — the fan-out mechanism's own
 *                 position-pairing invariant, same alignment `base` uses
 *                 below). A rule can carry more than one `any()` context
 *                 element; only the one the output actually pairs with has a
 *                 known slot position, so every OTHER `any()` element always
 *                 returns undefined (abort) rather than guess. Also
 *                 undefined when `slotIndex` is absent (no known aligned
 *                 position, e.g. a plain literal rule with no store
 *                 production) or the aligned item isn't a `char`.
 *   - `notany`, `context`, `index` (in context position), `baselayout`,
 *     `raw` — none cheaply resolvable to a single friendly token without
 *     simulating the input buffer, walking a large excluded set, or
 *     re-deriving an opaque construct — always undefined (abort).
 */
function contextElementTokenDisplay(
  el: ContextElement,
  storeMap: ReadonlyMap<string, KeyboardIR['stores'][number]>,
  triggerKeystrokeByDeadkeyId: ReadonlyMap<number, string>,
  slotIndex: number | undefined,
  alignedAnyElement: ContextElement | undefined,
): string | undefined {
  switch (el.kind) {
    case 'char':
      return el.value;
    case 'vkey': {
      const keyName = vkeyDisplayName(el.name);
      if (keyName === undefined) return undefined;
      const prefix = modifierDisplayPrefix(el.modifiers);
      return prefix ? `${prefix}+${keyName}` : keyName;
    }
    case 'deadkey':
      return triggerKeystrokeByDeadkeyId.get(el.id);
    case 'namedDeadkey':
      // Resolving a trigger keystroke BY NAME is consumer adoption,
      // deferred by the #2238 ruling — abort (undefined) like the other
      // unresolvable kinds below, never guess.
      return undefined;
    case 'any': {
      if (slotIndex === undefined || el !== alignedAnyElement) return undefined;
      const store = storeMap.get(el.storeRef);
      const item = store?.items[slotIndex];
      return item !== undefined && item.kind === 'char' ? item.value : undefined;
    }
    case 'notany':
    case 'context':
    case 'index':
    case 'baselayout':
    case 'if':
    case 'platform':
      // A guard produces no character, so it has no contributor token —
      // explicitly invisible here, never a dropped condition: this switch
      // only renders characters a context element contributes.
      return undefined;
    case 'raw':
      return undefined;
    default: {
      // Exhaustiveness guard: a new ContextElement kind must be handled above.
      const _exhaustive: never = el;
      return _exhaustive;
    }
  }
}

/**
 * Resolve WHICH `any()` context element is paired with a matched output
 * store slot, using the SAME offset convention as
 * `applyStoreSlotRemovals.ts`'s index()/context pairing invariant:
 * `elementAtOffset` — a 1-based `index()` `offset` into the rule's context
 * with the codec's synthetic `+` keystroke-boundary separator never counted.
 *
 * A rule's context may carry more than one `any()` element (e.g. two
 * fan-out stores consumed by the same rule); picking the FIRST one
 * positionally — as opposed to the one the OUTPUT actually pairs with — can
 * mislabel which store the "base" input comes from. This function is the
 * one place that resolves the pairing:
 *
 *   - When the matched output element is `index()` (the only OutputElement
 *     kind that carries an `offset`), the pairing is UNAMBIGUOUS: resolve
 *     the exact context position and require it to be `kind === 'any'`.
 *   - When the matched output element is `outs()` (no `offset` — the same
 *     "can't be statically paired" shape `applyStoreSlotRemovals` fails
 *     closed on) or there is no output element at all (a plain literal-
 *     output rule), fall back to the single-`any()` convenience: with
 *     EXACTLY ONE `any()` in context, that one is unambiguous by
 *     elimination; with zero or more than one, there's no safe pairing.
 *
 * Returns the exact `ContextElement` instance (by reference, from
 * `context`) so callers can identify it via `===` — never a copy — or
 * `undefined` when the pairing can't be resolved unambiguously (callers then
 * abort rather than guess).
 */
function resolveAlignedAnyElement(
  rule: IRRule,
  group: { usingKeys: boolean },
  matchedOutputEl: { kind: string; offset: number | undefined } | undefined,
): (ContextElement & { kind: 'any' }) | undefined {
  if (matchedOutputEl?.kind === 'index' && matchedOutputEl.offset !== undefined) {
    const target = elementAtOffset(rule, group, matchedOutputEl.offset);
    return target !== undefined && target.kind === 'any' ? target : undefined;
  }

  const anyEls = ruleContextElements(rule).filter(
    (el): el is ContextElement & { kind: 'any' } => el.kind === 'any',
  );
  return anyEls.length === 1 ? anyEls[0] : undefined;
}

/**
 * Build the FULL ordered friendly input sequence from a rule's `context`
 * (spec follow-up: pre-existing-method labels show the whole input sequence,
 * not just a single keystroke). `slotIndex` — when known — lets the ALIGNED
 * `any()` element (`alignedAnyElement`, resolved by
 * {@link resolveAlignedAnyElement} from the matched output's `index()`
 * offset) resolve to its aligned store item (a fan-out base char); pass
 * `undefined` for both when no aligned position exists (a plain
 * literal-output rule). Any OTHER `any()` element in `context` — i.e. one
 * that isn't `alignedAnyElement` — always aborts the sequence: only the
 * offset-paired position has a known slot index.
 *
 * Returns `undefined` — never a partially-fabricated array — the moment any
 * ONE element can't be rendered, or when `context` is empty.
 */
function buildContextInputSequence(
  context: readonly ContextElement[],
  storeMap: ReadonlyMap<string, KeyboardIR['stores'][number]>,
  triggerKeystrokeByDeadkeyId: ReadonlyMap<number, string>,
  slotIndex: number | undefined,
  alignedAnyElement: ContextElement | undefined,
): string[] | undefined {
  if (context.length === 0) return undefined;
  const tokens: string[] = [];
  for (const el of context) {
    const token = contextElementTokenDisplay(
      el,
      storeMap,
      triggerKeystrokeByDeadkeyId,
      slotIndex,
      alignedAnyElement,
    );
    if (token === undefined) return undefined;
    tokens.push(token);
  }
  return tokens;
}

/**
 * Turn a raw Keyman store variable name into a human-readable table label —
 * strips a single leading Hungarian-notation "k" (only when followed by an
 * uppercase letter, so "keys" is never mangled into "eys"), splits
 * camelCase/PascalCase into words, and Title Cases the result.
 *
 * Returns undefined (rather than a still-opaque guess) for a single token
 * that also carries digits after that transform (e.g. "dkt003b") — those are
 * raw internal identifiers, not words, and must not be surfaced to authors.
 */
function humanizeStoreName(name: string): string | undefined {
  if (!name) return undefined;
  const withoutPrefix = /^k[A-Z]/.test(name) ? name.slice(1) : name;
  const words = withoutPrefix
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0);
  if (words.length === 0) return undefined;
  if (words.length === 1 && /\d/.test(words[0]!)) return undefined;
  return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}

/**
 * `exactOptionalPropertyTypes`-safe helper: spreads `{ storeDisplayName }`
 * only when {@link humanizeStoreName} actually resolved something, so the
 * field is OMITTED (never present-but-`undefined`) on the fallback path.
 */
function storeDisplayNameField(storeName: string): { storeDisplayName: string } | Record<string, never> {
  const displayName = humanizeStoreName(storeName);
  return displayName !== undefined ? { storeDisplayName: displayName } : {};
}

// ---------------------------------------------------------------------------
// Taint test (ruling §2) + carved-grapheme classification (ruling §5)
// ---------------------------------------------------------------------------

/**
 * True when every code point of `needle` appears in `haystack` as one
 * contiguous run, in order. Both arrays are NFD code-point arrays
 * (canonical decomposition only — never NFKD).
 */
function isContiguousSubsequence(needle: readonly string[], haystack: readonly string[]): boolean {
  if (needle.length === 0 || needle.length > haystack.length) return false;
  const first = needle[0];
  if (first === undefined) return false;
  for (let i = 0; i <= haystack.length - needle.length; i++) {
    if (haystack[i] !== first) continue;
    let ok = true;
    for (let j = 1; j < needle.length; j++) {
      if (haystack[i + j] !== needle[j]) { ok = false; break; }
    }
    if (ok) return true;
  }
  return false;
}

/**
 * Per-target accumulator — the arrays `collectTaintedContributors` builds,
 * one set per taint target. The shared core (`collectIntoBuckets`) attributes
 * every match to the buckets whose taint test the produced value satisfies,
 * so one rule pass serves many targets (#2406: the carve recommendation's
 * per-character scans were O(chars × rules)).
 */
interface ContributorBucket {
  ruleNodeIds: string[];
  storeSlotIds: string[];
  storeSlots: CharContributors['storeSlots'];
  locations: CharContributors['locations'];
  blocked: CharContributors['blocked'];
  ruleDescriptors: ContributorDescriptor[];
  storeSlotDescriptors: ContributorDescriptor[];
  blockedDescriptors: ContributorDescriptor[];
  seenRuleNodeIds: Set<string>;
  storeSlotIndexById: Map<string, number>;
  seenLocationNodeIds: Set<string>;
}

function newContributorBucket(): ContributorBucket {
  return {
    ruleNodeIds: [],
    storeSlotIds: [],
    storeSlots: [],
    locations: [],
    blocked: [],
    ruleDescriptors: [],
    storeSlotDescriptors: [],
    blockedDescriptors: [],
    seenRuleNodeIds: new Set<string>(),
    storeSlotIndexById: new Map<string, number>(),
    seenLocationNodeIds: new Set<string>(),
  };
}

/**
 * How the shared core (`collectIntoBuckets`) matches produced values to
 * buckets. Set mode (`collectTaintedContributors`) and single-char mode
 * (`collectCharContributors`) use exactly one bucket with the historical
 * predicate, so their behaviour is unchanged; the batched mode fans out to
 * one bucket per target character.
 */
interface TaintScope {
  /** Bucket keys in first-seen order. */
  bucketKeys: string[];
  /**
   * Bucket keys whose taint test `value` satisfies. Semantically
   * `bucketKeys.filter((k) => testFor(k)(value))`; the batched scope passes
   * a multi-needle matcher with identical semantics but O(haystack) cost.
   */
  matchBuckets(value: string): string[];
  /** Per-bucket taint predicate (for per-rule filtering over small candidate sets). */
  testFor(key: string): (value: string) => boolean;
  /** String-level taint targets for section (b), per bucket. */
  stringTargetsFor(key: string): ReadonlySet<string>;
  /** Blocked-reason label: the joined set label, or the single target char. */
  labelFor(key: string): string;
}

/**
 * Multi-needle taint matcher: `matchBuckets(value)` with the exact semantics
 * of testing every bucket's `buildTaintTest` predicate, but in O(haystack)
 * instead of O(buckets × haystack). Needles are the buckets' NFD code-point
 * arrays; single-code-point needles go through a direct map, longer ones
 * through contiguous-subsequence checks (`isContiguousSubsequence`).
 */
function buildBucketMatcher(bucketKeys: string[]): (value: string) => string[] {
  const single = new Map<string, string[]>();
  const multi: { cps: string[]; key: string }[] = [];
  for (const key of bucketKeys) {
    const cps = Array.from(key.normalize('NFD'));
    if (cps.length === 0) continue;
    if (cps.length === 1) {
      const cp = cps[0]!;
      const arr = single.get(cp);
      if (arr !== undefined) arr.push(key);
      else single.set(cp, [key]);
    } else {
      multi.push({ cps, key });
    }
  }
  return (value: string): string[] => {
    const hay = Array.from(value.normalize('NFD'));
    const out = new Set<string>();
    for (const cp of hay) {
      const ks = single.get(cp);
      if (ks !== undefined) for (const k of ks) out.add(k);
    }
    for (const { cps, key } of multi) {
      if (isContiguousSubsequence(cps, hay)) out.add(key);
    }
    return [...out];
  };
}

/**
 * Build the taint predicate for a carved set R (ruling §2).
 *
 * Item `s` is tainted iff ∃ g ∈ R with NFD(g) a contiguous code-point
 * subsequence of NFD(s). Canonical NFD only — never NFKD, so carving `f`
 * does not taint `ﬁ` (U+FB01). Only `char`-kind items may be passed in;
 * callers never text-test `raw`/`deadkey`/`any`/`vkey` items.
 */
function buildTaintTest(carved: ReadonlySet<string>): (value: string) => boolean {
  const needles = [...carved]
    .map((g) => Array.from(g.normalize('NFD')))
    .filter((n) => n.length > 0);
  return (value: string): boolean => {
    const haystack = Array.from(value.normalize('NFD'));
    return needles.some((needle) => isContiguousSubsequence(needle, haystack));
  };
}

/**
 * Classify a carved grapheme for diagnostics (ruling §5): Mn/Mc/Me →
 * `diacritic`; everything else (incl. Lm/Sk spacing marks) → `base`.
 * Recorded only — pruning never branches on it.
 */
function classifyCarvedGrapheme(grapheme: string): 'diacritic' | 'base' {
  const first = Array.from(grapheme.normalize('NFC'))[0];
  return first !== undefined && /\p{M}/u.test(first) ? 'diacritic' : 'base';
}

/**
 * The `any()` context elements that are pairing-resolved selectors of an
 * `index()`/`outs()` output element — the deadkey fan-out input side
 * (ruling §3), which is NEVER taint-tested. Resolved via the same
 * {@link resolveAlignedAnyElement} pairing the "(a)" loop uses.
 */
function pairedSelectorElements(rule: IRRule, group: { usingKeys: boolean }): Set<ContextElement> {
  const selectors = new Set<ContextElement>();
  for (const el of rule.output) {
    if ((el.kind !== 'index' && el.kind !== 'outs') || el.storeRef === undefined) continue;
    const aligned = resolveAlignedAnyElement(rule, group, {
      kind: el.kind,
      offset: el.kind === 'index' ? el.offset : 0,
    });
    if (aligned !== undefined) selectors.add(aligned);
  }
  return selectors;
}

/**
 * Cased-pair input-side guard (ruling §3): a row whose INPUT item is tainted
 * but whose paired OUTPUT item is kept is pruned only if the producer index
 * confirms the kept output char remains producible elsewhere.
 * `producerIndex` counts output-store char slots on the base IR; this row's
 * own output slot contributes 1, so "producible elsewhere" is
 * `count - 1 >= 1`. A count below 1 (shouldn't happen for an index-target
 * char slot) fails closed — the row is kept.
 *
 * Approximation (documented, ruling §8): other nominations in this same pass
 * are not subtracted — each consumer is tested against R directly on the base
 * IR, with no iterated fixpoint.
 *
 * @returns true when the row must be KEPT (skip nomination).
 */
function inputSlotKeptByProducerGuard(
  alignedStoreNames: readonly string[],
  storeMap: ReadonlyMap<string, KeyboardIR['stores'][number]>,
  index: number,
  isTainted: (value: string) => boolean,
  producerIndex: ProducerIndex,
): boolean {
  for (const storeName of alignedStoreNames) {
    const outItem = storeMap.get(storeName)?.items[index];
    if (outItem === undefined || outItem.kind !== 'char') continue;
    if (isTainted(outItem.value)) continue; // output-side taint → prune; not this guard's case
    const producers = producerIndex.get(outItem.value.normalize('NFC')) ?? 0;
    if (producers - 1 < 1) return true; // keep: sole production of a kept char
  }
  return false;
}

/**
 * True when RULE's OUTPUT side produces a tainted char — i.e. the SAME production
 * test the "(a) Store-produced" and "(b) Literal" loops below perform when they
 * build their own descriptors, computed once, ahead of §0, so §0's input-side
 * loop can ask "does this rule ALSO produce a tainted char I'm about to tag
 * 'used' for?" without a second, potentially-divergent definition of "produces".
 *
 * Two ways a rule's output can produce a tainted char (either is sufficient):
 *   - STORE OUTPUT: an `index()`/`outs()` element over a store that contains
 *     a tainted char at a slot the "(a)" loop would ITSELF attribute a
 *     production to — i.e. every index is scanned (not just the offset-paired
 *     one), but an index whose ALIGNED any()-consumed input item resolves to
 *     backspace (`K_BKSP`) is skipped, via the SAME `resolveAlignedAnyElement` +
 *     `contributorInputHasBackspace` pairing the "(a)" loop uses at its own
 *     per-slot backspace check below. Without this exclusion, a store whose
 *     ONLY tainted occurrence sits at such a backspace-aligned index would
 *     report a production here that "(a)" itself would never attribute — a
 *     divergent, false-positive definition of "produces" that would wrongly
 *     suppress a legitimate blue "used" row for the rule's other, non-backspace
 *     input occurrence.
 *   - LITERAL OUTPUT: the NFC-joined literal `char` output is tainted (the same
 *     `charVals`/`wholeOutput` computation the "(b)" loop uses, whether as a
 *     fully-tainted whole-rule match or as part of a longer literal run).
 *
 * A rule producing a tainted char is GREEN ("produced") for it regardless of
 * whether a tainted char ALSO appears on that same rule's input side — the
 * canonical case being a deadkey combination rule whose base char happens to
 * equal its own output (an identity mapping), or a fan-out rule where the
 * any()-consumed store and the index()-targeted store happen to share an
 * item. Per the produced/used contract, such a rule must never ALSO surface
 * a spurious blue "used" row — it is attributed via the output-side branch
 * alone.
 */
/**
 * Taint-independent per-rule production candidates: which index()/outs()
 * output-store slots the rule can emit (backspace-filtered), before any
 * taint test. The expensive part (resolving index()/outs() over store items)
 * runs ONCE per rule; each bucket then intersects this small slot set with
 * the precomputed per-(store, bucket) taint index (`filterProducedForBucket`).
 * Split out of `ruleProducesTainted` so the batched core
 * (`collectIntoBuckets`) does not re-scan store items per target (#2406).
 */
interface RuleProducedCandidates {
  /**
   * Per output-store name: item indices that passed the backspace filter. A
   * store referenced by two output elements unions both elements' filtered
   * indices — matching the old flat itemRaws list's Set semantics.
   */
  storeIndices: Map<string, Set<number>>;
  charVals: string[];
  wholeOutput: string;
  onlyCharOutput: boolean;
}

function ruleProducedCandidates(
  outEls: { kind: string; value?: string; storeRef?: string; offset?: number }[],
  storeMap: ReadonlyMap<string, KeyboardIR['stores'][number]>,
  rule: IRRule,
  group: { usingKeys: boolean },
): RuleProducedCandidates {
  const context = ruleContextElements(rule);
  const storeIndices = new Map<string, Set<number>>();
  for (const el of outEls) {
    if ((el.kind === 'index' || el.kind === 'outs') && el.storeRef !== undefined) {
      const store = storeMap.get(el.storeRef);
      if (store === undefined) continue;
      const alignedAnyEl = resolveAlignedAnyElement(rule, group, {
        kind: el.kind,
        offset: el.kind === 'index' ? el.offset : 0,
      });
      const anyStore = alignedAnyEl !== undefined ? storeMap.get(alignedAnyEl.storeRef) : undefined;
      let idxSet = storeIndices.get(el.storeRef);
      if (idxSet === undefined) {
        idxSet = new Set<number>();
        storeIndices.set(el.storeRef, idxSet);
      }
      for (let i = 0; i < store.items.length; i++) {
        const item = store.items[i];
        if (item === undefined || item.kind !== 'char') continue;
        const baseItem = anyStore?.items[i];
        if (contributorInputHasBackspace(context, baseItem)) continue;
        idxSet.add(i);
      }
    }
  }
  const charVals = outEls.filter((el) => el.kind === 'char').map((el) => el.value ?? '');
  const wholeOutput = charVals.join('').normalize('NFC');
  return { storeIndices, charVals, wholeOutput, onlyCharOutput: charVals.length === outEls.length };
}

/**
 * The per-bucket half of the old `ruleProducesTainted`: intersect a rule's
 * precomputed output-store slots (`ruleProducedCandidates`) with the
 * precomputed per-(store, bucket) taint index. Per (rule, bucket) this walks
 * only the tainted slots of the referenced stores — never every store item —
 * which is what keeps the batched pass sublinear in store size (#2406).
 */
function filterProducedForBucket(
  cand: RuleProducedCandidates,
  key: string,
  test: (value: string) => boolean,
  storeTaintedByIndex: ReadonlyMap<string, ReadonlyMap<string, ReadonlyMap<number, string>>>,
): Set<string> {
  const produced = new Set<string>();
  for (const [storeName, indexSet] of cand.storeIndices) {
    const tainted = storeTaintedByIndex.get(storeName)?.get(key);
    if (tainted === undefined) continue;
    for (const [idx, nfc] of tainted) {
      if (indexSet.has(idx)) produced.add(nfc);
    }
  }
  if (cand.charVals.length > 0) {
    const { wholeOutput, onlyCharOutput } = cand;
    // Only add if the whole output is a single tainted char (or fully tainted).
    // A partially-tainted multi-char output doesn't "produce" the tainted part
    // as a separate char for suppression purposes.
    if (onlyCharOutput && [...wholeOutput].every((cp) => test(cp))) {
      for (const cp of wholeOutput) produced.add(cp);
    } else if (test(wholeOutput)) {
      // Partially tainted: add the tainted code points.
      for (const cp of wholeOutput) if (test(cp)) produced.add(cp);
    }
  }
  return produced;
}

/**
 * Section (b)'s string-level taint check, extracted so the shared core and
 * the per-bucket filter use the same computation: an NFC code point of the
 * output is covered iff every NFD code point it decomposes to lies within
 * an occurrence of one of the bucket's target graphemes (ruling §2).
 */
function isStringLevelFullyTainted(wholeOutput: string, targets: ReadonlySet<string>): boolean {
  const nfdOutputCps = [...wholeOutput.normalize('NFD')];
  const coveredNfd = new Array<boolean>(nfdOutputCps.length).fill(false);
  for (const g of targets) {
    const gNfdCps = [...g.normalize('NFD')];
    if (gNfdCps.length === 0) continue;
    for (let i = 0; i + gNfdCps.length <= nfdOutputCps.length; i++) {
      let ok = true;
      for (let j = 0; j < gNfdCps.length; j++) {
        if (nfdOutputCps[i + j] !== gNfdCps[j]) { ok = false; break; }
      }
      if (ok) for (let j = 0; j < gNfdCps.length; j++) coveredNfd[i + j] = true;
    }
  }
  // Align NFC cps to NFD spans (NFD of an NFC string is the concatenation
  // of each cp's NFD, in order). An NFC cp is covered iff all its NFD
  // constituents lie within carved-grapheme occurrences.
  let nfdIdx = 0;
  return [...wholeOutput].every((cp) => {
    const cpNfdLen = [...cp.normalize('NFD')].length;
    const spanCovered =
      cpNfdLen > 0 && coveredNfd.slice(nfdIdx, nfdIdx + cpNfdLen).every(Boolean);
    nfdIdx += cpNfdLen;
    return spanCovered;
  });
}

// ---------------------------------------------------------------------------
// Main exports
// ---------------------------------------------------------------------------

/**
 * Store nodeIds whose slots the apply path would refuse to drop, judged on
 * the SOURCE IR (before withoutOutsStores hides the composites). The
 * unreferenced-store sweep below reads the outs-stripped view, where a
 * constituent of a positionally consumed composite looks unreferenced and
 * its slots get nominated — then refused at apply with a warning: chip
 * noise, a removal the author is offered that can never happen. The sweep
 * skips these stores instead. `notany-widens` is exempt: the carve apply
 * path hygiene-prunes notany() stores, so those nominations do land.
 * Skipped entirely when no store body holds outs() (the only way a
 * zero-rule-reference store can be blocked), so the common case pays no
 * extra analysis.
 */
function blockedSweepStoreNodeIds(source: KeyboardIR): ReadonlySet<string> {
  if (!source.stores.some(storeHasOuts)) return new Set();
  const analysis = analyzeStores(source);
  const blocked = new Set<string>();
  for (const store of source.stores) {
    const mode = classifyStoreSlotEdit(store, source, analysis);
    if (mode.mode === "blocked" && mode.reason !== "notany-widens") {
      blocked.add(store.nodeId);
    }
  }
  return blocked;
}

/**
 * Collect every contributor to a carved set R in the IR — one aggregated
 * nomination pass over all rules/stores (ruling §1, §8: no iterated fixpoint).
 *
 * @param ir     The KeyboardIR (after recognizePatterns() has run, if applicable).
 * @param carved The carved set R: NFC-normalized graphemes being removed.
 * @returns      A CharContributors record (see interface above).
 */
/**
 * Shared core behind `collectTaintedContributors`, `collectCharContributors`
 * and `collectCharContributorsBatched`: one pass over the IR attributing
 * every match to the buckets whose taint test the produced value satisfies
 * (`TaintScope`). The rule/store scans run once no matter how many buckets
 * the scope carries; per-bucket work (descriptor building, per-rule
 * filtering) is identical to what the single-target callers always did.
 */
function collectIntoBuckets(
  ir: KeyboardIR,
  scope: TaintScope,
  blockedSweepNodeIds: ReadonlySet<string> = new Set(),
): Map<string, ContributorBucket> {
  const buckets = new Map<string, ContributorBucket>();
  const accFor = (key: string): ContributorBucket => {
    let acc = buckets.get(key);
    if (acc === undefined) {
      acc = newContributorBucket();
      buckets.set(key, acc);
    }
    return acc;
  };

  // Pre-build store map (name → store) for store-output expansion.
  const storeMap = new Map(ir.stores.map((s) => [s.name, s]));

  // Precomputed store-item taint index (#2406): for each store (keyed by
  // name, as rules reference stores), the char items satisfying each
  // bucket's taint test, as itemIndex -> { value, buckets }. The per-rule
  // walk below references the same stores thousands of times (58k rules /
  // 13 stores on vietnamese_telex_legacy), so matching each item against
  // every bucket once here — instead of once per referencing rule — is what
  // makes the batched pass O(stores × items × buckets) rather than O(rules
  // × stores × items × buckets). Pure function of the item value, so
  // hoisting is semantics-preserving.
  const storeTaintIndex = new Map<string, Map<number, { value: string; buckets: string[] }>>();
  for (const store of ir.stores) {
    const bySlot = new Map<number, { value: string; buckets: string[] }>();
    store.items.forEach((item, i) => {
      if (item.kind !== 'char') return;
      const buckets = scope.matchBuckets(item.value);
      if (buckets.length > 0) bySlot.set(i, { value: item.value, buckets });
    });
    storeTaintIndex.set(store.name, bySlot);
  }

  // Per-(store, bucket) taint lookup (#2406): store name -> bucket key ->
  // itemIndex -> NFC value, for the tainted items only. `filterProducedForBucket`
  // intersects a rule's output slots with this instead of re-testing every
  // store item against every bucket per rule.
  const storeTaintedByIndex = new Map<string, Map<string, Map<number, string>>>();
  for (const [storeName, bySlot] of storeTaintIndex) {
    const byKey = new Map<string, Map<number, string>>();
    for (const [i, { value, buckets }] of bySlot) {
      const nfc = value.normalize('NFC');
      for (const key of buckets) {
        let m = byKey.get(key);
        if (m === undefined) {
          m = new Map<number, string>();
          byKey.set(key, m);
        }
        m.set(i, nfc);
      }
    }
    storeTaintedByIndex.set(storeName, byKey);
  }

  // Producer index (base IR) for the §8 contributor guards: "does a kept,
  // still-typeable character remain producible if this nomination is applied?"
  // Computed once — nominations never iterate (ruling §8: no fixpoint).
  const producerIndex = buildProducerIndex(ir);

  // Memoized taint predicates (#2406): the same (bucket, value) pairs are
  // tested millions of times across rules — 58k rules share 13 stores, so
  // (Removed: per-(bucket,value) memoization of taint predicates. The
  // storeTaintIndex above already collapses the repeated store-item tests —
  // the dominant cost — and the remaining direct predicate calls are few
  // enough that a 176×values memo table only buys GC pressure (#2406).)

  // Pre-pass: map deadkey id -> triggering keystroke display, from every S-02
  // trigger rule (output is exactly one `{kind:"deadkey"}` element) whose
  // context is cheaply summarizable as one keystroke. Used below to fill in
  // `mark` on a "deadkey" descriptor without a second full scan per slot.
  //
  // A deadkey id is normally set by exactly one trigger rule, but nothing in
  // the IR enforces that — two trigger rules CAN legitimately share an id
  // (e.g. two different keystrokes both arming the same deadkey family).
  // When that happens with genuinely different keystrokes, last-write-wins
  // on a plain Map would silently pick one iteration-order-dependently and
  // mislabel `mark` for every slot that id feeds. Instead: the first
  // resolved display for an id wins; a SECOND, DIFFERENT display for the
  // same id makes that id permanently ambiguous — its entry is removed (and
  // never re-added by a later rule) so `mark` is left absent, and the
  // studio's generic "Part of a two-step combination" template covers it,
  // rather than guessing which trigger is "the" one.
  const triggerKeystrokeByDeadkeyId = new Map<number, string>();
  const ambiguousDeadkeyIds = new Set<number>();
  for (const group of ir.groups) {
    for (const rule of group.rules) {
      if (!isTriggerRule(rule)) continue;
      const deadkeyId = (rule.output[0] as { kind: 'deadkey'; id: number }).id;
      if (ambiguousDeadkeyIds.has(deadkeyId)) continue;
      const display = keystrokeDisplayForContext(ruleContextElements(rule));
      if (display === undefined) continue;
      const existing = triggerKeystrokeByDeadkeyId.get(deadkeyId);
      if (existing === undefined) {
        triggerKeystrokeByDeadkeyId.set(deadkeyId, display);
      } else if (existing !== display) {
        triggerKeystrokeByDeadkeyId.delete(deadkeyId);
        ambiguousDeadkeyIds.add(deadkeyId);
      }
    }
  }

  // Build a set of recognized-pattern IDs to patternTitle, for location labels.
  const patternById = new Map(
    ir.recognizedPatterns
      .filter((p) => p.origin === 'recognized')
      .map((p) => [p.id, p.title]),
  );

  const addLocation = (acc: ContributorBucket, kind: 'group' | 'pattern' | 'store', label: string, nodeId: string) => {
    // Track already-seen locations to avoid duplicates in the locations array.
    if (!acc.seenLocationNodeIds.has(nodeId)) {
      acc.seenLocationNodeIds.add(nodeId);
      acc.locations.push({ kind, label, nodeId });
    }
  };

  /**
   * Record a matching store slot, keeping `storeSlots` a strict projection of
   * `storeSlotIds` (invariant D1). Output role dominates on a re-visit, and
   * (since the output side is where mark/base are cheaply derivable) its
   * descriptor dominates too.
   */
  const addStoreSlot = (
    acc: ContributorBucket,
    slotId: string,
    role: 'input' | 'output',
    descriptor: ContributorDescriptor,
  ) => {
    // Track already-added ruleNodeIds / storeSlotIds to avoid duplicates.
    // slotId -> its position in `storeSlots`, so a slot first seen on the input
    // side can be upgraded to "output" without disturbing `storeSlotIds` order.
    const existing = acc.storeSlotIndexById.get(slotId);
    if (existing !== undefined) {
      if (role === 'output') {
        const entry = acc.storeSlots[existing];
        if (entry !== undefined) entry.role = 'output';
        acc.storeSlotDescriptors[existing] = descriptor;
      }
      return;
    }
    acc.storeSlotIndexById.set(slotId, acc.storeSlots.length);
    acc.storeSlotIds.push(slotId);
    acc.storeSlots.push({ slotId, role });
    acc.storeSlotDescriptors.push(descriptor);
  };

  // --- 1. Check opaque fragments (RawKmnFragment) ---
  // These can only be whole-fragment-deleted; list in blocked. Rather than a
  // textual scan of `sourceText` for the target char after a `>` (which can't
  // tell an OUTPUT-side literal from one that merely matches inside a guard
  // or context), walk the codec-extracted `producedOutput` sketch structurally
  // — the SAME run-merge + store-resolution element-walk `buildProducedSet`
  // uses (shared via the exported `collectFromElements`), so a char actually
  // produced by an opaque fragment is attributed here exactly when it's
  // attributed to `produced` there. Fragments without a `producedOutput`
  // sketch (non-rule fragments, older parses, or a RHS with no statically
  // producible content) are never flagged here — a truthful structural
  // attribution isn't cheap for those, so they're left to the caller's own
  // default-safe fallback rather than a fabricated guess.
  for (const frag of ir.raw) {
    if (frag.producedOutput === undefined) continue;
    const fragProduced = new Set<string>();
    collectFromElements(frag.producedOutput, storeMap, fragProduced, false);
    // First tainted produced char per bucket — replicates what a
    // single-target call records for its one target.
    const firstTaintedByBucket = new Map<string, string>();
    for (const p of fragProduced) {
      for (const key of scope.matchBuckets(p)) {
        if (!firstTaintedByBucket.has(key)) firstTaintedByBucket.set(key, p);
      }
    }
    for (const [key, taintedProduced] of firstTaintedByBucket) {
      const acc = accFor(key);
      acc.blocked.push({
        reason: `Opaque fragment (${frag.reason}): cannot surgically remove individual characters`,
        label: frag.reason,
      });
      acc.blockedDescriptors.push({
        kind: 'blocked',
        producedChar: taintedProduced,
        producedRole: 'produced',
        blockedReasonCode: 'opaque-fragment',
      });
    }
  }

  // Record where a contributing rule lives (its owning pattern, else its group)
  // so the confirm dialog can name the place.
  const addRuleLocation = (
    acc: ContributorBucket,
    r: { ownedByPattern?: string | undefined },
    group: { name: string; nodeId: string },
  ) => {
    if (r.ownedByPattern !== undefined) {
      addLocation(acc, 'pattern', patternById.get(r.ownedByPattern) ?? r.ownedByPattern, r.ownedByPattern);
    } else {
      addLocation(acc, 'group', group.name, group.nodeId);
    }
  };

  // --- 2. Walk all groups → all rules ---
  // Taint-independent per-rule work (trigger/backspace/deadkey classification,
  // production candidates) runs ONCE per rule; only the taint tests fan out
  // per bucket (#2406).
  for (const group of ir.groups) {
    for (const rule of group.rules) {
      // Skip S-02 trigger rules (output is exactly one deadkey element) — deleting
      // one would destroy the whole deadkey family, not this single character.
      // NOTE: this `continue` skips the WHOLE rule, including any any()-context
      // element it carries — so a store consumed only via any() on a trigger
      // rule (e.g. a guarded registration rule) would be missed here as a
      // contributor. No corpus example currently exercises this shape.
      if (isTriggerRule(rule)) continue;

      // Diacritic-removal / correction rules ("type é then backspace -> e")
      // are not a PRODUCING method for a character. That answers the
      // "existing methods" question — but NOT the removal question, and
      // conflating the two is a defect. Such a rule's output store is a
      // DECONSTRUCTION table: `any(composed) + [K_BKSP] > index(comp-dia,1)`
      // pairs each composable output with the same output minus one diacritic.
      // A row exists there BECAUSE its character exists, so carving that
      // character must drop the row (and, via applyStoreSlotRemovals' pairing
      // graph, the coordinated `composed` partner — the now-dead combo).
      //
      // Concretely, on sil_cameroon_qwerty: carving `æ` must drop
      // `comp-dia#52`/`#98`, taking `composed#52` (`ǽ`) and `#98` (`ǣ`) with
      // them. Skipping the whole rule left `æ` sitting in `comp-dia`, which in
      // turn kept `æ` inside `buildProducedSet` — so BOTH touch consumers
      // concluded it was still produced and left its keycap standing:
      // `collectCarvedKeycapTexts`' survivor guard saw a live cross-paired
      // producer, and `deriveDesktopModifications`' produced-set diff saw no
      // change. Nominating the slot here fixes both at once; neither of those
      // two needs a change of its own.
      //
      // So: flag the rule instead of skipping it. Its store slots are still
      // swept below (nominated for removal, tagged `producedRole: 'used'` so
      // it never surfaces as a green "this is how you type it" method), while
      // whole-rule deletion and the `blocked` classification stay excluded
      // exactly as before — the surgical unit for a correction rule is always
      // the slot, never the rule, whose other rows serve other characters.
      const ruleContext = ruleContextElements(rule);
      const isBackspaceCorrectionRule = contributorInputHasBackspace(ruleContext, undefined);

      const isDeadkeyRule = ruleContext.some((el) => el.kind === 'deadkey');

      const outEls = rule.output as { kind: string; value?: string; storeRef?: string; offset?: number }[];

      // Per-rule alignment precompute (#2406): for each any() context element,
      // the output store names aligned to it. `inputSlotKeptByProducerGuard`
      // used to re-resolve this (with a context.filter allocation) per
      // (rule, slot, bucket) — millions of times on large keyboards.
      const alignedOutputStoresByAnyEl = new Map<object, string[]>();
      for (const el of ruleContext) {
        if (el.kind !== 'any') continue;
        const names: string[] = [];
        for (const outEl of outEls) {
          if ((outEl.kind !== 'index' && outEl.kind !== 'outs') || outEl.storeRef === undefined) {
            continue;
          }
          const aligned = resolveAlignedAnyElement(rule, group, {
            kind: outEl.kind,
            offset: outEl.kind === 'index' ? outEl.offset : 0,
          });
          if (aligned === el) names.push(outEl.storeRef);
        }
        alignedOutputStoresByAnyEl.set(el, names);
      }

      // Literal context taint (ruling §3): KMN contexts are flat conjunctions —
      // one unmatchable literal kills the rule. A tainted `char` context element
      // can't occur once R is carved, so the whole rule is nominated. No
      // producer guard: a dead rule's "production" was never real. Falls
      // through to slot nomination below ("remove everywhere" — the rule's own
      // tainted slots are still pruned; `seenRuleNodeIds` dedups the rule).
      // Backspace-correction rules are excluded: their surgical unit is the
      // slot, never the rule (see `isBackspaceCorrectionRule` above) — a
      // literal deconstruction rule like `é + BKSP -> e` is not a production
      // method, and its context literal is the deconstruction target, not a
      // match condition that kills the rule.
      if (!isBackspaceCorrectionRule) {
        // Per bucket, only the FIRST tainted literal is nominated — replicates
        // the single-target `break` for each bucket independently.
        const contextHandled = new Set<string>();
        for (const el of ruleContext) {
          if (el.kind !== 'char') continue;
          for (const key of scope.matchBuckets(el.value)) {
            if (contextHandled.has(key)) continue;
            contextHandled.add(key);
            const acc = accFor(key);
            if (!acc.seenRuleNodeIds.has(rule.nodeId)) {
              acc.seenRuleNodeIds.add(rule.nodeId);
              acc.ruleNodeIds.push(rule.nodeId);
              acc.ruleDescriptors.push({
                kind: 'keystroke',
                producedChar: el.value.normalize('NFC'),
                producedRole: 'used',
              });
            }
            addRuleLocation(acc, rule, group);
          }
        }
      }

      // Does THIS rule produce tainted chars on its own output side (store or
      // literal)? Candidates computed once per rule; each bucket filters them
      // with its own taint predicate ahead of §0, so §0 can gate its "used"
      // emission per-character — see `filterProducedForBucket`'s doc comment. A
      // rule that produces a tainted char is GREEN for that char regardless of
      // whether the same char also appears on that rule's input side; only a
      // char NOT produced on the output side gets to tag an input-side
      // occurrence "used".
      const producedCandidates = ruleProducedCandidates(outEls, storeMap, rule, group);
      const producedForBucketCache = new Map<string, Set<string>>();
      const producedForBucket = (key: string): Set<string> => {
        let s = producedForBucketCache.get(key);
        if (s === undefined) {
          s = filterProducedForBucket(producedCandidates, key, scope.testFor(key), storeTaintedByIndex);
          producedForBucketCache.set(key, s);
        }
        return s;
      };

      // Deadkey fan-out selector set (ruling §3): pairing-resolved any()
      // elements feeding an index()/outs() output — the selector side is NEVER
      // taint-tested. Only for deadkey fan-out rules (deadkey context, not a
      // backspace-correction rule); other rules' selectors are still tested.
      const skipSelectorElements =
        isDeadkeyRule && !isBackspaceCorrectionRule ? pairedSelectorElements(rule, group) : undefined;

      // (0) Input-store occurrences — any() context elements ("remove everywhere",
      //     #525 v2). Independent of the output-store/literal classification below
      //     (no early `continue` here): a rule's INPUT store slot for a tainted
      //     char is a contributor regardless of what that same rule's OUTPUT
      //     does — UNLESS the output ALSO produces that SPECIFIC char
      //     (`ruleProducedTaintedChars`), in which case the char is attributed
      //     via the output-side branch alone (green/"produced"), never a second,
      //     spurious blue "used" row. `notany()` is excluded here — only `any()`
      //     (the carve-scoped `notany()` hygiene nomination runs as its own
      //     section below).
      for (const el of ruleContext) {
        if (el.kind !== 'any') continue;
        if (skipSelectorElements?.has(el)) continue;
        const inputStore = storeMap.get(el.storeRef);
        if (inputStore === undefined || inputStore.isSystem) continue;
        const inputMatchedBuckets = new Set<string>();
        // Tainted items via the precomputed store index (#2406) — the same
        // stores are referenced by thousands of rules, so per-item bucket
        // matching runs once per store, not once per rule.
        for (const [i, { value, buckets }] of storeTaintIndex.get(inputStore.name) ?? []) {
          const itemChar = value.normalize('NFC');
          for (const key of buckets) {
            const test = scope.testFor(key);
            // Per-char suppression: if the output side produces this specific
            // char, the input occurrence is not a separate "used" contributor.
            if (producedForBucket(key).has(itemChar)) continue;
            // Cased-pair input-side guard (ruling §3): backspace-correction
            // rules drop deconstruction rows unconditionally; otherwise prune
            // an input-tainted row only when a paired kept output remains
            // producible elsewhere.
            if (
              !isBackspaceCorrectionRule &&
              inputSlotKeptByProducerGuard(
                alignedOutputStoresByAnyEl.get(el) ?? [],
                storeMap,
                i,
                test,
                producerIndex,
              )
            ) {
              continue;
            }
            const acc = accFor(key);
            // The input side alone doesn't cheaply resolve a deadkey's
            // mark/base (that requires the OUTPUT-side alignment below), so
            // this descriptor deliberately leaves mark/base/storeDisplayName
            // absent when it's a deadkey-context rule — the studio's
            // fallback template covers it. A non-deadkey input match still
            // gets a `storeDisplayName`, same as an output-side match.
            addStoreSlot(
              acc,
              makeSlotId(inputStore.nodeId, i),
              'input',
              isDeadkeyRule
                ? { kind: 'deadkey', producedChar: itemChar, producedRole: 'used' }
                : {
                    kind: 'store-slot',
                    producedChar: itemChar,
                    producedRole: 'used',
                    ...storeDisplayNameField(inputStore.name),
                  },
            );
            addLocation(acc, 'store', inputStore.name, inputStore.nodeId);
            inputMatchedBuckets.add(key);
          }
        }
        for (const key of inputMatchedBuckets) addRuleLocation(accFor(key), rule, group);
      }

      // (a) Store-produced tainted char — the character is emitted through an
      //     index()/outs() over a store (base-layer alphabet fan-out OR a
      //     deadkey fan-out). The surgical unit is the tainted store SLOT
      //     (a drop, coordinated by applyStoreSlotRemovals with any paired
      //     store), NEVER the whole rule — the rule produces the entire
      //     store's worth of characters, so deleting it would remove them all.
      //     Deconstruction pairs nominate on EITHER side's taint (ruling §3).
      // Buckets whose store side matched on this rule — each skips the
      // literal-output branch below for its own bucket, replicating the
      // single-target `continue`.
      const storeMatchedBuckets = new Set<string>();
      for (const el of outEls) {
        if ((el.kind === 'index' || el.kind === 'outs') && el.storeRef !== undefined) {
          const store = storeMap.get(el.storeRef);
          if (store === undefined || store.isSystem) continue;
          // Hoisted per output element (#2406): the aligned any() element and
          // its store depend on the rule+element, not the slot — only the
          // aligned ITEM (baseItem below) is per-slot.
          const alignedAnyEl = resolveAlignedAnyElement(rule, group, { kind: el.kind, offset: el.offset });
          const anyStore = alignedAnyEl !== undefined ? storeMap.get(alignedAnyEl.storeRef) : undefined;
          const outTaint = storeTaintIndex.get(store.name);
          const inTaint = anyStore !== undefined ? storeTaintIndex.get(anyStore.name) : undefined;
          for (let i = 0; i < store.items.length; i++) {
            const item = store.items[i];
            if (item === undefined || item.kind !== 'char') continue;
            const value = item.value;
            // Buckets tainted by the output item or (for deconstruction
            // rules) by the aligned input item — both via the precomputed
            // index's point lookups (#2406). Every char item is visited, not
            // just tainted ones: a deconstruction pair nominates on EITHER
            // side's taint (ruling §3).
            const outBuckets = outTaint?.get(i)?.buckets;
            const baseItem = anyStore?.items[i];
            const inBuckets =
              baseItem !== undefined && baseItem.kind === 'char'
                ? inTaint?.get(i)?.buckets
                : undefined;
            if (
              (outBuckets === undefined || outBuckets.length === 0) &&
              (inBuckets === undefined || inBuckets.length === 0)
            ) {
              continue;
            }
            const taintedKeys = new Set<string>([...(outBuckets ?? []), ...(inBuckets ?? [])]);
            for (const key of taintedKeys) {
              const test = scope.testFor(key);
              const baseTainted = baseItem !== undefined && baseItem.kind === 'char' && test(baseItem.value);
              const itemTainted = test(value);
              // For backspace-correction (deconstruction) rules, nominate the
              // output slot if EITHER side is tainted (ruling §3: prune both
              // aligned stores if either text side is tainted). The (0) loop
              // nominates the input side; the pairing graph in
              // applyStoreSlotRemovals coordinates the lockstep drop. For
              // NON-deconstruction rules, only the output item's own taint
              // nominates the output slot — an input-tainted aligned item must
              // not pull an untainted output slot along (the "surgical unit is
              // the slot" contract the tests assert).
              if (!itemTainted && !(baseTainted && isBackspaceCorrectionRule)) continue;
              const itemChar = value.normalize('NFC');
              const acc = accFor(key);

              // Reached only by pressing backspace — either the rule's context
              // carries K_BKSP directly, or this slot's ALIGNED input item
              // resolves to it. Not a producing method, so it gets the `'used'`
              // role/descriptor (never a green "existing method" row) — but it
              // IS nominated for removal, because a deconstruction row exists
              // only for as long as its character does. See the
              // `isBackspaceCorrectionRule` comment above for the worked
              // sil_cameroon_qwerty case.
              if (contributorInputHasBackspace(ruleContext, baseItem)) {
                addStoreSlot(acc, makeSlotId(store.nodeId, i), 'input', {
                  kind: 'store-slot',
                  producedChar: itemChar,
                  producedRole: 'used',
                  ...storeDisplayNameField(store.name),
                });
                addLocation(acc, 'store', store.name, store.nodeId);
                // Deliberately does NOT set `storeMatched`: that flag drives
                // `addRuleLocation` + the `continue` that suppresses the
                // literal-output branch below, both of which are producer-side
                // bookkeeping this slot must not claim.
                continue;
              }

              addStoreSlot(
                acc,
                makeSlotId(store.nodeId, i),
                'output',
                buildOutputSlotDescriptor(
                  rule,
                  isDeadkeyRule,
                  itemChar,
                  store.name,
                  i,
                  storeMap,
                  triggerKeystrokeByDeadkeyId,
                  alignedAnyEl,
                  baseItem,
                ),
              );
              addLocation(acc, 'store', store.name, store.nodeId);
              storeMatchedBuckets.add(key);
            }
          }
        }
      }
      for (const key of storeMatchedBuckets) {
        addRuleLocation(accFor(key), rule, group);
      }

      // (b) Literal output — tainted literal chars written out directly as one
      //     or more `char` elements (base+combining runs NFC-compose to one
      //     glyph). A fully-tainted literal output → whole-rule delete. A
      //     PARTIALLY-tainted literal output → whole-rule delete iff every KEPT
      //     output char remains producible elsewhere (producer guard, ruling
      //     §8 — a kept, still-typeable character must never lose a production
      //     method); otherwise the existing `blocked` classification.
      //     Per bucket: a bucket whose store side already matched skips this
      //     branch (replicating the single-target `continue`), as does every
      //     bucket on a backspace-correction rule.
      const charVals = outEls.filter((el) => el.kind === 'char').map((el) => el.value ?? '');
      if (charVals.length !== 0) {
        const onlyCharOutput = charVals.length === outEls.length;
        const wholeOutput = charVals.join('').normalize('NFC');
        for (const key of scope.bucketKeys) {
          if (storeMatchedBuckets.has(key)) {
            addRuleLocation(accFor(key), rule, group);
            continue;
          }
          if (isBackspaceCorrectionRule) continue;
          const test = scope.testFor(key);
          const acc = accFor(key);
          // Fully-tainted: every code point in the output is tainted (per-cp), OR
          // the output string is fully covered by carved-grapheme occurrences
          // (string-level taint for multi-char carved graphemes, ruling §2 — e.g.
          // carving the string 'GHG' taints the whole output 'GHG' even though
          // the individual cps 'G'/'H' are not tainted by 'GHG' alone).
          const isFullyTaintedOutput =
            onlyCharOutput &&
            ([...wholeOutput].every((cp) => test(cp)) ||
              isStringLevelFullyTainted(wholeOutput, scope.stringTargetsFor(key)));

          if (isFullyTaintedOutput) {
            // The rule's entire output is tainted → whole-rule delete.
            if (!acc.seenRuleNodeIds.has(rule.nodeId)) {
              acc.seenRuleNodeIds.add(rule.nodeId);
              acc.ruleNodeIds.push(rule.nodeId);
              const keystrokeDisplay = keystrokeDisplayForContext(ruleContext);
              // No aligned store slot for a plain literal-output rule — an
              // any()/index() context element (rare here) always falls back
              // (both slotIndex and alignedAnyElement are absent).
              const inputSequence = buildContextInputSequence(
                ruleContext,
                storeMap,
                triggerKeystrokeByDeadkeyId,
                undefined,
                undefined,
              );
              acc.ruleDescriptors.push({
                kind: 'keystroke',
                producedChar: wholeOutput,
                producedRole: 'produced',
                ...(keystrokeDisplay !== undefined ? { keystrokeDisplay } : {}),
                ...(inputSequence !== undefined ? { inputSequence, output: wholeOutput } : {}),
              });
            }
            addRuleLocation(acc, rule, group);
          } else if (test(wholeOutput)) {
            // Partially-tainted literal output: the tainted part can't be split
            // out surgically (literals aren't partially rewritable). Delete the
            // whole rule iff no kept output char is stranded; else blocked.
            // The producerIndex counts this rule itself, so >= 2 means another
            // producer exists besides this rule.
            const keptCodePoints = [...new Set(Array.from(wholeOutput))].filter((cp) => !test(cp));
            const strandFree = keptCodePoints.every((cp) => (producerIndex.get(cp) ?? 0) >= 2);
            if (strandFree) {
              if (!acc.seenRuleNodeIds.has(rule.nodeId)) {
                acc.seenRuleNodeIds.add(rule.nodeId);
                acc.ruleNodeIds.push(rule.nodeId);
                const keystrokeDisplay = keystrokeDisplayForContext(ruleContext);
                const inputSequence = buildContextInputSequence(
                  ruleContext,
                  storeMap,
                  triggerKeystrokeByDeadkeyId,
                  undefined,
                  undefined,
                );
                acc.ruleDescriptors.push({
                  kind: 'keystroke',
                  producedChar: wholeOutput,
                  producedRole: 'produced',
                  ...(keystrokeDisplay !== undefined ? { keystrokeDisplay } : {}),
                  ...(inputSequence !== undefined ? { inputSequence, output: wholeOutput } : {}),
                });
              }
              addRuleLocation(acc, rule, group);
            } else {
              // A kept char in this output has no other producer → genuinely blocked.
              acc.blocked.push({
                reason: `produces "${wholeOutput}" — "${scope.labelFor(key)}" can't be removed without affecting the rest of that output`,
                label: `${group.name} / ${rule.nodeId}`,
              });
              acc.blockedDescriptors.push({
                kind: 'blocked',
                producedChar: wholeOutput,
                producedRole: 'produced',
                blockedReasonCode: 'multi-char-output',
              });
            }
          }
        }
      }
    }
  }

  // --- 2b. notany() hygiene nomination (carve-scoped exception, ruling §3) ---  //
  // Removing a tainted char from a `notany()` store is behavior-neutral under
  // carve's closed model — the char can't occur in context anymore, so the
  // exclusion set doesn't effectively widen. Pruned for hygiene only. This is
  // carve-scoped: the general `notany-widens` block in applyStoreSlotRemovals
  // is untouched; the carve apply path opts in via `carveNotAnyHygiene`.
  for (const group of ir.groups) {
    for (const rule of group.rules) {
      if (isTriggerRule(rule)) continue;
      for (const el of ruleContextElements(rule)) {
        if (el.kind !== 'notany') continue;
        const store = storeMap.get(el.storeRef);
        if (store === undefined || store.isSystem) continue;
        const matchedBuckets = new Set<string>();
        // Tainted items via the precomputed store index (#2406).
        for (const [i, { value, buckets }] of storeTaintIndex.get(store.name) ?? []) {
          for (const key of buckets) {
            const acc = accFor(key);
            addStoreSlot(acc, makeSlotId(store.nodeId, i), 'input', {
              kind: 'store-slot',
              producedChar: value.normalize('NFC'),
              producedRole: 'used',
              ...storeDisplayNameField(store.name),
            });
            matchedBuckets.add(key);
          }
        }
        for (const key of matchedBuckets) addLocation(accFor(key), 'store', store.name, store.nodeId);
      }
    }
  }

  // --- 2c. "No rows left" whole-rule deletion (ruling §3) ---
  //
  // A rule whose every output store has no un-nominated char rows left is
  // dead: every character it could emit is being pruned. Nominate the whole
  // rule. Only fires when EVERY item of every index()/outs() output store is
  // a nominated char slot (a store with surviving non-char rows still has
  // rows, and a rule with literal char output was handled by the (b) loop).
  // Single pass on the base IR — no fixpoint (ruling §8).
  //
  // Per bucket: each bucket nominates its own slots, so each gets its own
  // no-rows-left pass over a snapshot of the buckets section 2 produced.
  for (const [bucketKey, acc] of [...buckets]) {
    const nominatedSlotByStore = new Map<string, Set<number>>();
    for (const slotId of acc.storeSlotIds) {
      const hashIdx = slotId.lastIndexOf('#');
      if (hashIdx < 0) continue;
      const storeNodeId = slotId.slice(0, hashIdx);
      const index = Number(slotId.slice(hashIdx + 1));
      if (!Number.isInteger(index) || index < 0) continue;
      let set = nominatedSlotByStore.get(storeNodeId);
      if (set === undefined) {
        set = new Set<number>();
        nominatedSlotByStore.set(storeNodeId, set);
      }
      set.add(index);
    }
    for (const group of ir.groups) {
      for (const rule of group.rules) {
        if (isTriggerRule(rule)) continue;
        if (acc.seenRuleNodeIds.has(rule.nodeId)) continue;
        if (rule.output.some((el) => el.kind === 'char')) continue;
        const outStores: KeyboardIR['stores'][number][] = [];
        for (const el of rule.output) {
          if ((el.kind !== 'index' && el.kind !== 'outs') || el.storeRef === undefined) continue;
          const store = storeMap.get(el.storeRef);
          if (store !== undefined) outStores.push(store);
        }
        if (outStores.length === 0) continue;
        const noRowsLeft = outStores.every(
          (store) =>
            store.items.length > 0 &&
            store.items.every((item, i) => {
              if (item.kind !== 'char') return false;
              return nominatedSlotByStore.get(store.nodeId)?.has(i) === true;
            }),
        );
        if (noRowsLeft) {
          acc.seenRuleNodeIds.add(rule.nodeId);
          acc.ruleNodeIds.push(rule.nodeId);
          acc.ruleDescriptors.push({
            kind: 'keystroke',
            producedChar: scope.labelFor(bucketKey),
            producedRole: 'produced',
          });
          addRuleLocation(acc, rule, group);
        }
      }
    }
  }

  // --- 3. Unreferenced-store sweep ("remove it everywhere", file hygiene) ---
  //
  // The rule walk above can only reach a store some rule actually mentions. A
  // store DECLARED but never referenced is invisible to it, so a carved
  // character stays behind in the emitted `.kmn` — e.g. sil_cameroon_qwerty
  // declares `store(letter)`, `store(lc)`, `store(uc)`, each appearing exactly
  // once in the whole file (its own declaration) and consumed by nothing.
  // Carving `æ` left `æ`/`Æ` sitting in all three.
  //
  // Scoped DELIBERATELY to stores with ZERO rule references, which makes the
  // drop provably behaviour-neutral: no rule matches through them, so nothing
  // can start or stop firing. In particular this never touches a store reached
  // by `notany()`, where dropping an item WIDENS what the rule matches — the
  // opposite of removal, and the hazard the module doc already calls out. A
  // store referenced by `any()`/`index()`/`outs()` is left entirely to the
  // rule walk above, which has the rule context needed to judge it.
  //
  // System stores (`&NAME`, `&VERSION`, …) are metadata, never character
  // inventory, and are excluded.
  const referencedStoreNames = new Set<string>();
  for (const group of ir.groups) {
    for (const rule of group.rules) {
      for (const el of ruleContextElements(rule)) {
        const ref = (el as { storeRef?: string }).storeRef;
        if (ref !== undefined) referencedStoreNames.add(ref);
      }
      for (const el of rule.output) {
        const ref = (el as { storeRef?: string }).storeRef;
        if (ref !== undefined) referencedStoreNames.add(ref);
      }
    }
  }
  for (const frag of ir.raw) {
    for (const el of frag.producedOutput ?? []) {
      const ref = (el as { storeRef?: string }).storeRef;
      if (ref !== undefined) referencedStoreNames.add(ref);
    }
  }

  // Per bucket: each bucket sweeps unreferenced stores for its own target.
  // `referencedStoreNames` above is taint-independent, computed once.
  for (const store of ir.stores) {
    // Ruling §4: skip system stores via `store.isSystem` — the codec strips
    // the `&` prefix and flags `isSystem` separately, so a name-prefix check
    // here would be dead code.
    if (store.isSystem) continue;
    if (referencedStoreNames.has(store.name)) continue;
    // A constituent of a positionally consumed composite reads as
    // unreferenced in this outs-stripped view, but apply would refuse its
    // slots — nominating them is chip noise (see blockedSweepStoreNodeIds).
    if (blockedSweepNodeIds.has(store.nodeId)) continue;
    const matchedBuckets = new Set<string>();
    // Tainted items via the precomputed store index (#2406).
    for (const [i, { value, buckets }] of storeTaintIndex.get(store.name) ?? []) {
      for (const key of buckets) {
        const acc = accFor(key);
        addStoreSlot(acc, makeSlotId(store.nodeId, i), 'input', {
          kind: 'store-slot',
          producedChar: value.normalize('NFC'),
          producedRole: 'used',
          ...storeDisplayNameField(store.name),
        });
        matchedBuckets.add(key);
      }
    }
    for (const key of matchedBuckets) addLocation(accFor(key), 'store', store.name, store.nodeId);
  }

  return buckets;
}

/**
 * Assemble one `CharContributors` record from a bucket.
 */
function bucketToRecord(
  acc: ContributorBucket,
  targetChar: string,
  carvedDiagnostics: { grapheme: string; kind: 'diacritic' | 'base' }[],
): CharContributors {
  return {
    targetChar,
    carvedDiagnostics,
    ruleNodeIds: acc.ruleNodeIds,
    storeSlotIds: acc.storeSlotIds,
    storeSlots: acc.storeSlots,
    locations: acc.locations,
    blocked: acc.blocked,
    descriptors: [...acc.ruleDescriptors, ...acc.storeSlotDescriptors, ...acc.blockedDescriptors],
  };
}

/**
 * The set-mode scope: one bucket whose taint test is the historical
 * `buildTaintTest(R)` predicate, so `collectTaintedContributors` runs the
 * exact same matching logic as before the batched core existed.
 */
function setTaintScope(
  R: ReadonlySet<string>,
  targetLabel: string,
  carvedDiagnostics: CharContributors['carvedDiagnostics'],
): { scope: TaintScope; targetLabel: string; carvedDiagnostics: CharContributors['carvedDiagnostics'] } {
  const isTainted = buildTaintTest(R);
  const scope: TaintScope = {
    bucketKeys: ['__set__'],
    matchBuckets: (value: string) => (isTainted(value) ? ['__set__'] : []),
    testFor: () => isTainted,
    stringTargetsFor: () => R,
    labelFor: () => targetLabel,
  };
  return { scope, targetLabel, carvedDiagnostics };
}

export function collectTaintedContributors(
  source: KeyboardIR,
  carved: ReadonlySet<string>,
): CharContributors {
  // Pairs stores by position: read without outs() stores (see withoutOutsStores).
  const ir = withoutOutsStores(source);
  // Normalize the carved set to NFC so comparisons are canonical.
  const R = new Set([...carved].map((g) => g.normalize('NFC')));
  const carvedDiagnostics = [...R].map((grapheme) => ({
    grapheme,
    kind: classifyCarvedGrapheme(grapheme) as 'diacritic' | 'base',
  }));
  // Human-readable label for blocked reasons (the carved set, joined).
  const targetLabel = [...R].join(', ');
  const { scope } = setTaintScope(R, targetLabel, carvedDiagnostics);
  const buckets = collectIntoBuckets(ir, scope, blockedSweepStoreNodeIds(source));
  const acc = buckets.get('__set__') ?? newContributorBucket();
  return bucketToRecord(acc, targetLabel, carvedDiagnostics);
}

/**
 * Single-character wrapper preserving the historical per-character contract:
 * R = { targetChar }. The gallery's per-character cells and descriptors are
 * built on this; multi-character removals should aggregate into one carved
 * set and call {@link collectTaintedContributors} directly (ruling §1).
 *
 * @param ir         The KeyboardIR (after recognizePatterns() has run, if applicable).
 * @param targetChar The NFC character to find contributors for.
 * @returns          A CharContributors record (see interface above).
 */
export function collectCharContributors(ir: KeyboardIR, targetChar: string): CharContributors {
  return collectTaintedContributors(ir, new Set([targetChar]));
}

/**
 * Batched per-character contributor collection (#2406): one rule pass for
 * many target characters, returning one `CharContributors` record per
 * target (keyed by NFC form). Each record is identical to what
 * {@link collectCharContributors} returns for that character alone — the
 * shared core attributes every match to exactly the buckets whose taint
 * test the produced value satisfies — but the rule/store scans run once
 * instead of once per character.
 */
export function collectCharContributorsBatched(
  source: KeyboardIR,
  targetChars: ReadonlySet<string>,
): Map<string, CharContributors> {
  // Pairs stores by position: read without outs() stores (see withoutOutsStores).
  const ir = withoutOutsStores(source);
  // Normalize targets to NFC so comparisons are canonical (mirrors
  // collectTaintedContributors' R normalization).
  const keys = [...new Set([...targetChars].map((c) => c.normalize('NFC')))];
  const tests = new Map<string, (value: string) => boolean>();
  const testFor = (key: string): ((value: string) => boolean) => {
    let t = tests.get(key);
    if (t === undefined) {
      t = buildTaintTest(new Set([key]));
      tests.set(key, t);
    }
    return t;
  };
  const stringTargets = new Map<string, ReadonlySet<string>>();
  const stringTargetsFor = (key: string): ReadonlySet<string> => {
    let s = stringTargets.get(key);
    if (s === undefined) {
      s = new Set([key]);
      stringTargets.set(key, s);
    }
    return s;
  };
  const matchBuckets = buildBucketMatcher(keys);
  const scope: TaintScope = {
    bucketKeys: keys,
    matchBuckets,
    testFor,
    stringTargetsFor,
    labelFor: (key) => key,
  };
  const buckets = collectIntoBuckets(ir, scope, blockedSweepStoreNodeIds(source));
  const out = new Map<string, CharContributors>();
  for (const key of keys) {
    const acc = buckets.get(key) ?? newContributorBucket();
    out.set(key, bucketToRecord(acc, key, [
      { grapheme: key, kind: classifyCarvedGrapheme(key) as 'diacritic' | 'base' },
    ]));
  }
  return out;
}

// ---------------------------------------------------------------------------
// Internal helper — output-side store-slot descriptor (deadkey mark/base or
// plain store-slot friendly name)
// ---------------------------------------------------------------------------

/**
 * Build the descriptor for an OUTPUT-side store-slot match (the "(a)
 * Store-produced target" loop). For a plain alphabet fan-out, this is just a
 * `storeDisplayName`. For an S-02 deadkey fan-out (`rule.context` carries a
 * `deadkey` element), attempts the cheap `mark`/`base` derivation:
 *   - `mark`  — via `triggerKeystrokeByDeadkeyId`, keyed by the rule's own
 *     `deadkey` context element's id (resolved by the trigger-rule pre-pass).
 *   - `base`  — the `any()`-consumed store's item at the SAME slot index as
 *     the matched output slot, from the SPECIFIC `any()` context element the
 *     matched output's `index()` `offset` pairs with.
 * Either piece is left absent (not fabricated) when it doesn't resolve.
 *
 * `alignedAnyEl`/`baseItem` are resolved ONCE by the caller (the "(a)"
 * loop, via {@link resolveAlignedAnyElement}) — BEFORE deciding whether to
 * call this at all, so the caller's backspace skip check and this
 * descriptor's `base`/`inputChar`/`inputKeystroke` derivation always agree
 * on which item is "the input" for this slot; passed in rather than
 * re-resolved here to keep that single resolution the only one.
 */
function buildOutputSlotDescriptor(
  rule: IRRule,
  isDeadkeyRule: boolean,
  producedChar: string,
  storeName: string,
  slotIndex: number,
  storeMap: ReadonlyMap<string, KeyboardIR['stores'][number]>,
  triggerKeystrokeByDeadkeyId: ReadonlyMap<number, string>,
  alignedAnyEl: (ContextElement & { kind: 'any' }) | undefined,
  baseItem: StoreItem | undefined,
): ContributorDescriptor {
  const inputSequence = buildContextInputSequence(
    ruleContextElements(rule),
    storeMap,
    triggerKeystrokeByDeadkeyId,
    slotIndex,
    alignedAnyEl,
  );
  const sequenceFields = inputSequence !== undefined ? { inputSequence, output: producedChar } : {};

  if (!isDeadkeyRule) {
    return {
      kind: 'store-slot',
      producedChar,
      producedRole: 'produced',
      ...storeDisplayNameField(storeName),
      ...typedInputField(baseItem),
      ...sequenceFields,
    };
  }

  const deadkeyEl = ruleContextElements(rule).find(
    (el): el is { kind: 'deadkey'; id: number } => el.kind === 'deadkey',
  );
  const mark = deadkeyEl !== undefined ? triggerKeystrokeByDeadkeyId.get(deadkeyEl.id) : undefined;

  const base = baseItem !== undefined && baseItem.kind === 'char' ? baseItem.value : undefined;

  return {
    kind: 'deadkey',
    producedChar,
    producedRole: 'produced',
    ...(mark !== undefined ? { mark } : {}),
    ...(base !== undefined ? { base } : {}),
    ...sequenceFields,
  };
}

/**
 * `exactOptionalPropertyTypes`-safe helper: derive a typed single-token input
 * field for a STORE-SLOT (non-deadkey) descriptor from the item aligned with
 * the matched output slot (the SAME item `base` uses for a deadkey
 * descriptor) — `inputChar` when it's a literal char item, `inputKeystroke`
 * when it's a vkey item (via `vkeyDisplayName`). Mutually exclusive; omits
 * both when `baseItem` is absent or a kind (deadkey/any/raw) with no single
 * cheap rendering — never fabricated.
 */
function typedInputField(
  baseItem: StoreItem | undefined,
): { inputChar: string } | { inputKeystroke: string } | Record<string, never> {
  if (baseItem === undefined) return {};
  if (baseItem.kind === 'char') return { inputChar: baseItem.value };
  if (baseItem.kind === 'vkey') {
    const keyName = vkeyDisplayName(baseItem.name);
    return keyName !== undefined ? { inputKeystroke: keyName } : {};
  }
  return {};
}
