// see spec.md §5a — KeyboardIR (keyboard intermediate representation) (Day-1 contract, pending #5b ratification at #232)
// Added 2026-06-08 (v1.1.0 KeyboardIR import amendment — docs/spec-amendment-2026-06-08-keyboardir.md)
// Field renames, type changes, and removals require a joint session + major version bump per spec §18.

import type { Pattern } from "./pattern";
import type { RemovalCapability } from "./removalCapability";

// ---------------------------------------------------------------------------
// Origin and node references
// ---------------------------------------------------------------------------

/**
 * How this IR came to exist in the studio: "imported" (parsed from an
 * existing .kmn by the codec) or "synthesized" (constructed in memory by
 * the studio — scaffolder output, working-copy derivation, synthesis
 * helpers).
 *
 * There is deliberately no third value for scaffolder-built IRs: the
 * retired "scaffolded" value was never stamped by any production code
 * (every IR birth goes through the parser), and its only consumer — the
 * §18.6 inventory check's origin guard — was deleted with it (spec 084
 * Batch 4, Matthew's streamline ruling 2026-10-13). Origin is provenance
 * metadata; no check gates on it.
 */
export type IROrigin = "imported" | "synthesized";

/** A typed reference to a single node in the IR, used for back-references. */
export interface IRNodeRef {
  kind: "rule" | "store" | "group" | "touchKey" | "kvksKey" | "comment" | "raw";
  nodeId: string;
}

// ---------------------------------------------------------------------------
// Detailed element types (finalised at #232 joint session)
// ---------------------------------------------------------------------------

/** A single item in a KMN store (character literal, virtual key, deadkey marker, etc.). */
export type StoreItem =
  | { kind: "char"; value: string }
  | { kind: "vkey"; name: string }
  | { kind: "deadkey"; id: number }
  /**
   * A named deadkey reference, `dk(name)` with a non-hex identifier (#2238,
   * implementing the #2232 ruling). The name IS the deadkey's identity in
   * Keyman (auto-registered on first use; the compiler folds it to an
   * internal number) and is stored verbatim — the spelling of this
   * occurrence. Identity comparisons fold ASCII case only, via
   * `deadkeyNameKey` in `ir/deadkeys.ts`; emit reproduces `dk(name)`
   * exactly as stored. All-hex tokens (`dk(dead)`, `dk(cafe)`) stay on the
   * numeric `deadkey` variant — the hex boundary does not move.
   */
  | { kind: "namedDeadkey"; name: string }
  | { kind: "any" }
  /**
   * `outs(store)` in a store body: inline expansion of another store's content.
   * A REFERENCE, never the expansion; `storeRef` keeps the name as written.
   * Analyses that need the expanded items resolve it through
   * `resolveStoreItems(ir, storeName)`, which guards against cycles. Additive
   * member (spec 116): the codec used to keep such a store as an opaque
   * `outs-expansion` fragment, and persisted drafts still hold that form.
   */
  | { kind: "outs"; storeRef: string }
  | { kind: "raw"; text: string };

/** An element in a KMN rule's context (LHS). */
export type ContextElement =
  | { kind: "char"; value: string }
  | { kind: "vkey"; name: string; modifiers: string[] }
  | { kind: "deadkey"; id: number }
  /** Named deadkey reference `dk(name)` — see the StoreItem variant. */
  | { kind: "namedDeadkey"; name: string }
  | { kind: "any"; storeRef: string }
  | { kind: "notany"; storeRef: string }
  | { kind: "context"; offset: number }
  | { kind: "index"; storeRef: string; offset: number }
  /**
   * The `value` string is used verbatim as the layout-name argument to `baselayout(...)` in emitted KMN.
   * It must not contain single-quote characters. Case is preserved here but the Keyman compiler compares case-insensitively.
   */
  | { kind: "baselayout"; value: string }
  /**
   * A KMN `if(store = 'value')` guard in context position (spec 103).
   * `store` is the store name verbatim, including the `&` prefix for system
   * stores; case is preserved as written (Keyman compares store names
   * case-insensitively). `value` is the compared literal, unquoted — the
   * codec owns quoting on emit. A guard produces no context character, but
   * it DOES occupy an element position: Keyman `index()` offsets count it
   * (the sil_ipa guarded shape `if(...) any(s) + "k" > index(t,2)` points
   * at the `any()` in element position 2). Equality only — a `<>` guard
   * stays an opaque fragment, never this variant.
   */
  | { kind: "if"; store: string; value: string }
  /**
   * A KMN `platform('touch')` condition in head position (spec 116). `value`
   * is the platform string, unquoted; the codec owns quoting on emit. Like an
   * `if` guard it produces no context character but occupies an element
   * position. A `platform()` that is not in the head cluster, or whose
   * argument is not a quoted literal, stays a `raw` element.
   */
  | { kind: "platform"; value: string }
  | { kind: "raw"; text: string };

/** An element in a KMN rule's output (RHS). */
export type OutputElement =
  | { kind: "char"; value: string }
  | { kind: "deadkey"; id: number }
  /** Named deadkey reference `dk(name)` — see the StoreItem variant. */
  | { kind: "namedDeadkey"; name: string }
  | { kind: "beep" }
  /**
   * The `nul` keyword — the rule produces nothing (suppression). Typed per
   * 076 FR-004 so the suppression compiler and Layer A check #8 can
   * distinguish "output nothing" from literal text structurally.
   */
  | { kind: "nul" }
  /**
   * A context reference in output position: the bare `context` keyword
   * re-emits the whole matched context, `context(N)` the Nth character of the
   * matched context (1-based). Typed per 076 FR-004. The bare keyword is
   * represented as `offset: 0` — offset 0 never arises from `context(0)`,
   * which the codec rejects (malformed), so the two are unambiguous.
   */
  | { kind: "context"; offset: number }
  | { kind: "index"; storeRef: string; offset: number }
  | { kind: "outs"; storeRef: string }
  /** `use(groupName)` group transition in output position — a control-flow
   *  jump to another group, not a character. Additive member (#268): the codec
   *  previously preserved this as an untyped `raw` blob; downstream consumers
   *  (recognizer, carve gallery) can now see the transition explicitly. */
  | { kind: "useGroup"; groupName: string }
  /**
   * `layer('shift')` layer switch (spec 116). `value` is the layer name,
   * unquoted. Produces no output character. A `layer()` whose argument is not
   * a quoted literal stays a `raw` element.
   */
  | { kind: "layer"; value: string }
  /**
   * `set(store = value)` — option or system store assignment such as
   * `set(&layer = 'x')` or `set(opt = '1')` (spec 116). `storeRef` keeps the
   * name as written, including the `&` of a system store. `value` holds the
   * grammar's `text+`: chars, deadkeys and `outs`, nothing else.
   */
  | { kind: "set"; storeRef: string; value: OutputElement[] }
  /** `save(store)` — persist an option store (spec 116). `storeRef` as written. */
  | { kind: "save"; storeRef: string }
  /** `reset(store)` — reset an option store to its saved or default value (spec 116). */
  | { kind: "reset"; storeRef: string }
  /** `call(store)` — call an external routine named by a store (spec 116). */
  | { kind: "call"; storeRef: string }
  /** `return` — return from a `call`ed rule set (spec 116). */
  | { kind: "return" }
  | { kind: "raw"; text: string };

/** A virtual key + modifier combination (used in the I2 round-trip enumeration corpus). */
export interface KeyChord {
  vkey: string;
  modifiers: string[];
}

/**
 * Origin of a touch-key placement — the single source the no-clobber
 * re-propagation rule reads (spec-014 FR-008/-009, provenance.contract.md).
 *
 * - "base-derived"       — derived from the base keyboard's touch layout.
 * - "physical-suggested" — proposed by the touchSuggest generator from a
 *                          physical-key decision (S-01/S-02/S-03/S-08).
 * - "hand-set"           — manually placed by the author; the conservative
 *                          default for pre-existing / untagged keys.
 *
 * `base-derived` and `physical-suggested` are the auto-managed states that
 * re-propagation may overwrite; `hand-set` (and any absent provenance, which
 * deserializes as `hand-set`) is never auto-clobbered.
 *
 * Carve-out (spec 035 R6): the rule above describes deserializing an
 * author-persisted layout, where absent provenance means "this was never
 * auto-tagged" and so is treated as `hand-set`. It does not describe the
 * scaffolder's carry-through path (`scaffoldTouchLayout`'s augment step,
 * `tagCarriedProvenance`): there, absent provenance on a key carried from an
 * existing `ir.touchLayout` is normalized to `base-derived` at derivation
 * time, since carried content is by definition base-derived, not an
 * author's manual placement. An explicit `hand-set` tag already present on
 * a carried key is still preserved untouched either way. So: absent-at-
 * deserialize still means `hand-set` for author-persisted layouts; absent
 * on generated/carried output is always resolved to an explicit tag before
 * it is handed back.
 */
export type TouchKeyProvenance =
  | "base-derived"
  | "physical-suggested"
  | "hand-set";

/** A single key node in a touch layout layer. */
export interface TouchKeyIR {
  nodeId: string;
  id: string;
  text?: string;
  /**
   * Origin of this key's placement (spec-014 FR-008). Optional/additive: an
   * absent or pre-existing-untagged key is treated as `"hand-set"` and is
   * never auto-clobbered by re-propagation. `"base-derived"` and
   * `"physical-suggested"` are the auto-managed states re-propagation owns.
   */
  provenance?: TouchKeyProvenance;
  /**
   * The author typed this key's keycap themselves (spec 065 FR-035).
   *
   * Additive and optional on purpose: an ABSENT flag reads as
   * "proposal-managed", which is the right default for every key in every
   * existing corpus layout — none of them were authored through the property
   * panel, so none of them have an author's keycap to protect.
   *
   * Set **only** from the property panel's keycap field on an author edit,
   * never from a proposal. Its one job is to suppress
   * `TOUCH_KEY_KEYCAP_MISMATCH`: an author who deliberately labelled a key
   * something unrelated to its output has already answered the question the
   * hint would ask.
   *
   * `emitKey` does **not** write it, so it does not survive export → reimport.
   * That is correct rather than a gap: it is a record of an editing session's
   * intent, not a property of the keyboard, and a reimported layout has no
   * author's-intent claim to make. A round-tripped key simply becomes
   * proposal-managed again.
   */
  keycapAuthored?: boolean;
  /** Small label shown in the key corner to signal a longpress menu exists. */
  hint?: string;
  output?: string;
  nextlayer?: string;
  /**
   * Per-key modifier override from .keyman-touch-layout `layer` (spec 063
   * FR-030). Names the modifier state this ONE key emits under, superseding the
   * containing layer's id for that key alone — so a key sitting on the
   * `default` layer can legitimately send its `shift` output.
   *
   * Load-bearing for two things beyond display: it is what disambiguates a real
   * corpus layout carrying the same key id twice within one layer (the
   * duplicate-id check's third exemption), and any "Sends:" display that reads
   * the containing layer instead of this field is wrong for exactly the keys
   * where the field exists.
   *
   * Populated from the same wire `layer` property as {@link layerAnnotation};
   * they carry the same source string but serve different consumers. This
   * `layer` is the authoritative, editable view the spec-063 key editor reads
   * and writes; `layerAnnotation` is the read-only best-effort surface the
   * engine's `layerClass`/mining consumers read (see its doc). The emitter
   * round-trips this edited `layer` when present, falling back to
   * `layerAnnotation` for keys the editor never touched.
   */
  layer?: string;
  /**
   * Longpress preselect from .keyman-touch-layout `default` (spec 063 FR-030).
   * Meaningful only on a sub-key: marks which entry of the parent's `sk[]` menu
   * is preselected when the longpress menu opens.
   */
  default?: boolean;
  /**
   * Raw `.keyman-touch-layout` wire-format `layer` annotation carried on this
   * key/sub-entry (e.g. an `sk[]` longpress sub-key tagged `"layer": "rightalt"`
   * — see `release/g/ghana/source/ghana.keyman-touch-layout`). This is a
   * free-text hint, NOT a validated reference to an actual top-level layer id:
   * corpus keyboards apply it inconsistently and sometimes name a layer that
   * does not exist top-level. Consumers must not treat it as authoritative
   * layer-routing data; see `enumerateTouchMethodsForChar`'s `layerClass`
   * bucketing, which reads the OUTER layer id instead and keeps this
   * annotation only as a cheap, best-effort surface.
   *
   * Carries the same wire value as {@link layer}; that field is the editable
   * authoritative view. See {@link layer} for how the two relate on emit.
   */
  layerAnnotation?: string;
  /** Sub-keys (longpress menu). */
  sk?: TouchKeyIR[];
  /** Directional gesture map (compass directions). */
  flick?: Partial<Record<"n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw", TouchKeyIR>>;
  /** Rapid successive taps cycling through characters. */
  multitap?: TouchKeyIR[];
  /**
   * Key class from .keyman-touch-layout `sp` (0 letter, 1 special, 2
   * active-special, 8 deadkey, 9 blank, 10 spacer) — the upstream
   * `TouchLayoutKeySp` enum, whose tail is `deadkey=8, blank=9, spacer=10`.
   * (This comment previously said `8 spacer`, which is where the spacer-class
   * predicate's `{8,10}` came from; the corrected set is `{9,10}`.)
   * The wire format encodes this as a JSON string (e.g. `"sp": "1"`); the IR normalizes it to a number.
   */
  sp?: number;
  /**
   * Relative key width (percent) from .keyman-touch-layout.
   * The wire format encodes this as a JSON string (e.g. `"width": "100"`); the IR normalizes it to a number.
   */
  width?: number;
  /**
   * Left padding (in Keyman layout units) from .keyman-touch-layout.
   * The wire format encodes this as a JSON string (e.g. `"pad": "50"`); the IR normalizes it to a number.
   * Default when absent: DEFAULT_PAD (15) applied by the KMW polyfill at render time.
   */
  pad?: number;
  /**
   * Display font family for this key from `.keyman-touch-layout` `font`
   * (per-key override of the platform font). A standard wire member the
   * parser previously dropped (spec 035 R9); carried so the codec round-trip
   * no longer loses it.
   */
  font?: string;
  /**
   * Display font size for this key from `.keyman-touch-layout` `fontsize`
   * (e.g. `".6em"`). A standard wire member the parser previously dropped;
   * carried as the raw string — Keyman accepts CSS-ish sizes here, so there
   * is no numeric normalization to preserve.
   */
  fontsize?: string;
  /**
   * Deadkey identifier from `.keyman-touch-layout` `dk`. A standard wire
   * member the parser previously dropped; carried opaquely.
   */
  dk?: string;
  /**
   * Wire-format encoding preservation for {@link sp} / {@link width} /
   * {@link pad} (#2083). The parser normalizes those fields to numbers for
   * consumers, but records the source encoding here so the emitter writes
   * back the source form (string vs number) instead of re-encoding — an
   * unedited key round-trips byte-faithfully. The hint is a fidelity
   * record only: no consumer may treat the two encodings as semantically
   * different (the scaffolder's `nextlayer` defaulting reads the numeric
   * value, #2215). Absent on synthesized keys; the emitter then uses the
   * Keyman-canonical string form.
   *
   * Self-validating (#2216): a hint is honoured only while it still denotes
   * the field's current numeric value (see `resolveWireEncoding`). A
   * mutator that changes the numeric deletes the matching hint; a hint that
   * survives anyway (a writer that forgot, a hand-built IR) is ignored at
   * emit in favour of the current value — never the other way round.
   */
  spWire?: string | number;
  /** Wire-format encoding preservation for {@link width}; see {@link spWire}. */
  widthWire?: string | number;
  /** Wire-format encoding preservation for {@link pad}; see {@link spWire}. */
  padWire?: string | number;
}

/** Diff produced by the I2 functional-equivalence round-trip check (decision D7, spec §14). */
export interface RoundTripDiff {
  corpus: string;
  /**
   * Bounded-enumeration parameters used to generate the corpus. Pinned to the diff so
   * divergence reports are reproducible across package versions even if the depth
   * constants later move (spec §14 D7, ratified at #232).
   */
  corpusSpec: {
    vkeyCount: number;
    modifierSets: string[][];
    deadkeyDepth: number;
  };
  inputCount: number;
  divergedInputs: Array<{
    input: KeyChord[];
    originalOutput: string;
    reemittedOutput: string;
  }>;
}

// ---------------------------------------------------------------------------
// IR node types
// ---------------------------------------------------------------------------

/** Metadata header (maps to KMN file-level &NAME / &COPYRIGHT / &VERSION store directives). */
export interface IRHeader {
  keyboardId: string;
  name: string;
  bcp47: string[];
  copyright: string;
  version: string;
  targets: string[];
  /** Additional file-level &-store directives beyond the typed fields above, in declaration order. Each entry is the raw KMN store body. */
  storeDirectives: string[];
  /**
   * KMN begin-directive encoding type, set by the parser from `begin Unicode`
   * or `begin ANSI`.  Absent when the keyboard was constructed in-memory
   * (synthesized) rather than imported.  Used by isMnemonicKeyboard() to detect
   * ANSI keyboards at import time without altering the stores array.
   */
  encoding?: "Unicode" | "ANSI";
  /**
   * The set of `begin` entry points, modelled for fidelity (spec 076 FR-004).
   * `main` is the group named in the `begin <encoding> > use(<group>)`
   * directive — the parser keeps it (first directive wins, mirroring
   * `encoding`) so the emitter reuses it instead of rebuilding a single
   * entry from the first non-readonly group. `newContext` / `postKeystroke`
   * record the presence of the reserved entry groups. Together with
   * {@link IRHeader.encoding} this is the full entry-point set.
   * `NewContext` and `PostKeystroke` groups are `readonly` and MUST NOT be
   * used as reorder hooks — they are modelled for fidelity only.
   * Absent when the keyboard was constructed in-memory (synthesized).
   */
  entryPoints?: {
    /** Group named in `begin <encoding> > use(<group>)`. */
    main?: string;
    /** The source declared a `group(NewContext)` entry group. */
    newContext?: boolean;
    /** The source declared a `group(PostKeystroke)` entry group. */
    postKeystroke?: boolean;
  };
}

/** A single KMN store declaration. */
/**
 * Target-selector prefix applied to a source line by kmcmplib:
 *   "keyman"     — `$keyman:`     applies to both Keyman desktop and KeymanWeb
 *   "keymanweb"  — `$keymanweb:`  applies to KeymanWeb only
 *   "keymanonly" — `$keymanonly:` applies to Keyman desktop only
 * Source: keyman/developer/src/kmcmplib/src/Compiler.cpp::GetLinePrefixType
 */
export type TargetSelector = "keyman" | "keymanweb" | "keymanonly";

export interface IRStore {
  nodeId: string;
  name: string;
  items: StoreItem[];
  /** True for system/compiler-directive stores (&NAME, &COPYRIGHT, etc.). */
  isSystem: boolean;
  /**
   * Ownership marker for stores synthesized by a rule-pack install
   * (spec 082 FR-015; sibling of {@link IRRule.ownedByBehaviour}). Format
   * `"<packId>/<behaviourId>"`. Lets uninstall remove exactly the stores the
   * install added, never a pre-existing same-named store.
   */
  ownedByBehaviour?: string;
  /**
   * Set when the source line carried a `$keyman[web|only]:` prefix.
   * Preserved structurally so the codec can round-trip per-target stores.
   */
  targetSelector?: TargetSelector;
  /**
   * 1-based source line number from the original .kmn file, set by the parser.
   * Used by the position-faithful emit path to interleave stores with fragments
   * and rules in their original source order when `ir.raw.length > 0`.
   * Absent for in-memory (synthesized) stores.
   */
  sourceLine?: number;
  /**
   * Additional 1-based source lines this store consumes beyond `sourceLine`,
   * set by the parser when a #2633 target-selector merge drops a twin line
   * whose content this store now carries (e.g. the dropped `$keymanweb:
   * store(x)` twin of a surviving desktop-body store, or a dropped header
   * statement whose value this store already declares). The text-splice
   * carve path deletes these lines together with the store: without them
   * the dropped line would survive a deletion and re-parse the twin back
   * into existence. Absent when the store consumes only `sourceLine`.
   */
  consumedSourceLines?: number[];
  /**
   * A trailing `c <comment>` on the store declaration line, captured so it
   * round-trips. Non-semantic (ignored by the semantic round-trip comparison),
   * but preserved on emit. Mirrors IRRule.trailingComment.
   */
  trailingComment?: string;
  /**
   * Marker for stores synthesized by the rules survey step (spec 082 pack
   * install). Set when the store is minted into the working IR; never by the
   * codec parser. The VFS projection splices marked stores absent from the
   * base IR into the projected artifact alongside the marked rules that
   * reference them. Sibling of {@link IRRule.rulesStepAdded} — including
   * its one deliberate exception: a guard store minted by the spec-104
   * key-identity commit composition carries this marker so the guard rule
   * that references it projects with its store.
   */
  rulesStepAdded?: true;
}

/** A KMN group (begin / group ... using keys). */
export interface IRGroup {
  nodeId: string;
  name: string;
  usingKeys: boolean;
  rules: IRRule[];
  /** True for groups the emitter must not modify (e.g. those inside a RawKmnFragment). */
  readonly: boolean;
  /**
   * 1-based source line number of the `group(...)` header token, set by the parser.
   * Used by the position-faithful emit path to attribute user stores to their owning
   * group by position (a store belongs to the group whose header sourceLine is the
   * greatest one <= the store's sourceLine). Absent for in-memory (synthesized) groups.
   */
  sourceLine?: number;
}

/** A single KMN rule within a group. */
export interface IRRule {
  nodeId: string;
  context: ContextElement[];
  output: OutputElement[];
  trailingComment?: string;
  /** ID of the Pattern that owns this node; set by the pattern recognizer. */
  ownedByPattern?: string;
  /**
   * Ownership marker for rules compiled from a behaviour (spec 082 FR-015;
   * 076 FR-002). Set by the behaviour compiler — e.g. rule-pack install
   * (`packages/engine/src/rulePacks/install.ts`) — never by the codec parser.
   * Format `"<packId>/<behaviourId>"`, e.g.
   * `"cameroon-diacritic-blocking/cameroon_diacritic_blocking"` or
   * `"carve-suppression"` for behaviour-owned suppression rules. Lets a rule
   * be recompiled, removed, and displayed by owner. A plain string (not a
   * union) so future behaviours reuse the marker without a contract change.
   * Mutually exclusive with {@link ownedByPattern} on one rule — see
   * IRRuleOwnershipSchema (spec 076 FR-002).
   */
  ownedByBehaviour?: string;
  /**
   * Set for group-transition rules of the form `match > use(g)` or
   * `nomatch > use(g)`. Preserved structurally so the codec can round-trip
   * the leading keyword — emit-without-this-field produces a bare `>`,
   * which kmcmplib rejects as KM_ERROR_KMCMP_InvalidToken.
   */
  matchKind?: "match" | "nomatch";
  /**
   * Set when the source line carried a `$keyman[web|only]:` prefix.
   * Preserved structurally so the codec can round-trip per-target rules.
   * See {@link TargetSelector} for the kmcmplib semantics.
   */
  targetSelector?: TargetSelector;
  /**
   * 1-based source line number from the original .kmn file, set by the parser.
   * Used by the position-faithful emit path to interleave rules with stores and
   * fragments in their original source order when `ir.raw.length > 0`.
   * Absent for in-memory (synthesized) rules.
   */
  sourceLine?: number;
  /**
   * Additional 1-based source lines this rule consumes beyond `sourceLine`,
   * set by the parser when a #2633 target-selector merge drops a twin line
   * whose content this rule now carries (e.g. the dropped `$keymanweb:
   * nomatch > nul` twin of a surviving `nomatch > beep`). The text-splice
   * carve path deletes these lines together with the rule: without them
   * the dropped line would survive a deletion and re-parse as an orphan
   * rule in the preceding group. Absent when the rule consumes only
   * `sourceLine`.
   */
  consumedSourceLines?: number[];
  /**
   * Marker for rules added by the rules survey step (spec 082: pack install,
   * guard synthesis, Narrow exceptions). Set by the studio/engine when the
   * rule is minted into the working IR; never by the codec parser. The VFS
   * projection (`projectWorkingCopyVfs`, via `deriveRuleAdditions`) splices
   * marked rules that are absent from the base IR into the projected
   * artifact in working-IR order, so they take effect in the preview and
   * download. Rules minted by other flows (context-tolerance replay, touch
   * rule synthesis) deliberately do NOT carry this marker — they reach the
   * artifact through their own projection paths. One deliberate exception:
   * the spec-104 key-identity commit composition
   * (`mergeSeveranceWithSynthesis`) stamps the severance transplant's
   * standing clones and the AssignPanel's synthesized rules with this
   * marker — that composition has no overlay replay path of its own, so
   * the additions seam is its only channel to the artifact, and the
   * projection's rename fix-up skips any rename whose target the stamped
   * additions already bind (no double projection).
   */
  rulesStepAdded?: true;
  /**
   * Which editor wrote this rule as a `kmn-edits` entry (spec 117). Its only
   * writers are the engine's `applyLayoutOp` (`"layout-tab"`) and
   * `applyIRChanges` (`"code-tab"`); never the codec parser. Layout
   * attribution reads it to label the rule hand-set. The emitter ignores it:
   * a rule carrying it emits byte-identically to the same rule without it.
   */
  authorEdit?: "layout-tab" | "code-tab";
}

/** A KMN comment node. */
export interface IRComment {
  nodeId: string;
  text: string;
  anchor: "leading" | "trailing" | "freestanding";
  anchorRef?: IRNodeRef;
  /**
   * 1-based source line number from the original .kmn file, set by the parser
   * (for a trailing comment, the anchor rule's own line). Used by the
   * text-splice carve path to remove a comment that cascades out with its
   * deleted anchor node. Absent for in-memory (synthesized)
   * comments and for IRs parsed before this field existed.
   */
  sourceLine?: number;
}

/**
 * A KMN fragment the codec could not map to a typed IR node.
 * Preserved verbatim at round-trip (decision D8, spec §14).
 * Rendered as a deletable card in the carve gallery; not survey-editable in v1.
 */
export interface RawKmnFragment {
  nodeId: string;
  origin: "imported";
  sourceText: string;
  /**
   * Named opaque-feature reason, e.g.:
   *   "save/set/reset option-store" | "call/return" | "indexed context(n)"
   *   | "outs()" | "SMP 5-digit literal"
   */
  reason: string;
  /**
   * Lenient best-effort item list for an opaque *store* fragment (outs() flattened,
   * SMP literals as char items, named deadkeys as deadkey items). Read-only
   * sketch for analysis; emit ignores it and uses `sourceText`. Absent when
   * nothing resolves or the fragment is not a store.
   */
  storeSketch?: StoreItem[];
  /**
   * 1-based source line number from the original .kmn file, set by the parser.
   * Used by the position-faithful emit path to interleave fragments with rules
   * and stores in their original source order when `ir.raw.length > 0`.
   * Absent for fragments with no traceable source line.
   */
  sourceLine?: number;
  /**
   * Additional 1-based source lines this fragment consumes beyond
   * `sourceLine` — currently only a dropped header statement whose value
   * this fragment already declares (see `consumedSourceLines` on
   * {@link IRStore}). The text-splice carve path deletes these lines
   * together with the fragment, so a re-parse cannot re-synthesise the
   * value from the surviving header. Absent when the fragment consumes
   * only `sourceLine`.
   */
  consumedSourceLines?: number[];
  /**
   * nodeId of the IRGroup that contains this fragment, or undefined for global
   * fragments (e.g. pre-begin unknown constructs). Used by the position-faithful
   * emit path to place fragments inside the correct group's output block.
   */
  groupNodeId?: string;
  /**
   * Best-effort typed sketch of this fragment's OUTPUT (RHS) side, extracted by
   * the codec at parse time for static produced-set analysis (the §8 inventory
   * diff). Output-side only — guard/context content is never included, so an
   * `if(opt = 'x')` guard's 'x' cannot appear here. Store references are kept
   * as refs and resolved against `ir.stores` at analysis time. Never consulted
   * by emit (`sourceText` remains the round-trip source of truth). Absent for
   * non-rule fragments (opaque store bodies, pre-begin lines), fragments from
   * older parses, and rules whose RHS has no statically producible content.
   */
  producedOutput?: OutputElement[];
}

/**
 * Parsed .keyman-touch-layout file.
 * The real file is a JSON object whose top-level keys are platform names; each
 * platform carries its own independent layer array with different key populations
 * and row counts. A flat `layers` shape would silently collapse one platform's data
 * on round-trip — hence the `platforms` wrapper (ratified at #232).
 */
export interface TouchLayoutIR {
  platforms: Array<{
    id: "phone" | "tablet" | "desktop";
    font?: string;
    /**
     * Platform-level display font size from `.keyman-touch-layout`
     * `fontsize`. A standard wire member the parser previously dropped;
     * carried as the raw string (see {@link TouchKeyIR.fontsize}).
     */
    fontsize?: string;
    /**
     * Whether the underlying desktop layout shows through this platform's
     * touch layers (Keyman `displayUnderlying`). A standard wire member the
     * parser previously dropped; preserved so the codec round-trip no longer
     * loses it (#2083).
     */
    displayUnderlying?: boolean;
    /**
     * Longpress hint style from `.keyman-touch-layout` `defaultHint` (e.g.
     * `"dot"`). Preserved verbatim when the source states it; the emitter no
     * longer materializes `"dot"` onto platforms that omit it (#2083).
     */
    defaultHint?: string;
    layers: Array<{
      id: string;
      rows: Array<{
        /**
         * Source row id from `.keyman-touch-layout` (`row.id`, 1-based in
         * Keyman-authored files). Preserved so the emitter writes back the
         * source id instead of regenerating `rowIdx + 1` (#2083). Absent on
         * synthesized rows; the emitter then falls back to 1-based ids.
         */
        id?: number;
        keys: TouchKeyIR[];
      }>;
    }>;
  }>;
  /**
   * Map from platform-id+layer-id+key-id to IR node reference, as an entry array
   * for JSON round-trip compatibility (spec §11).
   */
  nodeIds: Array<[string, IRNodeRef]>;
}

/**
 * File-level formatting of a .kvks that does not change what the keyboard
 * shows, recorded so the file can be written back byte for byte.
 */
export interface KvksTrivia {
  /** The source file began with a UTF-8 byte-order mark. */
  bom?: true;
  /**
   * Line terminator of the source file. Absent means LF (the emitter's
   * default for a KvksIR built from scratch); the parser records "crlf" for
   * the CRLF files Developer writes.
   */
  lineEnding?: "crlf" | "lf";
  /** The source file did not end with a line terminator. */
  noFinalNewline?: true;
  /** Attributes of `<encoding>` other than name / fontname / fontsize, in source order. */
  encodingExtraAttrs?: Array<[string, string]>;
  /** The source had no `<encoding>` element at all (a keyboard with no keys drawn). */
  noEncoding?: true;
  /** The source header had no `<flags>` element (Developer writes `<flags/>` when empty). */
  noFlagsElement?: true;
  /** Verbatim whitespace before `</header>` when non-canonical. */
  headerCloseWs?: string;
}

/** Formatting of one `<layer>` element. */
export interface KvksLayerTrivia {
  /** Verbatim whitespace before the `<layer>` tag, recorded only when non-canonical. */
  leadingWs?: string;
  /** Attributes other than `shift`, in source order. */
  extraAttrs?: Array<[string, string]>;
}

/** Formatting of one `<key>` element. */
export interface KvksKeyTrivia {
  /** Whitespace before the label text (or before `<bitmap>`), verbatim. */
  labelPrefix?: string;
  /** Whitespace after the label text (or after `</bitmap>`), verbatim. */
  labelSuffix?: string;
  /** The key was written as `<key .../>` rather than `<key></key>`. */
  selfClosing?: true;
  /**
   * Verbatim whitespace before the `<key>` tag (newline + indent, or a blank
   * line). Also the indent convention for a key added to the layer.
   */
  leadingWs?: string;
  /** Attributes other than `vkey` / `chars`, in source order. */
  extraAttrs?: Array<[string, string]>;
}

/**
 * Parsed .kvks file (visual keyboard XML).
 * `label` is the display text shown on the on-screen keyboard; `chars` is what the
 * key actually emits when activated. Real kvks files commonly use distinct values
 * (e.g. label="ZWNJ" with no emitted chars — the rule fires the codepoint).
 * Ratified shape at #232.
 */
export interface KvksIR {
  /** Optional KVKS version attribute from the <version> header element. */
  kvksVersion?: string;
  /** Optional keyboard display name from the <kbdname> header element. */
  kbdname?: string;
  /** Optional OSK font family from the `<encoding fontname="...">` attribute. */
  fontFamily?: string;
  layers: Array<{
    shift: string;
    /** File-layout detail for this layer; consumers can ignore it. */
    trivia?: KvksLayerTrivia;
    keys: Array<{
      vkey: string;
      /**
       * Display label shown on the on-screen keyboard. Whitespace around the
       * text is not part of the label (it lives in `trivia`).
       */
      label: string;
      /**
       * Characters emitted when the key is pressed; absent for label-only keys.
       * Present-but-empty (`chars=""`) is preserved as the empty string.
       */
      chars?: string;
      /**
       * Base64 payload of a `<bitmap>` child (the key's picture), verbatim
       * including its line breaks. Content, not layout: such keys carry an
       * empty `label`.
       */
      bitmap?: string;
      /** File-layout detail for this key; a hand-built key omits it. */
      trivia?: KvksKeyTrivia;
    }>;
  }>;
  /**
   * Second and later `<encoding>` elements (a few Developer files carry an
   * `ansi` block after the `unicode` one). `layers` / `fontFamily` /
   * `fontSize` above describe the first encoding only.
   */
  extraEncodings?: Array<{
    name: string;
    fontFamily?: string;
    fontSize?: string;
    extraAttrs?: Array<[string, string]>;
    layers: KvksIR["layers"];
  }>;
  /** The `<encoding name="...">` value; absent means `unicode`. Semantic, like `fontFamily`. */
  encodingName?: string;
  /** The `<encoding fontsize="...">` value, verbatim (Developer writes e.g. "-12"). Semantic, like `fontFamily`. */
  fontSize?: string;
  /** File-layout detail; consumers can ignore it, a hand-built IR omits it. */
  trivia?: KvksTrivia;
  usealtgr: boolean;
  /** Include the 102nd (ISO extra) key. Maps to `<key102/>` in the .kvks flags. */
  key102?: boolean;
  /** Show the underlying physical layout's key labels. Maps to `<displayunderlying/>`. */
  displayUnderlying?: boolean;
  /** Use the underlying physical layout. Maps to `<useunderlying/>` (DTD order: after displayunderlying, before usealtgr). */
  useUnderlying?: boolean;
  /**
   * Map from shift-state+vkey to IR node reference, as an entry array for JSON
   * round-trip compatibility (spec §11).
   */
  nodeIds: Array<[string, IRNodeRef]>;
}

// ---------------------------------------------------------------------------
// Facets (spec 048) — machine-derived base-keyboard classification, baked into
// the working-copy IR at instantiation and overridable thereafter.
// ---------------------------------------------------------------------------

/** Where a facet's effective value came from. */
export type FacetProvenance = "derived" | "overridden" | "undetermined";

/**
 * One facet's value + provenance, as read through the single effective-value
 * accessor (`getEffectiveFacet`, `@keyboard-studio/engine`'s facets module,
 * spec 048 FR-005). `value` is absent exactly when `provenance` is
 * "undetermined" — the derivation found no evidence (spec 048 Edge Case) —
 * never a silently-missing entry.
 */
export interface FacetValue {
  value?: string;
  provenance: FacetProvenance;
}

// ---------------------------------------------------------------------------
// Top-level IR and import report
// ---------------------------------------------------------------------------

/**
 * The typed, in-memory representation of a single Keyman keyboard.
 * Once a session exists in the studio the IR is the source of truth (decision D9, spec §14):
 * the survey, carve gallery, validator, and scaffolder all read and mutate the IR;
 * the emitter renders the final .kmn from the IR.
 * @see spec.md §5a
 */
export interface KeyboardIR {
  origin: IROrigin;
  header: IRHeader;
  stores: IRStore[];
  groups: IRGroup[];
  comments: IRComment[];
  raw: RawKmnFragment[];
  touchLayout?: TouchLayoutIR;
  visualKeyboard?: KvksIR;
  /** Patterns lifted from the IR by the pattern recognizer (origin: 'recognized'). */
  recognizedPatterns: Pattern[];
  /**
   * Base-keyboard facets derived once at working-copy instantiation (spec 048
   * FR-001/FR-003), keyed by facet id (e.g. `"casing"`). Additive/optional —
   * an IR with no facets baked in is unaffected (FR-009). Read the EFFECTIVE
   * value (override-aware) via `getEffectiveFacet` in
   * `@keyboard-studio/engine`'s facets module, not this field directly.
   */
  facets?: Record<string, FacetValue>;
  /**
   * Per-facet author/engine override, keyed by facet id (spec 048 FR-004).
   * Kept separate from `facets` (rather than overwriting the derived entry in
   * place) so clearing an override can restore the original derived value
   * without re-deriving it (FR-006) — see `setFacetOverride`/
   * `clearFacetOverride` in `@keyboard-studio/engine`'s facets module.
   */
  facetOverrides?: Record<string, string>;
}

/** Status returned by the codec after parsing a source keyboard. */
export enum ImportStatus {
  /** Codec parsed every token; I2 round-trip passes; no opaque fragments. */
  Clean = "clean",
  /** Codec parsed every token; I2 round-trip passes; some RawKmnFragment nodes present. */
  CleanWithOpaque = "clean-with-opaque",
  /** Codec encountered a syntax error and could not produce a usable IR. */
  ParseFailure = "parse-failure",
  /** I2 round-trip check: WASM oracle produces different output from original vs. re-emitted. */
  RoundTripDivergence = "round-trip-divergence",
}

/**
 * One Keyman 19-deprecated .kmn form the codec rewrote while parsing
 * (#2633). Keyman 19 deprecated these forms (upstream keymanapp/keyman
 * commit 45755d3894, shipped in 19.0.320-beta) and Keyman 20 removes them,
 * so the working copy must carry the modern equivalent. The parser still
 * ACCEPTS every form (a corpus keyboard using one must remain a valid
 * starting point); the rewrite is what the emitted .kmn carries. Each entry
 * is one visible rewrite: the decision record / as-built notes surface
 * renders these so the author can see exactly what changed.
 */
export type DeprecatedRewriteKind =
  | "header-statement"
  | "legacy-value-format"
  | "target-selector"
  | "version-raise";
export interface DeprecatedRewrite {
  kind: DeprecatedRewriteKind;
  /** 1-based source line of the original (deprecated) form. */
  sourceLine: number;
  /** Original source text of the deprecated form (trimmed). */
  sourceText: string;
  /** What it became in the modern IR / emitted .kmn. */
  rewrittenText: string;
}

/** Full report produced by the codec + Layer A' checks (I1-I5) after parsing a source keyboard. */
export interface ImportReport {
  keyboardId: string;
  status: ImportStatus;
  parseErrors: string[];
  /** Per-feature count of opaque fragments (populated by check I4). */
  opaqueFeatureInventory: Array<{ feature: string; count: number }>;
  /** Fraction of IR rules owned by a recognized Pattern (0–1). */
  recognizedRatio: number;
  /** Populated when status is RoundTripDivergence (check I2 failure). */
  roundTripDiff?: RoundTripDiff;
  /**
   * Deprecated .kmn forms the codec rewrote while parsing (#2633), in
   * source order. Absent when the parse produced no rewrites (or when the
   * report predates #2633). The as-built notes render these so the author
   * can see exactly what changed.
   */
  deprecatedRewrites?: DeprecatedRewrite[];
  /**
   * Per-node removal capability classifications produced by
   * `classifyRemovalCapabilities` at import time.
   * Entry-array form (mirroring `TouchLayoutIR.nodeIds`) for JSON round-trip
   * compatibility.  Keys are rule/fragment nodeIds plus output-store nodeId
   * aliases for S-02 slot tiles.
   */
  removalCapabilities?: Array<[string, RemovalCapability]>;
}
