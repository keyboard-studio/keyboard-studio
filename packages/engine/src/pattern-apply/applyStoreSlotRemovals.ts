// Store-slot removal: per-store-class dispatch for carving individual
// characters out of a store's items[] without breaking the rules that
// reference it.
//
// Originated as a single-purpose nul-fill transform for parallel-store
// deadkey patterns (the SIL Cameroon pattern). In that pattern, a rule like:
//
//   dk(003b) any(dkf003b) > index(dkt003b, 2)
//
// outputs ~83 characters: pressing the input key matching position P in
// `dkf003b` outputs `dkt003b[P]`. The FIRST approach to carving out ONE
// output character nul-filled the target slot in the output store only,
// leaving the input store untouched. That turned out to be unsafe on two
// counts:
//
//   1. Any store that was consumed BOTH as an any() input source AND as an
//      index()/outs() output target anywhere in the rule set (Cameroon's
//      `word` store is the paradigm case: `platform('touch') any(word)
//      any(final) + [K_SPACE] > index(word,2) index(final,3) ...` reads
//      AND writes `word` in the very same rule) was blocked from ANY edit
//      at all ("dual-use"), because the old classifier could not tell
//      whether the any() role and the index() role were positionally
//      related.
//   2. Even where nul-fill *was* applied (dkt003b), it created an INTERIOR
//      nul — a silent no-op sitting between real characters, rather than at
//      the store's existing TRAILING nul-padding tail — while the paired
//      INPUT store (dkf003b) kept the character that used to trigger it.
//      That is compile-clean (kmcmplib raises no new diagnostic) but the
//      idiom this codebase relies on is trailing-only nul padding; an
//      interior nul is unproven safe against the OSK runtime (e.g. keycap
//      captions), so it is avoided outright rather than shipped "probably
//      fine".
//
// The fix below replaces both problems with one mechanism: a **pairing
// graph** derived from every rule's `index()` output element, plus a
// **coordinated drop** (splice, never nul-fill) across every store the
// graph says is positionally tied to the one the caller targeted.
//
// --- Pairing graph -----------------------------------------------------
//
// For every rule whose output contains `index(B, n)`, resolve `n` as the
// 1-based ordinal of the rule's CONTEXT items, counted left-to-right and
// INCLUDING non-any() items (platform(), dk(), literal codepoints, vkeys —
// anything that occupies a context "slot"). The synthetic `{kind:"raw",
// text:"+"}` separator the codec inserts to mark the keystroke boundary is
// NOT a real kmcmplib context item (it is a codec/round-trip artifact), so
// it is excluded from the count before resolving `n`.
//
// If the n-th (post-`+`-exclusion) context item is `any(A)`, that is a
// resolved pairing: position i of A corresponds to position i of B for
// every i, because the compiled matcher reads A[i] and the compiled output
// writes B[i] for the SAME keystroke. `A` may equal `B` (Cameroon's `word`
// and `final` are self-paired this way — index(word,2) in a rule whose own
// context contains any(word) at position 2). Pairings union into pair-SETS
// (a store paired with two different stores in different rules joins one
// set), keyed by store NAME (rule elements reference stores by name, not
// nodeId).
//
// If the n-th context item does NOT resolve to an any() element (wrong
// kind, or n out of range), the target store's positions are load-bearing
// in a way this module cannot verify positionally — it is left in
// `unresolvedIndexOutputNames` and any edit to it (or to any store sharing
// its pair-set) is blocked, conservatively, rather than nul-filled.
//
// KNOWN LIMITATION (enforced, not just documented): this graph is built
// from a single per-rule scan of `rule.output` / `rule.context`. It cannot
// trace `index()` usage reached indirectly through `outs()`-nested group
// calls (e.g. an `outs(store)` output that hands control to another group
// whose OWN rules contain the real `index()` consumer) — a store whose
// only positional consumption is hidden behind such a call could otherwise
// be misclassified as unpaired-and-safe when it is not. Rather than accept
// that risk, ANY store referenced by `outs()` in ANY rule's output — in
// this IR, regardless of whether that particular usage looks positional —
// is blocked outright (`outs-reference-unanalyzed`), and the block
// propagates across its pair-set exactly like `unresolved-index-pairing`.
//
// A store body can also expand another store: `store(charlower)
// outs(alphalower) outs(digitlower) outs(extralower)` (typed as
// `StoreItem.outs` since spec 116; before that the composite was an opaque
// fragment and its constituents looked unreferenced). The composite's
// expanded positions ARE its constituents' positions concatenated, so a
// constituent inherits the composite's positional consumption: when the
// composite is pair-set/index/context-index/rule-`outs()` consumed (or
// named inside an opaque fragment, where its consumption cannot be
// traced), slot edits to every constituent are blocked with the same
// `outs-reference-unanalyzed` reason. Dropping a constituent slot there
// would shift the composite's expansion out of alignment with its paired
// store — and carving a constituent empty and removing it left the
// composite's `outs(constituent)` dangling (KMCMP 5251101, the
// nailangs/sil_kcho/sil_pan_africa sweep bucket). A constituent of a
// composite with no positional consumption (an unused composite, or one
// only matched by `any()`) stays a plain drop; if it empties, the
// emptied-store cleanup strips the now-dangling `outs()` item from the
// composite and says so in a notice.
//
// --- Coordinated drop ---------------------------------------------------
//
// A slot removal on any store in a pair-set is applied to EVERY store in
// that pair-set at the SAME item index — never as a nul-fill. Multiple
// positions targeted in one call are removed together (via `Array#filter`,
// which is inherently order-independent — no manual descending-splice
// bookkeeping needed). Self-paired stores (pair-set of size 1) are the
// trivial case: only one store is spliced, so match position and
// index-lookup stay the same value by construction.
//
// A store referenced via `outs()` in some rule's output is blocked
// outright (see the KNOWN LIMITATION above) rather than treated as safe —
// `outs()` emits the whole store's contents inline into whatever rule set
// it hands control to, and this module cannot see far enough to prove no
// hidden `index()` consumer depends on that store's positions.
//
// Dropping never creates an interior nul: existing trailing nul padding
// (the Cameroon dkt* idiom) is untouched, and kmcmplib's Layer-A check #9
// (index-target length >= any()-source length) is preserved automatically
// because paired stores are always spliced at the same positions in the
// same call, so their relative lengths never diverge.
//
// Slot id encoding (the engine<->studio seam — do not change):
//   "<storeNodeId>#<itemsIndex>"  where itemsIndex is 0-based into IRStore.items.
//   This differs from whole-node deletion ids (bare nodeId, no `#`) so the two can be
//   unambiguously partitioned at the call site.
//
// startIr is never mutated. Structural-sharing shallow copy:
//   { ...startIr, stores: startIr.stores.map(s => replacedById.get(s.nodeId) ?? s) }
// Untouched stores keep the same object reference; groups/comments/raw are passed
// through by reference.

import type { KeyboardIR, IRRule, IRStore, ContextElement, OutputElement } from "@keyboard-studio/contracts";
import { isNamedDeadkeyElement } from "@keyboard-studio/contracts";
import { parseSlotId } from "./slotId.js";
import { elementAtOffset, ruleContextElements, ruleKeystroke } from "../shared/rule-shape.js";
import {
  canonicalStoreName,
  compositeConstituents,
  fragmentNamedIdentifiers,
  storeBodyIsEmpty,
  storeBodyOutsRefs,
  stripStoreBodyOutsRefs,
} from "./storeOutsRefs.js";

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

/**
 * Result of {@link applyStoreSlotRemovals}.
 *
 * - `ir`           — new IR with targeted slots dropped (spliced), or left
 *                    alone (blocked) depending on each store's classification.
 * - `warnings`     — diagnostic messages for REAL problems only: malformed
 *                    ids, missing stores, blocked classes, refused
 *                    would-empty drops, and out-of-range/non-char indices
 *                    (empty array when nothing went wrong).
 * - `notices`      — informational messages about successful, expected
 *                    behavior — currently just the "dropped from every
 *                    member of a pair-set" confirmation when a drop was
 *                    coordinated. Never a problem; kept separate from
 *                    `warnings` so a UI surfacing `warnings` in an alert-severity
 *                    banner never renders a success notice as if it were one
 *                    (empty array when nothing noteworthy happened).
 * - `appliedCount` — number of individual store-item removals actually
 *                    performed (summed across every store in a coordinated
 *                    pair-set, not just the one the caller named).
 * - `cascaded`     — structured, inspectable form of the pair-set cascade:
 *                    one entry per (chosen slot, partner store) where a
 *                    removal reached a character the caller did NOT name.
 *                    See {@link CascadedSlotRemoval}.
 */
export interface StoreSlotRemovalResult {
  ir: KeyboardIR;
  warnings: string[];
  notices: string[];
  appliedCount: number;
  cascaded: CascadedSlotRemoval[];
  /**
   * Rules removed because every slot of a store they reference was carved
   * (see the "emptied store" cleanup in {@link applyStoreSlotRemovals}).
   * Empty when no store emptied. Re-derived from the start IR on every call,
   * so un-carving needs no restoration record.
   */
  removedRules: RemovedRuleRef[];
  /** Names of the stores dropped from the IR because they emptied or were orphaned. */
  removedStores: string[];
}

/** Identifies a rule dropped by the emptied-store cleanup. */
export interface RemovedRuleRef {
  groupNodeId: string;
  ruleNodeId: string;
}

/**
 * One partner character removed only because it is positionally paired with a
 * slot the author chose to remove (e.g. carving `a` in `comp-dia` also drops
 * `à` from `composed`, tied by `any(composed) + [K_BKSP] > index(comp-dia,1)`).
 * The cascade is required to keep every paired store the same length and
 * aligned; this record is what lets a caller say so out loud.
 *
 * - `position`         — the shared item index in every member of the pair-set.
 * - `chosen`           — a slot the caller named at `position` (store + char).
 * - `partner`          — the store whose item at `position` went with it, and
 *                        the character that was there.
 *
 * Only partners holding a character are reported; a nul filler or non-char
 * partner has nothing an author would recognise as "lost".
 */
export interface CascadedSlotRemoval {
  position: number;
  chosen: { storeName: string; char: string };
  partner: { storeName: string; char: string };
}

/**
 * Reason a store's targeted slots were blocked from any edit.
 *
 * - `system-store`             — &-prefixed compiler-directive store (e.g. &NAME).
 * - `notany-widens`            — store appears in a `notany()` context element;
 *                                 dropping an item from it WIDENS the exclusion set
 *                                 (a char that used to be excluded would now match),
 *                                 changing matcher semantics.
 * - `context-index-aligned`    — store appears in an `index()` context element;
 *                                 its positions are read by the matcher itself, not
 *                                 just produced as output, so dropping isn't safe
 *                                 without deeper analysis.
 * - `unresolved-index-pairing`   — store (or a store in its pairing set) is targeted
 *                                   by `index()` in some rule's output, but the
 *                                   pairing graph could not resolve that index() to a
 *                                   matching any() source in the same rule's context.
 *                                   Blocked conservatively — a coordinated drop could
 *                                   not be proven safe.
 * - `outs-reference-unanalyzed` — store (or a store in its pairing set) is referenced
 *                                   by `outs()` in some rule's output anywhere in the
 *                                   IR, or is expanded by `outs()` into a composite
 *                                   store whose own consumption is positional (or
 *                                   untraceable inside an opaque fragment). This
 *                                   module cannot trace `index()` consumption
 *                                   reached indirectly through an `outs()`-nested group
 *                                   call, so it fails CLOSED rather than risk treating
 *                                   a positionally-load-bearing store as safe to drop.
 *
 * A store whose `any()` context references live ONLY inside rules that add no new
 * content (an edit/undo repair or a bare `context` no-op guard — see
 * {@link ruleAddsNoNewContent}), and that is never itself an `index()`/`outs()` output
 * target, is NOT blocked here — it is still perfectly safe to drop (nothing else
 * depends on its positions). It is instead flagged `matchTableOnly` on the `drop`
 * result (see {@link StoreSlotEditMode}) — display-only metadata for a caller like the
 * studio's chip UI that wants to distinguish "this store's items are never actually
 * PRODUCED by any rule" from an ordinary drop, without refusing the edit itself. See
 * the {@link StoreSlotEditMode} doc comment for the full rationale — this used to be
 * a block reason (`input-only-match-table`) until it was found to also block the
 * engine's own dependent-combo cleanup (carving a character that lives ONLY in such a
 * store, e.g. a Backspace-unwrap input half, must still drop its row).
 *
 * (Replaces the earlier `dual-use` and `paired-input` reasons: both were
 * coarse stand-ins for "an any()-source and an index()-output target might
 * be positionally related, so refuse everything." The pairing graph now
 * resolves that relationship precisely and, when it resolves, treats it as
 * a normal coordinated `drop` rather than a block.)
 */
export type StoreSlotBlockReason =
  | "system-store"
  | "notany-widens"
  | "context-index-aligned"
  | "unresolved-index-pairing"
  | "outs-reference-unanalyzed";

/**
 * Per-store edit mode chosen by {@link classifyStoreSlotEdit}.
 *
 * `coordinatedWith` lists the OTHER store names (sorted, may be empty) that
 * a drop on this store will also splice at the same item index, because the
 * pairing graph ties them together. An empty array means a plain,
 * uncoordinated drop (unpaired any()-source, outs()-only output target, or
 * entirely unreferenced).
 *
 * `matchTableOnly` (drop only, omitted when false) is true when the store's
 * `any()` context references live ONLY inside rules that add no new content
 * (an edit/undo repair or a bare `context` no-op guard — see
 * {@link ruleAddsNoNewContent}) and it is never itself an `index()`/`outs()`
 * output target — i.e. this store's own items are never actually PRODUCED
 * by any rule; it only matches ALREADY-TYPED buffer content (e.g. a
 * precomposed grapheme an application NFC-normalized behind the scenes, or a
 * modifier chord guarded off punctuation). The edit is still a normal,
 * unblocked `drop` — nothing positionally depends on this store's items — but
 * a caller like the studio's chip UI can use this flag to avoid OFFERING
 * these items as removable "characters this keyboard can type", since they
 * never are. An ordinary paired input store (e.g. a dk()/any() deadkey
 * selector) has no `+` in its rule's context at all, so it is never flagged
 * here (do not confuse with a block reason — this was `input-only-match-table`
 * as a block reason until that was found to also block the engine's own
 * dependent-combo cleanup; see the module-level `StoreSlotBlockReason` doc
 * comment above).
 */
export type StoreSlotEditMode =
  | { mode: "drop"; coordinatedWith: string[]; matchTableOnly?: boolean }
  | { mode: "blocked"; reason: StoreSlotBlockReason };

// ---------------------------------------------------------------------------
// Pairing graph + usage analysis (built once per IR)
// ---------------------------------------------------------------------------

/** Usage flags for one store, keyed by name, gathered by a single scan over every rule. */
interface StoreUsageFlags {
  /** Store is a bare any() context source in some rule. */
  asAnySource: boolean;
  /** Store is a notany() context source in some rule. */
  asNotAny: boolean;
  /** Store is referenced by an index() context element in some rule (matcher reads it). */
  asContextIndex: boolean;
  /** Store is an index()/outs() output target in some rule (spec 051 T004). */
  asIndexOutputTarget: boolean;
  /**
   * Store is an any() context source in at least one rule that actually adds
   * new content — i.e. NOT an edit/undo (Backspace/Delete) repair rule and
   * NOT a bare `context` no-op guard rule (see {@link ruleAddsNoNewContent}).
   * False for a store whose ONLY any() references live inside such rules — a
   * match table over already-typed buffer content, or a guard that changes
   * nothing, never a production source.
   */
  asAnySourceInTypingRule: boolean;
}

/**
 * Store role derived from usage flags (spec 051 T004).
 * - "input": any()-consumed or notany()-excluded (context-side only)
 * - "output": index()/outs() target (output-side only)
 * - "both": used in both context and output
 * - "unused": not referenced at all (neither context nor output)
 */
export type StoreRole = "input" | "output" | "both" | "unused";

/**
 * Derive a store's {@link StoreRole} from the usage flags gathered by
 * {@link analyzeStores} (spec 051 T004).
 *
 * The collateral guard only needs "is this an output target?" and reads
 * `asIndexOutputTarget` directly; this is the full four-way view for callers
 * (and tests) that want to name a store's role rather than test one flag.
 *
 * CAVEAT — this is NOT the studio's display-role vocabulary, and the two
 * DISAGREE on one case. `storeRefRole` in
 * `packages/studio/src/lib/irToCarveNodes.ts` (the Inspector's "Linked pair"
 * panel) classifies a CONTEXT `index()` element as "output", because it aligns
 * with an output store. This function counts it context-side, because the
 * question here is edit safety — "does some rule READ this store to decide what
 * to match?" — and a matcher read makes a slot unsafe to drop for a different
 * reason than an emission does. Do not treat the two as interchangeable, and do
 * not wire this into a UI surface without reconciling that case first.
 *
 * @param analysis The whole-IR analysis from {@link analyzeStores}.
 * @param name     The store name to classify.
 */
export function storeRoleOf(analysis: StoreAnalysis, name: string): StoreRole {
  const usage = analysis.usageByName.get(name);
  if (usage === undefined) return "unused";
  // Context-side: consumed by any(), excluded by notany(), or read by a
  // context index(). All three mean "the store's chars are things you type".
  const isInput = usage.asAnySource || usage.asNotAny || usage.asContextIndex;
  const isOutput = usage.asIndexOutputTarget;
  if (isInput && isOutput) return "both";
  if (isOutput) return "output";
  if (isInput) return "input";
  return "unused";
}

/**
 * Full-IR analysis shared by {@link classifyStoreSlotEdit}, {@link describeStorePairing},
 * and {@link applyStoreSlotRemovals}. Exported (with {@link analyzeStores}) so a caller
 * that needs to classify or describe MANY stores against the same IR — e.g. the
 * studio's `toRailNodes` (once per store) or `recommendedRemovalChars` (once per
 * candidate store per candidate character) — can compute this once and pass it to
 * {@link classifyStoreSlotEdit} / {@link describeStorePairing}'s optional third
 * argument, instead of each call re-scanning every rule in the IR from scratch
 * (O(stores) or O(stores x chars) full-IR scans otherwise). Opaque to callers —
 * treat it as a token to pass back in, not a structure to read.
 */
export interface StoreAnalysis {
  storeByName: Map<string, IRStore>;
  usageByName: Map<string, StoreUsageFlags>;
  /** name -> full pair-set (including itself) for every name touched by a resolved index()-output pairing. */
  pairSets: Map<string, Set<string>>;
  /** Names targeted by index() in some rule's output whose pairing could NOT be resolved to an any() source. */
  unresolvedIndexOutputNames: Set<string>;
  /**
   * Names blocked by the outs() fail-closed rule: referenced by outs() in some
   * rule's output, or expanded by outs() into a composite store whose own
   * consumption is positional/untraceable — see the KNOWN LIMITATION note at
   * the top of this file.
   */
  outsReferencedNames: Set<string>;
}

// Trigger vkeys whose Keyman role is "erase/undo a level of composition" —
// i.e. react to text ALREADY in the buffer — rather than "compose new
// content" via a genuine forward keystroke. Mirrors NON_TYPING_TRIGGER_VKEYS
// in the studio's irToCarveNodes.ts (isNotAForwardTypingPath); kept as a
// separate engine-side copy because the engine must not import from the
// studio package (team-boundary invariant, spec §12) — update both sets if
// this list ever changes.
const NON_TYPING_TRIGGER_VKEYS = new Set(["K_BKSP", "K_DEL"]);

/**
 * True when `context`'s own trigger — the element right of the last `+`
 * separator, or the sole element for a bare single-element context with no
 * `+` at all — is an edit/undo key (Backspace/Delete) rather than a genuine
 * forward-typing keystroke. Used to tell an input-only MATCH TABLE (e.g. a
 * store that only matches an already-composed grapheme so a Backspace can
 * decompose it) apart from a genuine paired input store (e.g. a dk()/any()
 * deadkey selector, whose rule has no `+` at all and so is never flagged
 * here) — see {@link StoreSlotEditMode} `matchTableOnly`.
 */
function isEditOnlyTriggerRule(
  rule: { context: ContextElement[] },
  group: { usingKeys: boolean },
): boolean {
  const triggerEl = ruleKeystroke(rule, group);
  return triggerEl !== undefined && triggerEl.kind === "vkey" && NON_TYPING_TRIGGER_VKEYS.has(triggerEl.name.toUpperCase());
}

/**
 * True when `output` is the bare `context` guard keyword — kmcmplib's
 * "reproduce the match unchanged" no-op (parsed as `{kind:"raw",
 * text:"context"}` by older codec versions and as `{kind:"context", offset:0}`
 * since 076 FR-004 typed output-position context references; distinct from the
 * numbered `context(N)` context-position
 * element, a different construct). A rule with this output emits NOTHING —
 * it exists purely to eat a combination so a more general rule doesn't fire
 * (e.g. Cameroon's `any(diablock) + [RALT K_C] > context` guards a
 * modifier chord against firing on punctuation). A store referenced by
 * any()/notany() ONLY inside such guard rules is a match table exactly like
 * an edit-only-trigger store — see {@link StoreSlotEditMode}
 * `matchTableOnly`.
 */
function isBareContextGuardOutput(output: OutputElement[]): boolean {
  if (output.length !== 1) return false;
  const el = output[0];
  return (el?.kind === "raw" && el.text?.trim().toLowerCase() === "context") ||
         (el?.kind === "context" && el.offset === 0);
}

/**
 * True when `rule` emits no new content at all — combining
 * {@link isEditOnlyTriggerRule} (an edit/undo repair) and
 * {@link isBareContextGuardOutput} (a no-op guard). A store referenced by
 * any() ONLY inside such rules, and never itself an index()/outs() output
 * target, is never actually produced anywhere in the IR.
 */
function ruleAddsNoNewContent(
  rule: { context: ContextElement[]; output: OutputElement[] },
  group: { usingKeys: boolean },
): boolean {
  return isEditOnlyTriggerRule(rule, group) || isBareContextGuardOutput(rule.output);
}

/**
 * Positional-consumption names per analysis, registered by
 * {@link analyzeStores}. Kept off the public {@link StoreAnalysis} shape:
 * the seed list is fail-closed safety logic owned by analyzeStores, and a
 * second copy of it in a consumer would silently drift when a seed is
 * added here. Internal consumers read it via
 * {@link positionalStoreConsumerNames}.
 */
const positionalNamesByAnalysis = new WeakMap<StoreAnalysis, ReadonlySet<string>>();

/**
 * Canonical names of stores consumed positionally (or untraceably) in the
 * analyzed IR: index() pair-set members, unresolved index() targets,
 * rule-output outs() targets, context-index and notany() stores,
 * fragment-named composites/constituents, and every constituent of a
 * positional composite. Stripping or shrinking such a store's expansion
 * misaligns it against its paired store. Names are canonical (declared
 * spelling) even when the referencing rule wrote a case variant.
 */
export function positionalStoreConsumerNames(
  analysis: StoreAnalysis,
): ReadonlySet<string> {
  return positionalNamesByAnalysis.get(analysis) ?? new Set();
}

/**
 * Scan every rule once and build the shared usage + pairing analysis for the
 * whole IR. Reimplemented inline rather than importing a studio helper — the
 * engine must not import from the studio package (team-boundary invariant, spec §12).
 */
export function analyzeStores(ir: KeyboardIR): StoreAnalysis {
  const storeByName = new Map(ir.stores.map((s) => [s.name, s]));
  const usageByName = new Map<string, StoreUsageFlags>();
  const ensureUsage = (name: string): StoreUsageFlags => {
    let usage = usageByName.get(name);
    if (usage === undefined) {
      usage = {
        asAnySource: false,
        asNotAny: false,
        asContextIndex: false,
        asIndexOutputTarget: false,
        asAnySourceInTypingRule: false,
      };
      usageByName.set(name, usage);
    }
    return usage;
  };

  // Union-find over store names, populated only for names touched by an
  // index()-output element (resolved or not) — everything else stays out of
  // the pairing structure entirely (plain drop, no coordination).
  const parent = new Map<string, string>();
  const ensureNode = (name: string) => {
    if (!parent.has(name)) parent.set(name, name);
  };
  const find = (name: string): string => {
    let root = name;
    for (let next = parent.get(root); next !== undefined && next !== root; next = parent.get(root)) {
      root = next;
    }
    return root;
  };
  const union = (a: string, b: string) => {
    ensureNode(a);
    ensureNode(b);
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  };

  const unresolvedIndexOutputNames = new Set<string>();
  const outsReferencedNames = new Set<string>();

  for (const group of ir.groups) {
    for (const rule of group.rules) {
      // #2238 pin (km-lead ruling D7): a rule containing a name-carrying
      // deadkey element was an opaque fragment until #2238 and contributed
      // NOTHING to this analysis — its stores' chips were plain drops.
      // Keep it invisible here so typed named fan-outs do not silently gain
      // coordinated pair-drop (or blocked: unresolved-index-pairing)
      // posture; adoption is a separate consumer ruling.
      if (
        ruleContextElements(rule).some(isNamedDeadkeyElement) ||
        rule.output.some(isNamedDeadkeyElement)
      ) {
        continue;
      }

      const noNewContent = ruleAddsNoNewContent(rule, group);

      for (const el of ruleContextElements(rule)) {
        if (el.kind === "any") {
          const usage = ensureUsage(el.storeRef);
          usage.asAnySource = true;
          if (!noNewContent) usage.asAnySourceInTypingRule = true;
        } else if (el.kind === "notany") {
          ensureUsage(el.storeRef).asNotAny = true;
        } else if (el.kind === "index") {
          ensureUsage(el.storeRef).asContextIndex = true;
        }
      }

      for (const el of rule.output) {
        if (el.kind === "outs") {
          // Amendment 4: fail CLOSED on outs()-referenced stores — see the
          // KNOWN LIMITATION note above. Recorded regardless of whether this
          // particular outs() looks positional; any outs() reference is enough.
          outsReferencedNames.add(el.storeRef);
          // Spec 051 T004: mark as output target
          ensureUsage(el.storeRef).asIndexOutputTarget = true;
          continue;
        }
        if (el.kind !== "index") continue;
        // Spec 051 T004: mark as output target
        ensureUsage(el.storeRef).asIndexOutputTarget = true;
        ensureNode(el.storeRef);
        const target = elementAtOffset(rule, group, el.offset);
        if (target !== undefined && target.kind === "any") {
          union(el.storeRef, target.storeRef);
        } else {
          unresolvedIndexOutputNames.add(el.storeRef);
        }
      }
    }
  }

  const membersByRoot = new Map<string, Set<string>>();
  for (const name of parent.keys()) {
    const root = find(name);
    let members = membersByRoot.get(root);
    if (members === undefined) {
      members = new Set<string>();
      membersByRoot.set(root, members);
    }
    members.add(name);
  }
  const pairSets = new Map<string, Set<string>>();
  for (const name of parent.keys()) {
    const members = membersByRoot.get(find(name));
    if (members !== undefined) pairSets.set(name, members);
  }

  // Store-body outs() expansion: `store(comp) outs(a) outs(b)` makes comp's
  // expanded positions the concatenation of a's and b's, so a constituent
  // inherits comp's positional consumption (see the header note). Collect
  // the composite -> constituents edges, then propagate positional
  // consumption backwards through them (a constituent may itself be a
  // composite). A composite named inside an opaque fragment is treated as
  // positionally consumed: the fragment's use of it cannot be traced here.
  // A constituent named DIRECTLY inside a fragment is likewise positional —
  // the fragment may expand or match it by position, and seeding only the
  // composite's name left that constituent looking unreferenced.
  const canon = canonicalStoreName(ir);
  const constituentsOf = compositeConstituents(ir, canon);
  // Positional-consumption seeds, canonicalized: analysis maps key refs
  // as-written, so index(CharLower) must still reach declared `charlower`.
  const positional = new Set<string>(
    [...pairSets.keys(), ...unresolvedIndexOutputNames, ...outsReferencedNames].map(canon),
  );
  for (const [name, usage] of usageByName) {
    if (usage.asContextIndex) positional.add(canon(name));
  }
  if (constituentsOf.size > 0) {
    if (ir.raw.length > 0) {
      const fragmentNames = fragmentNamedIdentifiers(ir);
      for (const [composite, constituents] of constituentsOf) {
        if (fragmentNames.has(composite.toLowerCase())) positional.add(composite);
        for (const name of constituents) {
          if (fragmentNames.has(name.toLowerCase())) {
            positional.add(name);
            outsReferencedNames.add(name);
          }
        }
      }
    }
    // Backwards fixpoint: a positional composite's constituents are
    // positional too, and blocked under the same fail-closed reason as a
    // rule-output outs() reference.
    let grew = true;
    while (grew) {
      grew = false;
      for (const [composite, constituents] of constituentsOf) {
        if (!positional.has(composite)) continue;
        for (const name of constituents) {
          if (!positional.has(name)) {
            positional.add(name);
            grew = true;
          }
          outsReferencedNames.add(name);
        }
      }
    }
    // A constituent of a composite that a typing rule actually reads or
    // produces is itself produced through the composite — never a mere
    // match table. Reachability: rule-referenced composites (any() in a
    // typing rule, index()/outs() output), then their constituents
    // transitively.
    // notany() exclusion propagates the same way: dropping a constituent
    // slot shrinks the composite's exclusion set and widens matching, so a
    // constituent of a notany()-only composite is `notany-widens`, never a
    // plain drop. classifyStoreWithAnalysis still honours
    // carveNotAnyHygiene, so the carve apply path prunes it as hygiene.
    const notanyNames = new Set<string>();
    for (const [name, usage] of usageByName) {
      if (usage.asNotAny) notanyNames.add(canon(name));
    }
    grew = true;
    while (grew) {
      grew = false;
      for (const [composite, constituents] of constituentsOf) {
        if (!notanyNames.has(composite)) continue;
        ensureUsage(composite).asNotAny = true;
        for (const name of constituents) {
          if (!notanyNames.has(name)) {
            notanyNames.add(name);
            grew = true;
          }
          ensureUsage(name).asNotAny = true;
        }
      }
    }
    const produced = new Set<string>();
    for (const [name, usage] of usageByName) {
      if (usage.asAnySourceInTypingRule || usage.asIndexOutputTarget) produced.add(canon(name));
    }
    grew = true;
    while (grew) {
      grew = false;
      for (const [composite, constituents] of constituentsOf) {
        if (!produced.has(composite)) continue;
        for (const name of constituents) {
          if (!produced.has(name)) {
            produced.add(name);
            grew = true;
          }
          ensureUsage(name).asIndexOutputTarget = true;
        }
      }
    }
  }

  // notany() joins the registered set only AFTER composite propagation:
  // slot edits to a notany composite's constituent classify as
  // notany-widens (hygiene-prunable on the carve path), not as
  // outs-reference-unanalyzed, but whole-node stripping from a notany
  // composite widens the exclusion set and must block.
  for (const [name, usage] of usageByName) {
    if (usage.asNotAny) positional.add(canon(name));
  }
  const analysis: StoreAnalysis = {
    storeByName,
    usageByName,
    pairSets,
    unresolvedIndexOutputNames,
    outsReferencedNames,
  };
  positionalNamesByAnalysis.set(analysis, positional);
  return analysis;
}

/**
 * Classify how slots in `store` may be edited, given the shared
 * whole-IR {@link StoreAnalysis}. Decision order (first match wins):
 *
 *   1. `store.isSystem`                                    → blocked "system-store"
 *   2. referenced by `notany()`                            → blocked "notany-widens"
 *   3. referenced by `index()` in context                  → blocked "context-index-aligned"
 *   4. any store in its pairing set is referenced by `outs()`
 *      anywhere in the IR (Amendment 4, fail-closed)         → blocked "outs-reference-unanalyzed"
 *   5. any store in its pairing set has unresolved index() pairing,
 *      or is itself system/notany/context-index-aligned     → blocked (that member's reason)
 *   6. otherwise                                            → "drop", coordinated with its
 *                                                              pair-set peers (may be empty),
 *                                                              flagged `matchTableOnly` when
 *                                                              `store`'s own any() references
 *                                                              live ONLY inside edit/undo or
 *                                                              bare-guard rules (see
 *                                                              {@link StoreSlotEditMode})
 *
 * Steps 4-5 evaluate the WHOLE pair-set (not just `store` itself): a
 * coordinated drop touches every member, so if any member is unsafe to
 * touch, the whole coordinated group is unsafe from ANY entry point.
 * `matchTableOnly` deliberately looks only at `store`'s OWN usage flags (not
 * its pair-set) — it is a "does this store's own content ever get emitted?"
 * question, orthogonal to the positional-safety question steps 4-5 answer.
 */
function classifyStoreWithAnalysis(
  store: IRStore,
  analysis: StoreAnalysis,
  carveNotAnyHygiene = false,
): StoreSlotEditMode {
  if (store.isSystem) {
    return { mode: "blocked", reason: "system-store" };
  }

  const usage = analysis.usageByName.get(store.name);
  // Carve-scoped exception (issue #1809, ruling §3): removing a carved char
  // from a `notany()` store is behavior-neutral under carve's closed model —
  // the char can't occur in context anymore, so the exclusion set doesn't
  // effectively widen. The general `notany-widens` block is preserved by
  // default; only the carve apply path opts in via `carveNotAnyHygiene`.
  if (usage?.asNotAny === true && !carveNotAnyHygiene) {
    return { mode: "blocked", reason: "notany-widens" };
  }
  if (usage?.asContextIndex === true) {
    return { mode: "blocked", reason: "context-index-aligned" };
  }
  const matchTableOnly =
    usage?.asAnySource === true &&
    usage.asIndexOutputTarget !== true &&
    usage.asAnySourceInTypingRule !== true;

  const members = analysis.pairSets.get(store.name) ?? new Set([store.name]);

  for (const memberName of members) {
    if (analysis.outsReferencedNames.has(memberName)) {
      return { mode: "blocked", reason: "outs-reference-unanalyzed" };
    }
    if (analysis.unresolvedIndexOutputNames.has(memberName)) {
      return { mode: "blocked", reason: "unresolved-index-pairing" };
    }
    if (memberName === store.name) continue;
    const memberStore = analysis.storeByName.get(memberName);
    if (memberStore === undefined) continue; // unresolved peer name — nothing more to check
    if (memberStore.isSystem) {
      return { mode: "blocked", reason: "system-store" };
    }
    const memberUsage = analysis.usageByName.get(memberName);
    if (memberUsage?.asNotAny === true && !carveNotAnyHygiene) {
      return { mode: "blocked", reason: "notany-widens" };
    }
    if (memberUsage?.asContextIndex === true) {
      return { mode: "blocked", reason: "context-index-aligned" };
    }
  }

  const coordinatedWith = [...members].filter((name) => name !== store.name).sort();
  return matchTableOnly ? { mode: "drop", coordinatedWith, matchTableOnly } : { mode: "drop", coordinatedWith };
}

/**
 * Classify how slots in `store` may be edited, given its usage across every
 * rule in `ir`. Thin wrapper over the shared analysis for callers that only
 * have one store to classify (e.g. the studio's chip classifier).
 *
 * @param store    The store whose slots are being targeted.
 * @param ir       The full IR (scanned for every rule's use of every store, unless `analysis` is supplied).
 * @param analysis Optional precomputed {@link analyzeStores} result — pass this when
 *                 classifying many stores against the same `ir` (see the doc comment on
 *                 {@link StoreAnalysis}) to skip re-scanning every rule per call.
 */
export function classifyStoreSlotEdit(
  store: IRStore,
  ir: KeyboardIR,
  analysis: StoreAnalysis = analyzeStores(ir),
): StoreSlotEditMode {
  return classifyStoreWithAnalysis(store, analysis);
}

/**
 * How `store` relates, positionally, to other stores per the pairing graph —
 * the single source of truth for a "Linked pair" style display. Distinct
 * from {@link StoreSlotEditMode}: a store can be display-"cross"/"self"
 * paired and STILL editable (mode "drop"), or pairing can be "unresolved"
 * while the store is blocked from editing — the two questions ("is this
 * store part of a positional mechanism, and with whom?" vs. "can slots be
 * edited?") are related but not the same, so callers that only need display
 * info (e.g. the studio's Inspector "Linked pair" panel) don't have to
 * reverse-engineer it from {@link StoreSlotEditMode}.
 *
 * - `"none"`   — `store` is never targeted by a resolved OR unresolved
 *                `index()`-output element anywhere in the IR: no positional
 *                pairing relationship at all (an ordinary any()-source or
 *                orphan store).
 * - `"self"`   — `store` participates in the pairing graph, and its
 *                pair-set contains ONLY itself (e.g. Cameroon's `word` and
 *                `final`, each independently self-paired by their own
 *                `any()`/`index()` in the SAME rule — NOT paired with each
 *                other). Input and output side of the same mechanism.
 * - `"cross"`  — `store`'s pair-set contains one or more OTHER named stores
 *                (`partners`, sorted); a coordinated drop splices all of
 *                them at the same position.
 * - `"unresolved"` — `store` (or a store in its pair-set) is targeted by
 *                `index()` whose pairing couldn't be resolved to an any()
 *                source, or is referenced by `outs()` anywhere in the IR —
 *                the same conditions {@link classifyStoreSlotEdit} blocks on.
 */
export type StorePairingDescription =
  | { kind: "none" }
  | { kind: "self" }
  | { kind: "cross"; partners: string[] }
  | { kind: "unresolved" };

/**
 * Describe `store`'s pairing-graph relationship for display purposes (see
 * {@link StorePairingDescription}). Reuses the exact same shared analysis as
 * {@link classifyStoreSlotEdit} — never a separate cross-product heuristic —
 * so the "Linked pair" panel can never name a partnership the engine doesn't
 * actually couple.
 *
 * @param analysis Optional precomputed {@link analyzeStores} result — pass this when
 *                 describing many stores against the same `ir` (e.g. the studio's
 *                 `toRailNodes`, once per store) to skip re-scanning every rule per call.
 */
export function describeStorePairing(
  store: IRStore,
  ir: KeyboardIR,
  analysis: StoreAnalysis = analyzeStores(ir),
): StorePairingDescription {
  const members = analysis.pairSets.get(store.name);
  if (members === undefined) {
    // Not in the pairing graph via index() at all. A bare outs() reference
    // with no index()-output pairing anywhere still can't PROVE a positional
    // relationship, but it also isn't ONE this graph can name partners for —
    // report unresolved so the author isn't told "no pairing" about a store
    // that's blocked from editing for pairing-adjacent reasons.
    return analysis.outsReferencedNames.has(store.name) ? { kind: "unresolved" } : { kind: "none" };
  }

  for (const memberName of members) {
    if (
      analysis.unresolvedIndexOutputNames.has(memberName) ||
      analysis.outsReferencedNames.has(memberName)
    ) {
      return { kind: "unresolved" };
    }
  }

  const partners = [...members].filter((name) => name !== store.name).sort();
  return partners.length > 0 ? { kind: "cross", partners } : { kind: "self" };
}

/**
 * Human-readable explanation appended to a blocked-store warning (engine-side,
 * warning-log audience). Sibling: `blockReasonToDisabledReason` in the studio's
 * irToCarveNodes.ts switches over the same `StoreSlotBlockReason` union to produce
 * author-facing UI copy — a new reason must be added to both switches.
 */
function blockReasonMessage(reason: StoreSlotBlockReason): string {
  switch (reason) {
    case "system-store":
      return "it is a system/compiler-directive store.";
    case "notany-widens":
      return "it is referenced by notany() in a rule's context; dropping a char would widen matching.";
    case "context-index-aligned":
      return "it is referenced by index() in a rule's context; its positions are read by the matcher.";
    case "unresolved-index-pairing":
      return (
        "it (or a store in its pairing set) is targeted by index() in a rule's output, but that " +
        "index()'s pairing could not be resolved to a matching any() source; edits are blocked to " +
        "avoid corrupting index() alignment."
      );
    case "outs-reference-unanalyzed":
      return (
        "it (or a store in its pairing set) is referenced by outs() in a rule's output, or expanded " +
        "by outs() into a composite store whose positions are consumed positionally; this module " +
        "cannot trace index() usage reached indirectly through an outs()-nested group call, so edits " +
        "are blocked conservatively rather than risk corrupting a hidden positional consumer."
      );
  }
}

// ---------------------------------------------------------------------------
// Main export
// ---------------------------------------------------------------------------

/** One coordinated-drop unit: every store name in a pair-set, plus the union of requested positions. */
interface PairWork {
  /** Sorted store names in this pair-set (size 1 for an uncoordinated drop). */
  memberNames: string[];
  /** name -> positions directly requested for that store (a subset of unionPositions). */
  requestedByName: Map<string, Set<number>>;
  /** Union of every position requested for any member of this pair-set. */
  unionPositions: Set<number>;
}

function blockedWarning(store: IRStore, storeNodeId: string, reason: StoreSlotBlockReason): string {
  return (
    `[store-slot] store "${store.name}" (nodeId: ${storeNodeId}) is blocked from editing: ` +
    blockReasonMessage(reason)
  );
}

/**
 * Edit targeted store slots in a new IR without mutating `startIr`.
 *
 * Each `slotId` in `slotIds` must have the form `"<storeNodeId>#<itemsIndex>"`.
 * Slot ids are grouped by store, classified via the shared pairing-graph
 * analysis, and dispatched in pair-set batches: every store in a resolved
 * pair-set is spliced at the SAME positions in one pass, or the whole batch
 * is blocked/refused together.
 *
 * @param startIr  Source-of-truth IR. Never mutated.
 * @param slotIds Set of slot ids encoding which store items to edit.
 * @param options Optional behavior flags. `carveNotAnyHygiene` opts in to the
 *                carve-scoped `notany()` hygiene exception (issue #1809,
 *                ruling §3): tainted chars are pruned from `notany()` stores
 *                instead of blocking with "notany-widens". Only the carve
 *                apply path sets this; the default preserves the general
 *                `notany-widens` block.
 * @returns       New IR, diagnostic warnings, and count of applied edits.
 */
export function applyStoreSlotRemovals(
  startIr: KeyboardIR,
  slotIds: ReadonlySet<string>,
  options: { carveNotAnyHygiene?: boolean } = {},
): StoreSlotRemovalResult {
  const warnings: string[] = [];
  const notices: string[] = [];
  const cascaded: CascadedSlotRemoval[] = [];

  if (slotIds.size === 0) {
    return { ir: startIr, warnings, notices, appliedCount: 0, cascaded, removedRules: [], removedStores: [] };
  }

  // --- Parse and group slot ids by storeNodeId ----------------------------
  const targetsByStore = new Map<string, Set<number>>();

  for (const id of slotIds) {
    const parsed = parseSlotId(id);
    if (parsed === null) {
      warnings.push(
        `[store-slot] malformed slot id (expected "<storeNodeId>#<itemsIndex>"): ${id}`,
      );
      continue;
    }
    const { storeNodeId, itemsIndex } = parsed;

    let indexSet = targetsByStore.get(storeNodeId);
    if (indexSet === undefined) {
      indexSet = new Set<number>();
      targetsByStore.set(storeNodeId, indexSet);
    }
    indexSet.add(itemsIndex);
  }

  if (targetsByStore.size === 0) {
    // All ids were malformed.
    return { ir: startIr, warnings, notices, appliedCount: 0, cascaded, removedRules: [], removedStores: [] };
  }

  const analysis = analyzeStores(startIr);

  // --- Classify each directly-targeted store, grouping into pair-work -----
  const workByKey = new Map<string, PairWork>();

  for (const [storeNodeId, indexSet] of targetsByStore) {
    const store = startIr.stores.find((s) => s.nodeId === storeNodeId);
    if (store === undefined) {
      warnings.push(
        `[store-slot] store not found in IR (nodeId: ${storeNodeId}); slot(s) skipped.`,
      );
      continue;
    }

    const editMode = classifyStoreWithAnalysis(store, analysis, options.carveNotAnyHygiene ?? false);
    if (editMode.mode === "blocked") {
      warnings.push(blockedWarning(store, storeNodeId, editMode.reason));
      continue;
    }

    const memberNames = [store.name, ...editMode.coordinatedWith].sort();
    const key = memberNames.join("\x00"); // NUL-joined: unambiguous delimiter, unlike a plain space
    let work = workByKey.get(key);
    if (work === undefined) {
      work = { memberNames, requestedByName: new Map(), unionPositions: new Set() };
      workByKey.set(key, work);
    }

    let requested = work.requestedByName.get(store.name);
    if (requested === undefined) {
      requested = new Set<number>();
      work.requestedByName.set(store.name, requested);
    }
    for (const idx of indexSet) {
      requested.add(idx);
      work.unionPositions.add(idx);
    }
  }

  // --- Apply each pair-work batch ------------------------------------------
  const replacedById = new Map<string, IRStore>();
  let appliedCount = 0;
  // Stores whose every item was dropped, and the stores (the emptied ones plus
  // their pair-set peers) that may be left unreferenced once their rules go.
  const emptiedStoreNames = new Set<string>();
  const cleanupCandidates = new Set<string>();

  for (const work of workByKey.values()) {
    const coordinated = work.memberNames.length > 1;
    const memberLabel = () => work.memberNames.map((n) => `"${n}"`).join(", ");

    const memberStores = work.memberNames
      .map((name) => analysis.storeByName.get(name))
      .filter((s): s is IRStore => s !== undefined);

    // Validate every requested position: it must be in-range for EVERY
    // member (so the pair-set never diverges in length) and, for every
    // store where it was DIRECTLY requested, the item at that position must
    // be a char. A position's item kind is NEVER checked for a store where
    // the position is only a COORDINATED PARTNER (e.g. dropping a char in
    // dkf003b must be free to drop dkt003b's item at the same position even
    // when it's a nul filler, or a bare-any input store's vkey partner).
    const validPositions = new Set<number>();

    for (const pos of work.unionPositions) {
      let outOfRange = false;
      for (const s of memberStores) {
        if (pos < 0 || pos >= s.items.length) {
          warnings.push(
            `[store-slot] index ${pos} out of range for store "${s.name}" (length: ${s.items.length}); ` +
              (coordinated
                ? `coordinated slot skipped for paired stores ${memberLabel()}.`
                : `slot skipped.`),
          );
          outOfRange = true;
        }
      }
      if (outOfRange) continue;

      let badChar = false;
      for (const [name, requested] of work.requestedByName) {
        if (!requested.has(pos)) continue;
        const item = analysis.storeByName.get(name)?.items[pos];
        if (item === undefined || item.kind !== "char") {
          warnings.push(
            `[store-slot] index ${pos} in store "${name}" is not a char item ` +
              `(kind: ${item === undefined ? "undefined" : item.kind}); drop skipped for this slot.`,
          );
          badChar = true;
        }
      }
      if (badChar) continue;

      validPositions.add(pos);
    }

    if (validPositions.size === 0) continue;

    // A member left with no items is dropped together with every rule that
    // references it (see the cleanup below): an empty store consumed by any()
    // fails the build, and the rules that read it can never match once its
    // slots are carved.
    for (const s of memberStores) {
      // "Empty" includes a partner left holding only nul padding (an index()
      // target can be longer than its any() source, e.g. trailing dkt* nuls).
      const remaining = s.items.filter((_, i) => !validPositions.has(i));
      if (storeBodyIsEmpty({ items: remaining })) {
        emptiedStoreNames.add(s.name);
        cleanupCandidates.add(s.name);
        for (const m of memberStores) cleanupCandidates.add(m.name);
      }
    }

    for (const s of memberStores) {
      const newItems = s.items.filter((_, i) => !validPositions.has(i));
      replacedById.set(s.nodeId, { ...s, items: newItems });
      appliedCount += validPositions.size;
    }

    if (coordinated) {
      for (const pos of [...validPositions].sort((a, b) => a - b)) {
        let chosen: CascadedSlotRemoval["chosen"] | undefined;
        for (const name of work.memberNames) {
          if (!work.requestedByName.get(name)?.has(pos)) continue;
          const item = analysis.storeByName.get(name)?.items[pos];
          if (item?.kind === "char") {
            chosen = { storeName: name, char: item.value };
            break;
          }
        }
        if (chosen === undefined) continue;
        for (const name of work.memberNames) {
          if (work.requestedByName.get(name)?.has(pos)) continue;
          const item = analysis.storeByName.get(name)?.items[pos];
          if (item?.kind === "char") {
            cascaded.push({ position: pos, chosen, partner: { storeName: name, char: item.value } });
          }
        }
      }
      notices.push(
        `[store-slot] coordinated removal across paired stores ${memberLabel()}: dropped ` +
          `${validPositions.size} position(s) from each to preserve index() alignment.`,
      );
    }
  }

  if (replacedById.size === 0) {
    // Nothing survived the guards.
    return { ir: startIr, warnings, notices, appliedCount: 0, cascaded, removedRules: [], removedStores: [] };
  }

  // --- Structural-sharing shallow copy of the IR --------------------------
  let newIr: KeyboardIR = {
    ...startIr,
    stores: startIr.stores.map((s) => replacedById.get(s.nodeId) ?? s),
    // groups, comments, raw, touchLayout, visualKeyboard passed through by reference.
  };

  // --- Emptied-store cleanup ------------------------------------------------
  // Carving every slot of a store removes it, and every rule that references
  // it (any/notany/index in context, index/outs in output). Then any store the
  // removed rules were the last reference to goes too, so no empty or orphaned
  // store is emitted. A store-body `outs()` reference counts as a reference
  // here: a surviving composite's `outs(doomed)` item is stripped (with a
  // notice — leaving it would emit a dangling reference, KMCMP 5251101), a
  // composite emptied by that stripping is removed with its rules in turn,
  // and a not-emptied candidate still expanded by a surviving composite is
  // kept. The three steps iterate to a fixpoint. Derived from `startIr`
  // each call: un-carving re-derives, so no restoration record is needed.
  const removedRules: RemovedRuleRef[] = [];
  const removedStores: string[] = [];
  if (emptiedStoreNames.size > 0) {
    const doomed = new Set(emptiedStoreNames);
    // Case-insensitive store names: refs keep as-written spelling, doomed
    // holds declared spellings — canonicalize every ref before comparing.
    const canon = canonicalStoreName(startIr);
    const refsOf = (rule: IRRule): string[] => {
      const names: string[] = [];
      for (const el of [...ruleContextElements(rule), ...rule.output]) {
        if ("storeRef" in el) names.push(canon(el.storeRef));
      }
      return names;
    };
    const referencedBefore = new Set<string>();
    for (const group of startIr.groups) {
      for (const rule of group.rules) for (const n of refsOf(rule)) referencedBefore.add(n);
    }
    let groups = newIr.groups;
    let stores = newIr.stores;
    const strippedOuts: string[] = [];
    let changed = true;
    while (changed) {
      changed = false;
      // Rules referencing a doomed store go.
      groups = groups.map((group) => {
        const kept = group.rules.filter((rule) => {
          const refs = refsOf(rule);
          if (!refs.some((n) => doomed.has(n))) return true;
          removedRules.push({ groupNodeId: group.nodeId, ruleNodeId: rule.nodeId });
          for (const n of refs) cleanupCandidates.add(n);
          changed = true;
          return false;
        });
        return kept.length === group.rules.length ? group : { ...group, rules: kept };
      });
      // Orphaned candidates go — unless a surviving composite still expands
      // them, in which case their content is still live.
      const referencedAfter = new Set<string>();
      for (const group of groups) {
        for (const rule of group.rules) for (const n of refsOf(rule)) referencedAfter.add(n);
      }
      const expandedBySurvivor = new Set<string>();
      for (const store of stores) {
        if (doomed.has(store.name)) continue;
        for (const ref of storeBodyOutsRefs(store)) expandedBySurvivor.add(canon(ref));
      }
      for (const name of cleanupCandidates) {
        if (doomed.has(name)) continue;
        const store = analysis.storeByName.get(name);
        if (store === undefined || store.isSystem) continue;
        if (
          referencedBefore.has(name) &&
          !referencedAfter.has(name) &&
          !expandedBySurvivor.has(name)
        ) {
          doomed.add(name);
          changed = true;
        }
      }
      // Strip outs(doomed) items from surviving composites; a composite
      // emptied by the stripping is doomed in turn.
      stores = stores.map((store) => {
        if (doomed.has(store.name)) return store;
        const { store: stripped, strippedRefs } = stripStoreBodyOutsRefs(store, doomed, canon);
        if (strippedRefs.length === 0) return store;
        changed = true;
        for (const ref of strippedRefs) {
          strippedOuts.push(`outs(${ref}) from "${store.name}"`);
        }
        if (storeBodyIsEmpty(stripped)) {
          doomed.add(store.name);
        }
        return stripped;
      });
    }
    newIr = { ...newIr, groups, stores: stores.filter((s) => !doomed.has(s.name)) };
    removedStores.push(...[...doomed].sort());
    if (removedRules.length > 0) {
      notices.push(
        `[store-slot] every slot of ${[...emptiedStoreNames].sort().map((n) => `"${n}"`).join(", ")} was carved; ` +
          `removed the store(s) and ${removedRules.length} rule(s) that referenced them: ` +
          removedRules.map((r) => r.ruleNodeId).join(", "),
      );
    }
    if (strippedOuts.length > 0) {
      notices.push(
        `[store-slot] removed dangling store-expansion reference(s) ${strippedOuts.join(", ")} ` +
          `because the referenced store(s) were removed.`,
      );
    }
  }

  return { ir: newIr, warnings, notices, appliedCount, cascaded, removedRules, removedStores };
}
