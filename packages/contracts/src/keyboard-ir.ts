// spec.md §5a: KeyboardIR (keyboard intermediate representation) (Day-1 contract, pending #5b ratification at #232)
// Added 2026-06-08 (v1.1.0 KeyboardIR import amendment, docs/spec-amendment-2026-06-08-keyboardir.md)
// Field renames, type changes, and removals require a joint session + major version bump per spec §18.

import type { Pattern } from "./pattern";
import type { RemovalCapability } from "./removalCapability";

/**
 * "imported" (parsed from a .kmn by the codec) or "synthesized" (built in memory by the studio).
 * The retired "scaffolded" value was never stamped, and its only consumer, the §18.6 inventory
 * check's origin guard, was deleted with it (spec 084 Batch 4, Matthew's streamline ruling
 * 2026-10-13). Provenance metadata only; no check gates on it.
 */
export type IROrigin = "imported" | "synthesized";

export interface IRNodeRef {
  kind: "rule" | "store" | "group" | "touchKey" | "kvksKey" | "comment" | "raw";
  nodeId: string;
}

// Element types finalised at the #232 joint session.

export type StoreItem =
  | { kind: "char"; value: string }
  | { kind: "vkey"; name: string }
  | { kind: "deadkey"; id: number }
  /**
   * `dk(name)` with a non-hex identifier (#2238, implementing the #2232 ruling). The name is the
   * deadkey's identity in Keyman (auto-registered on first use; the compiler folds it to an
   * internal number), stored as spelled. Comparisons fold ASCII case only (`deadkeyNameKey` in
   * `ir/deadkeys.ts`); emit reproduces `dk(name)` exactly as stored. All-hex tokens (`dk(dead)`,
   * `dk(cafe)`) stay on the numeric `deadkey` variant: the hex boundary does not move.
   */
  | { kind: "namedDeadkey"; name: string }
  | { kind: "any" }
  /**
   * `outs(store)` in a store body: a reference, never the expansion; `storeRef` keeps the name as
   * written. Resolve it with `resolveStoreItems(ir, storeName)`, which guards against cycles.
   * Additive member (spec 116): the codec used to keep such a store as an opaque `outs-expansion`
   * fragment, and persisted drafts still hold that form.
   */
  | { kind: "outs"; storeRef: string }
  | { kind: "raw"; text: string };

export type ContextElement =
  | { kind: "char"; value: string }
  | { kind: "vkey"; name: string; modifiers: string[] }
  | { kind: "deadkey"; id: number }
  | { kind: "namedDeadkey"; name: string }
  | { kind: "any"; storeRef: string }
  | { kind: "notany"; storeRef: string }
  | { kind: "context"; offset: number }
  | { kind: "index"; storeRef: string; offset: number }
  /** Emitted verbatim as the `baselayout(...)` argument: no single quotes. Keyman compares it case-insensitively. */
  | { kind: "baselayout"; value: string }
  /**
   * `if(store = 'value')` guard in context position (spec 103). `store` is verbatim, with the `&`
   * of a system store (case preserved; Keyman compares store names case-insensitively); `value`
   * is the compared literal, unquoted (the codec owns quoting on emit). It produces no character
   * but occupies an element position that `index()` offsets count (the sil_ipa guarded shape
   * `if(...) any(s) + "k" > index(t,2)` points at the `any()` in position 2). Equality only: a
   * `<>` guard stays an opaque fragment, never this variant.
   */
  | { kind: "if"; store: string; value: string }
  /**
   * `platform('touch')` in head position (spec 116); `value` is unquoted and the codec owns
   * quoting on emit. Occupies an element position like `if`. Outside the head cluster, or with a
   * non-literal argument, it stays a `raw` element.
   */
  | { kind: "platform"; value: string }
  | { kind: "raw"; text: string };

export type OutputElement =
  | { kind: "char"; value: string }
  | { kind: "deadkey"; id: number }
  | { kind: "namedDeadkey"; name: string }
  | { kind: "beep" }
  /** `nul`: the rule produces nothing. Typed per 076 FR-004 so the suppression compiler and Layer A check #8 can tell it from literal text. */
  | { kind: "nul" }
  /**
   * Typed per 076 FR-004. `context(N)` is the Nth matched character (1-based); the bare `context`
   * keyword re-emits the whole matched context and is `offset: 0`, which `context(0)` never
   * yields because the codec rejects it as malformed, so the two are unambiguous.
   */
  | { kind: "context"; offset: number }
  | { kind: "index"; storeRef: string; offset: number }
  | { kind: "outs"; storeRef: string }
  /** `use(groupName)`: a jump to another group, not a character. Additive member (#268); formerly an untyped `raw`. */
  | { kind: "useGroup"; groupName: string }
  /** `layer('shift')` (spec 116), unquoted. A non-literal argument stays a `raw` element. */
  | { kind: "layer"; value: string }
  /**
   * `set(store = value)` on an option or system store (spec 116). `storeRef` is as written, with
   * the `&` of a system store; `value` holds chars, deadkeys and `outs` only.
   */
  | { kind: "set"; storeRef: string; value: OutputElement[] }
  /** `save(store)` (spec 116). */
  | { kind: "save"; storeRef: string }
  /** `reset(store)` (spec 116). */
  | { kind: "reset"; storeRef: string }
  /** `call(store)`: an external routine named by a store (spec 116). */
  | { kind: "call"; storeRef: string }
  /** `return` from a `call`ed rule set (spec 116). */
  | { kind: "return" }
  | { kind: "raw"; text: string };

/** A virtual key + modifier combination (used in the I2 round-trip enumeration corpus). */
export interface KeyChord {
  vkey: string;
  modifiers: string[];
}

/**
 * Origin of a touch-key placement, the one source the no-clobber re-propagation rule reads
 * (spec-014 FR-008/-009, provenance.contract.md). Re-propagation may overwrite "base-derived" and
 * "physical-suggested" (proposed by touchSuggest from an S-01/S-02/S-03/S-08 physical-key decision)
 * keys, never "hand-set" ones; absent provenance deserializes as "hand-set".
 * Carve-out (spec 035 R6): on the scaffolder's carry-through path a key carried from an existing
 * `ir.touchLayout` without provenance becomes "base-derived", while an explicit "hand-set" is kept.
 */
export type TouchKeyProvenance = "base-derived" | "physical-suggested" | "hand-set";

export interface TouchKeyIR {
  nodeId: string;
  id: string;
  text?: string;
  /** Placement origin (spec-014 FR-008). Optional/additive: absent reads as "hand-set". */
  provenance?: TouchKeyProvenance;
  /**
   * The author typed this keycap themselves (spec 065 FR-035). Additive and optional on purpose:
   * an absent flag reads as "proposal-managed", right for every key in every existing corpus
   * layout (none was authored through the property panel). Set only by the property panel's keycap
   * field on an author edit, never from a proposal; its one job is to suppress
   * `TOUCH_KEY_KEYCAP_MISMATCH` (an author who deliberately labelled a key something unrelated to
   * its output has already answered the question the hint would ask). `emitKey` does not write
   * it, so it does not survive export and reimport: that is correct, not a gap, since it records
   * an editing session's intent rather than a property of the keyboard. A reimported key is
   * proposal-managed again.
   */
  keycapAuthored?: boolean;
  /** Corner label signalling a longpress menu. */
  hint?: string;
  output?: string;
  nextlayer?: string;
  /**
   * Per-key modifier override from the wire `layer` (spec 063 FR-030): the modifier state this
   * one key emits under, superseding the containing layer's id (so a key on the `default` layer
   * can legitimately send its `shift` output). It also disambiguates a key id repeated within one
   * layer (the duplicate-id check's third exemption); a "Sends:" display that reads the
   * containing layer instead of this field is wrong for exactly the keys where it exists. It is
   * populated from the same wire `layer` property as `layerAnnotation` but serves a different
   * consumer: this is the authoritative, editable view the spec-063 key editor reads and writes;
   * the emitter writes it when present and falls back to `layerAnnotation`.
   */
  layer?: string;
  /** Wire `default` (spec 063 FR-030). Meaningful only on a sub-key: marks which entry of the parent's `sk[]` longpress menu is preselected when the menu opens. */
  default?: boolean;
  /**
   * The same wire `layer` value as a read-only, best-effort hint for the engine's `layerClass` and
   * mining consumers, e.g. an `sk[]` longpress sub-key tagged `"layer": "rightalt"` in
   * `release/g/ghana/source/ghana.keyman-touch-layout`. It is a free-text hint, not a validated
   * reference to a top-level layer id: corpus keyboards apply it inconsistently and sometimes name
   * a layer that does not exist, so consumers must not treat it as authoritative routing data
   * (`enumerateTouchMethodsForChar`'s `layerClass` bucketing reads the OUTER layer id instead).
   */
  layerAnnotation?: string;
  /** Longpress menu. */
  sk?: TouchKeyIR[];
  flick?: Partial<Record<"n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw", TouchKeyIR>>;
  multitap?: TouchKeyIR[];
  /**
   * Key class (0 letter, 1 special, 2 active-special, 8 deadkey, 9 blank, 10 spacer), the upstream
   * `TouchLayoutKeySp` enum, whose tail is `deadkey=8, blank=9, spacer=10`; the spacer-class set is
   * `{9,10}` (an earlier comment said `8 spacer`, which is where a wrong `{8,10}` came from). A
   * JSON string on the wire (e.g. `"sp": "1"`), normalized to a number here.
   */
  sp?: number;
  /** Relative width in percent; a JSON string on the wire (e.g. `"width": "100"`), normalized to a number here. */
  width?: number;
  /** Left padding in Keyman layout units; a JSON string on the wire (e.g. `"pad": "50"`), normalized to a number here. Absent: the KMW polyfill applies DEFAULT_PAD (15) at render time. */
  pad?: number;
  /** Wire `font`, a per-key override of the platform font that the parser used to drop (spec 035 R9); carried so the codec round-trip no longer loses it. */
  font?: string;
  /** Wire `fontsize` (e.g. `".6em"`), dropped by the parser before; carried as the raw string because Keyman accepts CSS-ish sizes, so there is no numeric normalization to preserve. */
  fontsize?: string;
  /** Wire `dk` deadkey identifier, dropped by the parser before; carried opaquely. */
  dk?: string;
  /**
   * Source encoding (string or number) of `sp`, so an unedited key round-trips byte-faithfully
   * (#2083): the parser normalizes `sp`/`width`/`pad` to numbers for consumers but records the
   * source encoding here so the emitter does not re-encode. A fidelity record only: no consumer
   * may treat the two encodings as semantically different (the scaffolder's `nextlayer` defaulting
   * reads the numeric value, #2215). Self-validating (#2216): honoured only while it still denotes
   * the current numeric value (`resolveWireEncoding`). A mutator that changes the numeric deletes
   * the matching hint; one that survives anyway (a writer that forgot, a hand-built IR) is ignored
   * at emit in favour of the current value, never the other way round. Absent on synthesized
   * keys, which emit the Keyman-canonical string form.
   */
  spWire?: string | number;
  /** As `spWire`, for `width`. */
  widthWire?: string | number;
  /** As `spWire`, for `pad`. */
  padWire?: string | number;
}

/** Diff produced by the I2 functional-equivalence round-trip check (decision D7, spec §14). */
export interface RoundTripDiff {
  corpus: string;
  /** Enumeration parameters, pinned so divergence reports stay reproducible if the depth constants move (spec §14 D7, ratified at #232). */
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

export interface IRHeader {
  keyboardId: string;
  name: string;
  bcp47: string[];
  copyright: string;
  version: string;
  targets: string[];
  /** Raw bodies of further file-level &-store directives, in declaration order. */
  storeDirectives: string[];
  /** From `begin Unicode` / `begin ANSI`; absent on synthesized keyboards. Used by isMnemonicKeyboard() to detect ANSI keyboards at import time without altering the stores array. */
  encoding?: "Unicode" | "ANSI";
  /**
   * The `begin` entry points, modelled for fidelity (spec 076 FR-004). `main` is the group of
   * `begin <encoding> > use(<group>)` (first directive wins, mirroring `encoding`), kept so the
   * emitter reuses it instead of rebuilding a single entry from the first non-readonly group.
   * `newContext` / `postKeystroke` record the presence of the reserved entry groups. `NewContext`
   * and `PostKeystroke` groups are `readonly` and MUST NOT be used as reorder hooks: they are
   * modelled for fidelity only. Absent on synthesized keyboards.
   */
  entryPoints?: {
    main?: string;
    newContext?: boolean;
    postKeystroke?: boolean;
  };
}

/**
 * kmcmplib line prefix: `$keyman:` (desktop and web), `$keymanweb:` (web only), `$keymanonly:`
 * (desktop only). Source: keyman/developer/src/kmcmplib/src/Compiler.cpp::GetLinePrefixType
 */
export type TargetSelector = "keyman" | "keymanweb" | "keymanonly";

export interface IRStore {
  nodeId: string;
  name: string;
  items: StoreItem[];
  /** System/compiler-directive store (&NAME, &COPYRIGHT, ...). */
  isSystem: boolean;
  /** `"<packId>/<behaviourId>"` of the rule-pack install that synthesized the store (spec 082 FR-015), so uninstall removes only what install added. */
  ownedByBehaviour?: string;
  /** Set when the source line carried a `$keyman[web|only]:` prefix; preserved structurally so the codec can round-trip per-target stores. */
  targetSelector?: TargetSelector;
  /** 1-based .kmn line, set by the parser; the position-faithful emit path uses it to interleave stores with fragments and rules in source order when `ir.raw.length > 0`. Absent on synthesized stores. */
  sourceLine?: number;
  /**
   * Further lines this store stands for after a #2633 target-selector merge dropped a twin (e.g. the
   * dropped `$keymanweb: store(x)` twin of a surviving desktop-body store, or a dropped header
   * statement whose value this store declares). The text-splice carve deletes them with the store:
   * otherwise the dropped line would survive a deletion and re-parse the twin back into existence.
   */
  consumedSourceLines?: number[];
  /** Trailing `c <comment>` of the declaration line, captured so it round-trips. Non-semantic (ignored by the semantic round-trip comparison), kept on emit. Mirrors IRRule.trailingComment. */
  trailingComment?: string;
  /**
   * Store minted by the rules survey step (spec 082 pack install), never by the parser; the VFS
   * projection splices marked stores absent from the base IR. Also set on a guard store minted by
   * the spec-104 key-identity commit composition.
   */
  rulesStepAdded?: true;
}

export interface IRGroup {
  nodeId: string;
  name: string;
  usingKeys: boolean;
  rules: IRRule[];
  /** The emitter must not modify this group (e.g. one inside a RawKmnFragment). */
  readonly: boolean;
  /** 1-based line of the `group(...)` header; the position-faithful emit path attributes a store to the group with the greatest header line <= its own. Absent on synthesized groups. */
  sourceLine?: number;
}

export interface IRRule {
  nodeId: string;
  context: ContextElement[];
  output: OutputElement[];
  trailingComment?: string;
  /** Id of the owning Pattern, set by the pattern recognizer. */
  ownedByPattern?: string;
  /**
   * Owner of a rule compiled from a behaviour (spec 082 FR-015; 076 FR-002), set by the behaviour
   * compiler (e.g. rule-pack install, `packages/engine/src/rulePacks/install.ts`), never the codec
   * parser: `"<packId>/<behaviourId>"`, e.g.
   * `"cameroon-diacritic-blocking/cameroon_diacritic_blocking"`, or "carve-suppression" for
   * behaviour-owned suppression rules. Lets a rule be recompiled, removed, and displayed by owner.
   * A plain string (not a union) so future behaviours reuse the marker without a contract change.
   * Mutually exclusive with `ownedByPattern`, see IRRuleOwnershipSchema (spec 076 FR-002).
   */
  ownedByBehaviour?: string;
  /** Leading keyword of `match > use(g)` / `nomatch > use(g)`, preserved so the codec round-trips it; without it emit writes a bare `>`, which kmcmplib rejects as KM_ERROR_KMCMP_InvalidToken. */
  matchKind?: "match" | "nomatch";
  /** Set when the source line carried a `$keyman[web|only]:` prefix; preserved structurally so the codec can round-trip per-target rules. See `TargetSelector` for the kmcmplib semantics. */
  targetSelector?: TargetSelector;
  /** 1-based .kmn line, set by the parser; used by the position-faithful emit path (see `IRStore.sourceLine`). Absent on synthesized rules. */
  sourceLine?: number;
  /**
   * As `IRStore.consumedSourceLines` (#2633), e.g. the dropped `$keymanweb: nomatch > nul` twin of
   * a surviving `nomatch > beep`. Without it the dropped line would survive a deletion and re-parse
   * as an orphan rule in the preceding group.
   */
  consumedSourceLines?: number[];
  /**
   * Rule added by the rules survey step (spec 082: pack install, guard synthesis, Narrow
   * exceptions), never by the parser. The VFS projection (`projectWorkingCopyVfs`, via
   * `deriveRuleAdditions`) splices marked rules absent from the base IR into the artifact in
   * working-IR order. Rules minted by other flows (context-tolerance replay, touch rule synthesis)
   * deliberately do NOT carry it: they reach the artifact through their own projection paths. One
   * exception: the spec-104 key-identity commit composition (`mergeSeveranceWithSynthesis`) stamps
   * the severance transplant's standing clones and the AssignPanel's synthesized rules with it.
   * That composition has no overlay replay path of its own, so this additions seam is its only
   * channel to the artifact, and the projection's rename fix-up skips any rename whose target the
   * stamped additions already bind (no double projection).
   */
  rulesStepAdded?: true;
  /** Which editor wrote the rule as a `kmn-edits` entry (spec 117): the engine's `applyLayoutOp` or `applyIRChanges`, never the codec parser. Layout attribution reads it to label the rule hand-set. The emitter ignores it: a rule carrying it emits byte-identically to one without. */
  authorEdit?: "layout-tab" | "code-tab";
}

export interface IRComment {
  nodeId: string;
  text: string;
  anchor: "leading" | "trailing" | "freestanding";
  anchorRef?: IRNodeRef;
  /** 1-based .kmn line (a trailing comment: its anchor rule's line); the text-splice carve path uses it to remove a comment that cascades out with its deleted anchor node. Absent on synthesized comments and IRs parsed before this field existed. */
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
  /** Named opaque-feature reason, e.g. "save/set/reset option-store", "call/return", "indexed context(n)", "outs()", "SMP 5-digit literal". */
  reason: string;
  /** Lenient best-effort item list of an opaque store fragment (outs() flattened, SMP literals as char items, named deadkeys as deadkey items), for analysis; emit uses `sourceText`. Absent when nothing resolves or the fragment is not a store. */
  storeSketch?: StoreItem[];
  /** 1-based .kmn line, set by the parser; used by the position-faithful emit path. Absent for fragments with no traceable source line. */
  sourceLine?: number;
  /** As `IRStore.consumedSourceLines`: currently only a dropped header statement whose value this fragment already declares; the carve deletes it with the fragment so a re-parse cannot re-synthesise the value from the surviving header. */
  consumedSourceLines?: number[];
  /** nodeId of the containing IRGroup; undefined for global fragments (e.g. pre-begin unknown constructs). Lets the position-faithful emit path place fragments inside the correct group's output block. */
  groupNodeId?: string;
  /**
   * Best-effort typed sketch of the fragment's output (RHS) side, extracted at parse time for
   * static produced-set analysis (the §8 inventory diff). Never guard/context content, so an
   * `if(opt = 'x')` guard's 'x' cannot appear here; store references stay refs, resolved against
   * `ir.stores` at analysis time. Never consulted by emit (`sourceText` stays the round-trip
   * source of truth). Absent for non-rule fragments, fragments from older parses, and rules whose
   * RHS has no statically producible content.
   */
  producedOutput?: OutputElement[];
}

/**
 * Parsed .keyman-touch-layout. The real file is a JSON object whose top-level keys are platform
 * names; each platform has its own independent layer array with different key populations and row
 * counts. A flat `layers` shape would silently collapse one platform's data on round-trip, hence
 * `platforms` (ratified at #232).
 */
export interface TouchLayoutIR {
  platforms: Array<{
    id: "phone" | "tablet" | "desktop";
    font?: string;
    /** Platform-level display font size from wire `fontsize`, dropped by the parser before; carried as the raw string (see `TouchKeyIR.fontsize`). */
    fontsize?: string;
    /** Keyman `displayUnderlying`: whether the underlying desktop layout shows through this platform's touch layers; kept for round-trip (#2083). */
    displayUnderlying?: boolean;
    /** Wire `defaultHint` (e.g. "dot"), kept verbatim only when the source states it; the emitter no longer materializes "dot" onto platforms that omit it (#2083). */
    defaultHint?: string;
    layers: Array<{
      id: string;
      rows: Array<{
        /** Source `row.id` (1-based in Keyman-authored files), written back as is instead of regenerating `rowIdx + 1` (#2083); absent on synthesized rows, which emit 1-based ids. */
        id?: number;
        keys: TouchKeyIR[];
      }>;
    }>;
  }>;
  /** platform-id+layer-id+key-id to node reference, as an entry array for JSON round-trip (spec §11). */
  nodeIds: Array<[string, IRNodeRef]>;
}

/** File-level .kvks formatting, recorded so the file is written back byte for byte. */
export interface KvksTrivia {
  bom?: true;
  /** Line terminator of the source file. Absent means LF (the emitter's default for a KvksIR built from scratch); the parser records "crlf" for the CRLF files Developer writes. */
  lineEnding?: "crlf" | "lf";
  noFinalNewline?: true;
  /** `<encoding>` attributes other than name / fontname / fontsize, in source order. */
  encodingExtraAttrs?: Array<[string, string]>;
  /** The source had no `<encoding>` element at all (a keyboard with no keys drawn). */
  noEncoding?: true;
  /** The source header had no `<flags>` element (Developer writes `<flags/>` when empty). */
  noFlagsElement?: true;
  /** Whitespace before `</header>` when non-canonical. */
  headerCloseWs?: string;
}

export interface KvksLayerTrivia {
  /** Whitespace before `<layer>` when non-canonical. */
  leadingWs?: string;
  /** Attributes other than `shift`, in source order. */
  extraAttrs?: Array<[string, string]>;
}

export interface KvksKeyTrivia {
  labelPrefix?: string;
  labelSuffix?: string;
  /** Written as `<key .../>`. */
  selfClosing?: true;
  /** Whitespace before `<key>`; also the indent for a key added to the layer. */
  leadingWs?: string;
  /** Attributes other than `vkey` / `chars`, in source order. */
  extraAttrs?: Array<[string, string]>;
}

/**
 * Parsed .kvks. `label` is what the on-screen keyboard shows, `chars` what the key emits; they
 * commonly differ (e.g. label="ZWNJ" with no emitted chars: the rule fires the codepoint).
 * Ratified shape at #232.
 */
export interface KvksIR {
  kvksVersion?: string;
  kbdname?: string;
  /** `<encoding fontname>`. */
  fontFamily?: string;
  layers: Array<{
    shift: string;
    trivia?: KvksLayerTrivia;
    keys: Array<{
      vkey: string;
      label: string;
      /** Absent on label-only keys; `chars=""` stays the empty string. */
      chars?: string;
      /** Base64 payload of a `<bitmap>` child, verbatim; such keys have an empty `label`. */
      bitmap?: string;
      trivia?: KvksKeyTrivia;
    }>;
  }>;
  /** Second and later `<encoding>` elements (a few Developer files carry an `ansi` block after the `unicode` one); the fields above describe the first only. */
  extraEncodings?: Array<{
    name: string;
    fontFamily?: string;
    fontSize?: string;
    extraAttrs?: Array<[string, string]>;
    layers: KvksIR["layers"];
  }>;
  /** Absent means `unicode`. */
  encodingName?: string;
  /** `<encoding fontsize>`, verbatim (e.g. "-12"). */
  fontSize?: string;
  trivia?: KvksTrivia;
  usealtgr: boolean;
  /** Include the 102nd (ISO extra) key. Maps to `<key102/>` in the .kvks flags. */
  key102?: boolean;
  /** Show the underlying physical layout's key labels. Maps to `<displayunderlying/>`. */
  displayUnderlying?: boolean;
  /** Use the underlying physical layout. Maps to `<useunderlying/>` (DTD order: after displayunderlying, before usealtgr). */
  useUnderlying?: boolean;
  /** shift-state+vkey to node reference, as an entry array for JSON round-trip (spec §11). */
  nodeIds: Array<[string, IRNodeRef]>;
}

// Facets (spec 048): machine-derived base-keyboard classification, baked into the working-copy IR
// at instantiation and overridable thereafter.

export type FacetProvenance = "derived" | "overridden" | "undetermined";

/**
 * A facet as read through `getEffectiveFacet` (spec 048 FR-005). `value` is absent exactly when
 * `provenance` is "undetermined": the derivation found no evidence (spec 048 Edge Case), never a
 * silently-missing entry.
 */
export interface FacetValue {
  value?: string;
  provenance: FacetProvenance;
}

/**
 * Once a session exists in the studio the IR is the source of truth (decision D9, spec §14):
 * survey, carve gallery, validator and scaffolder read and mutate it, and the emitter renders the .kmn.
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
   * Facets derived at working-copy instantiation (spec 048 FR-001/FR-003), by facet id (e.g.
   * "casing"). Additive/optional: an IR with no facets baked in is unaffected (FR-009). Read the
   * EFFECTIVE (override-aware) value through `getEffectiveFacet`, not this field directly.
   */
  facets?: Record<string, FacetValue>;
  /** Overrides by facet id (spec 048 FR-004), kept apart from `facets` (not overwriting the derived entry) so clearing one restores the derived value without re-deriving it (FR-006); see `setFacetOverride`/`clearFacetOverride`. */
  facetOverrides?: Record<string, string>;
}

export enum ImportStatus {
  /** Every token parsed, I2 round-trip passes, no opaque fragments. */
  Clean = "clean",
  /** As Clean, with some RawKmnFragment nodes. */
  CleanWithOpaque = "clean-with-opaque",
  ParseFailure = "parse-failure",
  /** I2: the WASM oracle's output differs between the original and the re-emitted keyboard. */
  RoundTripDivergence = "round-trip-divergence",
}

/**
 * A Keyman 19-deprecated .kmn form the codec rewrote while parsing (#2633; upstream keymanapp/keyman
 * commit 45755d3894, shipped in 19.0.320-beta). Keyman 20 removes these forms, so the working copy
 * carries the modern equivalent. The parser still ACCEPTS every form (a corpus keyboard using one
 * must remain a valid starting point); the rewrite is what the emitted .kmn carries. Each entry is
 * one visible rewrite, rendered by the decision record / as-built notes surface.
 */
export type DeprecatedRewriteKind =
  | "header-statement"
  | "legacy-value-format"
  | "target-selector"
  | "version-raise";
export interface DeprecatedRewrite {
  kind: DeprecatedRewriteKind;
  /** 1-based line of the original (deprecated) form. */
  sourceLine: number;
  /** Original source text of the deprecated form (trimmed). */
  sourceText: string;
  /** What it became in the modern IR / emitted .kmn. */
  rewrittenText: string;
}

/** Report of the codec + Layer A' checks (I1-I5) on a source keyboard. */
export interface ImportReport {
  keyboardId: string;
  status: ImportStatus;
  parseErrors: string[];
  /** Opaque fragment count per feature (check I4). */
  opaqueFeatureInventory: Array<{ feature: string; count: number }>;
  /** Fraction (0–1) of IR rules owned by a recognized Pattern. */
  recognizedRatio: number;
  /** Set when status is RoundTripDivergence. */
  roundTripDiff?: RoundTripDiff;
  /** In source order (#2633); absent when nothing was rewritten (or the report predates #2633). */
  deprecatedRewrites?: DeprecatedRewrite[];
  /**
   * From `classifyRemovalCapabilities` at import, as an entry array for JSON round-trip. Keys are
   * rule/fragment nodeIds plus output-store nodeId aliases for S-02 slot tiles.
   */
  removalCapabilities?: Array<[string, RemovalCapability]>;
}
