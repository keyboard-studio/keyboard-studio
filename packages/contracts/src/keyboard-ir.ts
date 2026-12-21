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
   * deadkey's identity, stored as spelled; comparisons fold ASCII case only (`deadkeyNameKey`).
   * All-hex tokens (`dk(dead)`) stay on the numeric `deadkey` variant.
   */
  | { kind: "namedDeadkey"; name: string }
  | { kind: "any" }
  /**
   * `outs(store)` in a store body: a reference, never the expansion; resolve it with
   * `resolveStoreItems(ir, storeName)`. Additive member (spec 116): persisted drafts still hold
   * the older opaque `outs-expansion` fragment.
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
   * of a system store; `value` is unquoted. It produces no character but occupies an element
   * position that `index()` offsets count. Equality only: a `<>` guard stays an opaque fragment.
   */
  | { kind: "if"; store: string; value: string }
  /**
   * `platform('touch')` in head position (spec 116), unquoted. Occupies an element position like
   * `if`. Outside the head cluster, or with a non-literal argument, it stays a `raw` element.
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
   * keyword is `offset: 0`, which `context(0)` never yields because the codec rejects it.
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
   * The author typed this keycap themselves (spec 065 FR-035). Set only by the property panel's
   * keycap field; its one job is to suppress `TOUCH_KEY_KEYCAP_MISMATCH`. `emitKey` does not write
   * it, so a reimported key is proposal-managed again.
   */
  keycapAuthored?: boolean;
  /** Corner label signalling a longpress menu. */
  hint?: string;
  output?: string;
  nextlayer?: string;
  /**
   * Per-key modifier override from the wire `layer` (spec 063 FR-030): the modifier state this
   * one key emits under, superseding the containing layer's id. It also disambiguates a key id
   * repeated within one layer. This is the view the spec-063 key editor reads and writes; the
   * emitter writes it when present and falls back to `layerAnnotation`.
   */
  layer?: string;
  /** Wire `default` (spec 063 FR-030): on a sub-key, the preselected entry of the parent's longpress menu. */
  default?: boolean;
  /**
   * The same wire `layer` value as a read-only, best-effort hint for the engine's `layerClass` and
   * mining consumers: corpus keyboards sometimes name a layer that does not exist, so it is not
   * authoritative routing data.
   */
  layerAnnotation?: string;
  /** Longpress menu. */
  sk?: TouchKeyIR[];
  flick?: Partial<Record<"n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw", TouchKeyIR>>;
  multitap?: TouchKeyIR[];
  /**
   * Key class (0 letter, 1 special, 2 active-special, 8 deadkey, 9 blank, 10 spacer), the upstream
   * `TouchLayoutKeySp` enum; the spacer-class set is `{9,10}`. A JSON string on the wire, a number here.
   */
  sp?: number;
  /** Relative width in percent; a JSON string on the wire. */
  width?: number;
  /** Left padding in Keyman layout units; a JSON string on the wire. Absent: the KMW polyfill applies DEFAULT_PAD (15). */
  pad?: number;
  /** Wire `font`, a per-key override the parser used to drop (spec 035 R9). */
  font?: string;
  fontsize?: string;
  dk?: string;
  /**
   * Source encoding (string or number) of `sp`, so an unedited key round-trips byte-faithfully
   * (#2083). A fidelity record only: consumers read the numeric value (#2215). Self-validating
   * (#2216): honoured only while it still denotes the current numeric value (`resolveWireEncoding`).
   * Absent on synthesized keys, which emit the canonical string form.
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
  /** From `begin Unicode` / `begin ANSI`; absent on synthesized keyboards. */
  encoding?: "Unicode" | "ANSI";
  /**
   * The `begin` entry points, modelled for fidelity (spec 076 FR-004). `main` is the group of
   * `begin <encoding> > use(<group>)` (first directive wins). `NewContext` and `PostKeystroke`
   * groups are `readonly` and must not be used as reorder hooks. Absent on synthesized keyboards.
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
  targetSelector?: TargetSelector;
  /** 1-based .kmn line, set by the parser; orders position-faithful emit. Absent on synthesized stores. */
  sourceLine?: number;
  /** Further lines this store stands for after a #2633 target-selector merge dropped a twin; the text-splice carve deletes them with it. */
  consumedSourceLines?: number[];
  /** Trailing `c <comment>` of the declaration line; non-semantic, kept on emit. */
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
  /** The emitter must not modify this group. */
  readonly: boolean;
  /** 1-based line of the `group(...)` header; a store belongs to the group with the greatest header line <= its own. */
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
   * compiler: `"<packId>/<behaviourId>"`, or "carve-suppression". Mutually exclusive with
   * `ownedByPattern`, see IRRuleOwnershipSchema (spec 076 FR-002).
   */
  ownedByBehaviour?: string;
  /** Leading keyword of `match > use(g)` / `nomatch > use(g)`; without it emit writes a bare `>`, which kmcmplib rejects. */
  matchKind?: "match" | "nomatch";
  targetSelector?: TargetSelector;
  /** 1-based .kmn line, set by the parser. Absent on synthesized rules. */
  sourceLine?: number;
  /** As `IRStore.consumedSourceLines` (#2633). */
  consumedSourceLines?: number[];
  /**
   * Rule added by the rules survey step (spec 082: pack install, guard synthesis, Narrow
   * exceptions), never by the parser. The VFS projection splices marked rules absent from the base
   * IR into the artifact. Other flows do not set it, except the spec-104 key-identity commit
   * composition (`mergeSeveranceWithSynthesis`), whose only channel to the artifact this is.
   */
  rulesStepAdded?: true;
  /** Which editor wrote the rule as a `kmn-edits` entry (spec 117): `applyLayoutOp` or `applyIRChanges`. The emitter ignores it. */
  authorEdit?: "layout-tab" | "code-tab";
}

export interface IRComment {
  nodeId: string;
  text: string;
  anchor: "leading" | "trailing" | "freestanding";
  anchorRef?: IRNodeRef;
  /** 1-based .kmn line (a trailing comment: its anchor rule's line). */
  sourceLine?: number;
}

/**
 * A KMN fragment the codec could not map to a typed IR node.
 * Preserved verbatim at round-trip (decision D8, spec §14).
 */
export interface RawKmnFragment {
  nodeId: string;
  origin: "imported";
  sourceText: string;
  /** Named opaque-feature reason, e.g. "call/return", "indexed context(n)", "outs()". */
  reason: string;
  /** Best-effort item list of an opaque store fragment, for analysis; emit uses `sourceText`. */
  storeSketch?: StoreItem[];
  sourceLine?: number;
  /** As `IRStore.consumedSourceLines`: a dropped header statement whose value this fragment declares. */
  consumedSourceLines?: number[];
  /** Containing IRGroup; undefined for global fragments. */
  groupNodeId?: string;
  /**
   * Best-effort typed sketch of the fragment's output (RHS) side for produced-set analysis (the §8
   * inventory diff). Never guard/context content; store references stay refs. Emit ignores it.
   */
  producedOutput?: OutputElement[];
}

/**
 * Parsed .keyman-touch-layout. Each platform has its own layer array; a flat `layers` shape would
 * collapse one platform's data on round-trip, hence `platforms` (ratified at #232).
 */
export interface TouchLayoutIR {
  platforms: Array<{
    id: "phone" | "tablet" | "desktop";
    font?: string;
    fontsize?: string;
    /** Keyman `displayUnderlying`, kept for round-trip (#2083). */
    displayUnderlying?: boolean;
    /** Wire `defaultHint` (e.g. "dot"), kept only when the source states it (#2083). */
    defaultHint?: string;
    layers: Array<{
      id: string;
      rows: Array<{
        /** Source `row.id`, written back as is (#2083); absent on synthesized rows, which emit 1-based ids. */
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
  /** Absent means LF. */
  lineEnding?: "crlf" | "lf";
  noFinalNewline?: true;
  /** `<encoding>` attributes other than name / fontname / fontsize, in source order. */
  encodingExtraAttrs?: Array<[string, string]>;
  noEncoding?: true;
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
 * commonly differ. Ratified shape at #232.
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
  /** Second and later `<encoding>` elements; the fields above describe the first only. */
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
  key102?: boolean;
  displayUnderlying?: boolean;
  useUnderlying?: boolean;
  /** shift-state+vkey to node reference, as an entry array for JSON round-trip (spec §11). */
  nodeIds: Array<[string, IRNodeRef]>;
}

// Facets (spec 048): machine-derived base-keyboard classification, baked into the working-copy IR
// at instantiation and overridable thereafter.

export type FacetProvenance = "derived" | "overridden" | "undetermined";

/**
 * A facet as read through `getEffectiveFacet` (spec 048 FR-005). `value` is absent exactly when
 * `provenance` is "undetermined": the derivation found no evidence (spec 048 Edge Case).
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
   * "casing"). Additive/optional (FR-009). Read the effective value through `getEffectiveFacet`.
   */
  facets?: Record<string, FacetValue>;
  /** Overrides by facet id (spec 048 FR-004), kept apart from `facets` so clearing one restores the derived value (FR-006). */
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
 * A Keyman 19-deprecated .kmn form the codec rewrote while parsing (#2633). Keyman 20 removes these
 * forms, so the working copy carries the modern equivalent; the parser still accepts them.
 */
export type DeprecatedRewriteKind =
  | "header-statement"
  | "legacy-value-format"
  | "target-selector"
  | "version-raise";
export interface DeprecatedRewrite {
  kind: DeprecatedRewriteKind;
  /** 1-based line of the deprecated form. */
  sourceLine: number;
  /** Trimmed. */
  sourceText: string;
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
  /** In source order (#2633); absent when nothing was rewritten. */
  deprecatedRewrites?: DeprecatedRewrite[];
  /**
   * From `classifyRemovalCapabilities` at import, as an entry array for JSON round-trip. Keys are
   * rule/fragment nodeIds plus output-store nodeId aliases for S-02 slot tiles.
   */
  removalCapabilities?: Array<[string, RemovalCapability]>;
}
