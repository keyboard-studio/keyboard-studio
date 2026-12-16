// Per-keyboard decision record — the append-only audit of what the author
// decided and what each decision did to the source (specs/053-decision-audit).
//
// Contract: specs/053-decision-audit/contracts/decision-record.contract.md §1.
// Field semantics + validation: specs/053-decision-audit/data-model.md.
//
// Three shape rules are load-bearing and must not be "tidied":
//
//   1. `AnswerType` is IMPORTED from ./pattern, never redeclared. A survey
//      decision's answer type is the same closed set the survey uses; a second
//      copy here would be a fork of a locked contract type (research D-01).
//
//   2. `kind` lives on `payload` as the discriminant, not duplicated onto
//      `DecisionEntry`. An entry cannot then disagree with its own payload.
//
//   3. `SurveyAnswer` in ./surveyPhaseResult is NOT extended. The recorded
//      value keeps that type's per-`answerType` value discipline by DERIVING
//      from it (see `DecisionPayload` below), so the two can never drift, but
//      the locked survey type gains no audit field (research D-03).
//
// Provenance is two independent axes, not one flattened enum: `agency` says
// WHOSE value this is, `source` says where a proposal came from. That split is
// what lets a headline distinguish "Accepted suggested X from langtags" from
// "Chose X" without a substring test (research D-03).
//
// @see specs/053-decision-audit/spec.md — FR-001, FR-003, FR-007, FR-021
// @see specs/032-journey-corpus/spec.md — the event vocabulary this implements

import type { AnswerType } from "./pattern";
import type { SurveyAnswer } from "./surveyPhaseResult";

/**
 * The two kinds of thing that get recorded.
 *
 * Taken unchanged from the specs/032-journey-corpus vocabulary (FR-007): a
 * survey answer is one question resolved; an editor action is a step's worth of
 * direct editing, summarised at the step boundary rather than keystroke by
 * keystroke.
 */
export type DecisionEventKind = "survey-answer" | "editor-action";

/**
 * WHOSE value the recorded value is.
 *
 * `"base-derived"` and `"hand-set"` are reused verbatim from
 * {@link TouchKeyProvenance} in ./keyboard-ir. `"tool-proposed"` replaces that
 * union's `"physical-suggested"` because the latter is specific to physical→
 * touch propagation and would be wrong on a survey answer.
 *
 * `"tool-proposed"` means the stored value IS the tool's proposal, unmodified.
 * An author who overrode a proposal records `"hand-set"` — the proposal is not
 * what shipped, so it is not what the audit claims.
 */
export type DecisionAgency = "base-derived" | "tool-proposed" | "hand-set";

/**
 * WHERE a proposal came from. Independent of {@link DecisionAgency}: a
 * `"hand-set"` value has no source, and two `"tool-proposed"` values can come
 * from different places.
 *
 * The labels are lifted from the specs/002-defaults-engine "Provenance label"
 * entity, so this adds no new naming for the source dimension.
 */
export type DecisionProposalSource =
  | "langtags"
  | "cldr"
  | "corpus"
  | "axis-fill"
  | "base"
  | "identity"
  | "region"
  | "derived-from-axis"
  /**
   * A tool-computed finding the author acted on (spec 078) — e.g. the
   * context-tolerance report. Also reused by spec 077 (see plan.md §Coordination
   * with spec-077).
   */
  | "analysis";

/** Agency plus, for a proposal, where the proposal came from. */
export interface DecisionProvenance {
  agency: DecisionAgency;
  /**
   * Omitted when `agency` is `"hand-set"` — an author's own value has no
   * proposal source — and for `"tool-proposed"` values whose proposal names
   * no data behind it: a plain default is still the tool's suggestion, just
   * a sourceless one (see `AnswerProposal.source`).
   */
  source?: DecisionProposalSource;
  /**
   * The tool's offer, kept when the author overrides it (spec 078) — e.g. a
   * `"partial"` or `"decline"` context-tolerance decision records the
   * originally-proposed `"accept"` value and site ids here even though
   * `agency` is `"hand-set"`. Omitted when there was no proposal to override.
   */
  proposed?: { value: string; siteIds?: string[] };
}

/**
 * Which editor produced a step's activity.
 *
 * The three literals are the specs/032-journey-corpus FR-002 vocabulary
 * unchanged — `"gallery_edit"` covers the character/carve galleries,
 * `"mechanism_edit"` the physical mechanism assignment, `"touch_edit"` the
 * touch layout.
 */
export type EditorActionType = "gallery_edit" | "mechanism_edit" | "touch_edit";

/**
 * One editor step's activity, aggregated.
 *
 * Counts, not a transcript: a carve that removes three hundred keys is three
 * hundred in `keysRemoved` and at most {@link EDITOR_ACTION_SAMPLE_LIMIT}
 * identifiers in `sample`. `sampleTruncated` says so when it bites, so the
 * bound is never silent (spec Edge Cases).
 *
 * Every count is optional, and absence means "not measured" — never coerce a
 * missing producer to `0` (specs/055-legible-decision-trail FR-005/FR-005a,
 * research D-06). A present `0` means "measured, and unchanged". A consumer
 * must handle the absent case explicitly; that is the point of the type
 * being optional rather than defaulted.
 */
export interface EditorActionSummary {
  keysRemoved?: number;
  keysAdded?: number;
  mechanismsAssigned?: number;
  touchKeysAffected?: number;
  /** Bounded sample of affected identifiers — never the full list. */
  sample: readonly string[];
  /** True when `sample` is shorter than the real affected set. */
  sampleTruncated: boolean;
}

/**
 * One unified-diff hunk over the emitted `.kmn` text.
 *
 * Line numbers are 1-based, as in unified diff. A hunk with `oldLines === 0`
 * (pure insertion) carries `oldStart` as the line number it follows, which is
 * the same convention `diff -u` uses.
 */
export interface DiffHunk {
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  /** Unified-diff lines, each prefixed `" "`, `"+"`, or `"-"`. */
  lines: readonly string[];
}

/**
 * Why an isolated change could not be attributed to a decision.
 *
 * A structured code, not a sentence: the studio renders it as localized prose,
 * so FR-016 holds even though the engine writes the record (research D-11).
 *
 * - `"lock-gate-dependency"` — the decision sits behind a lock gate that has
 *   already passed, so its effect cannot be isolated by re-deriving it.
 * - `"no-rederivable-write-path"` — there is no pure `mutate()` to re-run for
 *   this question, or the mutate seam is disabled in this build (research D-05).
 * - `"no-working-copy-yet"` — the decision DOES have a write path, but it was
 *   made before a keyboard existed to change, so there is nothing to project and
 *   diff against yet (spec 059 FR-012). Distinct from `"none"` ("changed
 *   nothing") and from both reasons above: the effect is not unavailable in
 *   principle, only *not yet* resolvable, and choosing a base makes it appear.
 *   Reusing `"no-rederivable-write-path"` here would state something false — the
 *   write path exists, and after spec 059 it reaches the package descriptor.
 */
export type ImpactUnavailableReason =
  | "lock-gate-dependency"
  | "no-rederivable-write-path"
  | "no-working-copy-yet";

/**
 * One changed file within a captured {@link DecisionImpact}.
 *
 * `path` is a VFS path from the same projection that produces the shipped
 * keyboard, e.g. `source/foo.kmn` (specs/055-legible-decision-trail FR-018).
 */
export interface DecisionFileChange {
  path: string;
  hunks: readonly DiffHunk[];
  magnitude: { added: number; removed: number };
}

/**
 * What a decision did to the source.
 *
 * Three states, all of them positive statements. `"none"` means the decision
 * genuinely changed no source — it is NOT an empty `"captured"`, precisely so
 * the trail can say "changed nothing" instead of rendering a blank diff as if
 * something had failed (spec Edge Cases, FR-011).
 *
 * `"captured"` widened from a single file to a set (specs/055-legible-decision-trail
 * FR-016/FR-018): `files` is never empty — a capture with no changed file is
 * `{ state: "none" }`, not an empty array. `magnitude` is the aggregate over
 * `files`, so a consumer that only reads `magnitude` keeps working unchanged.
 * `sharedWith` names co-decision `entryId`s attributed to the same boundary
 * capture; absent means this entry is solely responsible, and an entry never
 * names itself (research D-10).
 */
export type DecisionImpact =
  | {
      state: "captured";
      /** Non-empty: one entry per changed text file. */
      files: readonly DecisionFileChange[];
      /** Aggregate over `files`. */
      magnitude: { added: number; removed: number };
      /** Other entries' `entryId`s attributed to the same boundary capture. */
      sharedWith?: readonly string[];
    }
  | { state: "none" }
  | { state: "unavailable"; reason: ImpactUnavailableReason };

/**
 * The recorded value of a survey answer, carrying the same per-`answerType`
 * value discipline as {@link SurveyAnswer}.
 *
 * DERIVED from `SurveyAnswer` rather than restated: the value shape for each
 * `answerType` is looked up out of that union, so adding a member to
 * `AnswerType` (and to the survey's own value map) propagates here with no
 * edit — and a mismatch is impossible by construction rather than by review.
 */
export type SurveyAnswerValueFor<K extends AnswerType> = Extract<
  SurveyAnswer,
  { answerType: K }
>["value"];

/** Every value shape a recorded survey answer can hold, without the correlation. */
export type SurveyAnswerValue = SurveyAnswer["value"];

/**
 * What the working copy inherited when it was instantiated, recorded once at
 * `choose_base` as the baseline every later count is read against
 * (specs/055-legible-decision-trail FR-030/FR-031/FR-034/FR-035, research D-11).
 *
 * `startingKeyCount` follows the same absence convention as the
 * {@link EditorActionSummary} counts: absent means the inventory could not be
 * measured, never `0` — `0` is reserved for a genuinely empty starting layout.
 * `derivedAxes` and `inheritedMetadata[].field` carry codes, not prose; the
 * trail renders them through the catalog (FR-008).
 */
export interface StartContribution {
  kind: "base-contribution";
  startId: string;
  baseDisplayName: string;
  startingKeyCount?: number;
  derivedAxes: readonly string[];
  inheritedMetadata: readonly { field: string; value: string }[];
  /**
   * The two literals are taken verbatim from `workingCopyStore`'s
   * `InstantiationMode` (excluding its `null` pre-instantiation state, since
   * this entry is only ever written once instantiation has happened).
   */
  instantiationMode: "new-from-base" | "adapt-existing";
}

/**
 * Any JSON value — the shape of a `decision` payload's recorded `value`.
 *
 * Deliberately NOT a per-module schema: a gallery decision's value is the
 * providing module's own type (spec 090), and the record's contract is only
 * that it is JSON — the same discipline the value already lives under in the
 * decision store's draft snapshot. Validating module shapes here would couple
 * the record format to every module's value type and fork the one place that
 * owns them (the modules themselves).
 */
export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

/**
 * What a decision entry is about. `kind` is the discriminant (see the module
 * header, rule 2).
 */
export type DecisionPayload =
  | {
      [K in AnswerType]: {
        kind: "survey-answer";
        questionId: string;
        answerType: K;
        value: SurveyAnswerValueFor<K>;
      };
    }[AnswerType]
  | { kind: "editor-action"; actionType: EditorActionType; summary: EditorActionSummary }
  | StartContribution
  | {
      kind: "decision";
      /** The decision id (spec 088's id space) this entry records. */
      decisionId: string;
      /** The module's decision value, as JSON (see {@link JsonValue}). */
      value: JsonValue;
      /**
       * A bounded human-readable account of the decision, produced by the
       * recording host at record time (spec 090 US5, D-090-48). The trail
       * renders it verbatim, so no rendering surface needs per-module
       * knowledge of what the value means. Bounded by
       * {@link DECISION_SUMMARY_LIMIT} at the schema boundary.
       */
      summary: string;
      /**
       * A visible disposition recorded WITH the decision when settling it
       * could not do everything the choice normally implies — today only
       * `seed-derivation-failed`: the touch-seed-source choice was kept, but
       * deriving its seed layout threw, so the shipped layout is carried
       * unadapted. Absent = settled normally. Additive optional field: older
       * readers drop it, the value/provenance facts stand without it.
       */
      disposition?: "seed-derivation-failed";
      /** The derivation failure's error class (e.g. "TypeError"), when known.
       *  Diagnostic metadata for the record; never rendered raw (FR-008). */
      dispositionErrorClass?: string;
    };

/**
 * One decision, as recorded.
 *
 * Append-only (FR-003): an entry is never edited once written. Revisiting a
 * decision appends a NEW entry whose `supersedes` names the one it replaces,
 * and the replaced entry stays in the record as history (FR-015).
 *
 * `impact` is the one field written after the fact, and only ever from absent
 * to a value, or to `null` when detail is shed to fit a save budget (research
 * D-09). The decision facts — `payload`, `provenance`, `supersedes` — are
 * immutable from the moment the entry exists.
 */
export interface DecisionEntry {
  /** Stable, unique within a record. Superseding entries reference it. */
  entryId: string;
  /** Manifest step this decision belongs to, or {@link PRE_IDENTITY_STEP_ID}. */
  stepId: string;
  payload: DecisionPayload;
  provenance: DecisionProvenance;
  /** Epoch ms. Ordering is by position in `entries`, not by this field. */
  recordedAt: number;
  /** `entryId` of the entry this one replaces, or `null` for a first decision. */
  supersedes: string | null;
  /**
   * The attributed source change. Absent means "not captured yet"; `null` means
   * "captured once and then shed to fit the save budget" — the trail renders
   * those two differently, so they must stay distinguishable.
   */
  impact?: DecisionImpact | null;
}

/** The whole per-keyboard record. */
export interface DecisionRecord {
  format: typeof DECISION_RECORD_FORMAT;
  version: number;
  /**
   * The keyboard this record belongs to, or `null` while the session has not
   * assigned an identity yet. Pre-identity entries are recorded under `null`
   * and carried forward verbatim when the identity arrives (FR-004).
   */
  keyboardId: string | null;
  /** Append order. Index order IS decision order (FR-012). */
  entries: readonly DecisionEntry[];
  /** Non-null when detail was dropped to fit a save budget; states itself in the trail. */
  truncated: { shedCount: number } | null;
}

/** Format discriminator written into the packaged record. */
export const DECISION_RECORD_FORMAT = "keyboard-studio.decision-record" as const;

/**
 * Schema version of the record.
 *
 * A reader that does not recognise this reads what it can and reports the rest
 * as dropped — it never rejects the whole record (contract §5, SC-009).
 *
 * Bumped 1 -> 2 for specs/055-legible-decision-trail (research D-01/D-07): a
 * record whose `version < 2` has every {@link EditorActionSummary} count
 * normalized to absent on read, and a captured {@link DecisionImpact}'s old
 * single `path`/`hunks`/`magnitude` lifted into a one-element `files` array.
 * That normalization is a reader concern (specs/055.../contracts/record-shape.contract.md
 * §5) — this module only states the version, it does not perform the read.
 *
 * Bumped 2 -> 3 for spec 090 US5 (D-090-48): the payload union gains the
 * `decision` kind. The delta is purely additive — a v2 record's entries are
 * already valid v3 entries (they simply contain no `decision` entries), so
 * the v2 -> v3 read-time normalization advances only the version tag and
 * transforms nothing. The v1 transforms above stay gated on `version < 2`:
 * running them over a v2 record would strip editor-action counts that v2
 * genuinely measured (the FR-005a failure).
 */
export const DECISION_RECORD_VERSION = 3 as const;

/** Placeholder `stepId` for a decision recorded before any step is known (FR-004). */
export const PRE_IDENTITY_STEP_ID = "__pre_identity__" as const;

/**
 * Ceiling on {@link EditorActionSummary.sample} (contract §6).
 *
 * Exported so the recorder and its tests share one literal instead of two that
 * can disagree.
 */
export const EDITOR_ACTION_SAMPLE_LIMIT = 12 as const;

/**
 * Ceiling on a `decision` payload's `summary` (spec 090 US5).
 * The summary is one human-readable clause, not a rendering
 * of the value — the value itself rides in the payload — so the bound is
 * generous for a clause and useless for a dump, which is the point.
 *
 * Exported so the recording host truncates to the same literal the schema
 * enforces instead of two that can disagree.
 */
export const DECISION_SUMMARY_LIMIT = 200 as const;

/** Unified-diff context lines per hunk (contract §6). */
export const DECISION_DIFF_CONTEXT_LINES = 3 as const;

/** An empty record, for a fresh session or an unreadable read. */
export function makeEmptyDecisionRecord(keyboardId: string | null = null): DecisionRecord {
  return {
    format: DECISION_RECORD_FORMAT,
    version: DECISION_RECORD_VERSION,
    keyboardId,
    entries: [],
    truncated: null,
  };
}

/**
 * The `entryId`s that a LATER entry replaces.
 *
 * "Superseded" is a property of the record as a whole, never of an entry read on
 * its own: an entry carries the id of what IT replaces
 * ({@link DecisionEntry.supersedes}), so the only way to know an entry has been
 * replaced is to look at every other entry's link. Hence one pass over the
 * record rather than a predicate per entry.
 */
export function supersededEntryIds(
  entries: readonly DecisionEntry[],
): ReadonlySet<string> {
  const superseded = new Set<string>();
  for (const entry of entries) {
    if (entry.supersedes !== null) superseded.add(entry.supersedes);
  }
  return superseded;
}

/**
 * The entries that still stand — those nothing later replaced.
 *
 * The record is append-only, so a revisited decision leaves BOTH its entries in
 * `entries` (FR-015); every surface that reports what the keyboard actually is —
 * the PR summary's rows, a stage's roll-up counts, the live entry for a slot —
 * has to read this filtered view, or a decision revised once counts twice.
 * Order is preserved, so "the latest effective entry" is just the last element.
 *
 * Lives here, in contracts, because the callers span the package boundary: the
 * engine's prSummary and the studio's trail both need it and the engine cannot
 * import from the studio (`engine-not-to-studio`, .dependency-cruiser.cjs). It
 * was independently reimplemented three times before being hoisted.
 */
export function effectiveEntries(
  entries: readonly DecisionEntry[],
): readonly DecisionEntry[] {
  const superseded = supersededEntryIds(entries);
  return entries.filter((entry) => !superseded.has(entry.entryId));
}

// ---------------------------------------------------------------------------
// Touch key identity records (spec 104)
//
// The decision spine's records for touch key IDENTITY — what form a key's
// id takes (K_/U_/T_) and why. Field semantics: specs/104-touch-key-id-criteria/
// data-model.md §2–§5; the criteria themselves live in
// specs/104-touch-key-id-criteria/contracts/key-id-criteria.md.
//
// These are standalone records in this file's conventions — stable `recordId`,
// `recordedAt` epoch ms, `supersedes` naming the record replaced (a decision
// is superseded, never edited in place) — rather than DecisionEntry payloads:
// the payload union is the survey/editor vocabulary (spec 053), and identity
// state rides the same spine without forking it. Persistence wiring is the
// studio crews' work; these types are the shape they persist.
// ---------------------------------------------------------------------------

/** What happened to a key's identity. The vocabulary is data-model.md §2's. */
export type KeyIdentityAction =
  | "minted"
  | "kept"
  | "severed"
  | "repaired"
  | "converted"
  | "relinked"
  | "kept-by-choice"
  | "flagged-manual";

/** The authoring track the decision was taken on (spec 104's track split). */
export type KeyIdentityTrack = "creation" | "copy" | "adapt";

/**
 * A recorded decision that a key's id form was set, severed, repaired, kept
 * by choice, or re-linked (data-model.md §2).
 *
 * `criterion` names what fired: a contracts §2 arm (`"0"`, `"a"`, `"b"`,
 * `"c"`, `"c′"`, `"d"`, `"d′"`, `"d″"`, `"e"`) or the governing FR
 * (`"FR-009"`, `"FR-029"`, …). `authorAnswer` is present iff a choice was
 * presented (Track 2 choices, repairs) and includes `"declined"`.
 */
export interface KeyIdentityDecision {
  /** Stable, unique within the keyboard's record set. */
  recordId: string;
  /**
   * The key occurrence this decision is about — a touch key address in the
   * `touch-key-address.ts` format (`"<platform>:<layerId>:<keyId>"`, with
   * sub-key/occurrence suffixes where applicable). The FR-001 unit: one key,
   * on one platform, on one layer.
   */
  keyRef: string;
  action: KeyIdentityAction;
  criterion: string;
  track: KeyIdentityTrack;
  /** Who proposed the outcome: the criteria, or the author unprompted. */
  proposer: "criteria" | "author";
  authorAnswer?: string;
  /** The FR-002 target host set in force when equality was judged (host layout ids). */
  hostSet: readonly string[];
  /** Epoch ms. */
  recordedAt: number;
  /** `recordId` of the decision this one replaces, or `null` for a first decision. */
  supersedes: string | null;
}

/**
 * The per-keyboard combining-mark guard specification (data-model.md §3,
 * FR-013). One per keyboard. Asked once at the marks step in author
 * language; on Track 2 it is seeded from the imported keyboard's guarded
 * marks and is provisional (`confirmed: false`) until the author confirms
 * it at the marks station.
 */
export interface GuardSpecification {
  recordId: string;
  /**
   * `"swallow"` — a mark tapped with no letter to sit on types nothing;
   * `"emit"` — the mark appears anyway.
   */
  behaviour: "swallow" | "emit";
  origin: "asked" | "seeded-from-import";
  confirmed: boolean;
  /** Epoch ms. */
  recordedAt: number;
  /** `recordId` of the specification this one replaces, or `null`. */
  supersedes: string | null;
}

/** The repair actions FR-009 offers for a misleading (rule-free producing) T_ key. */
export type RepairAction = "convert-to-u" | "mint-and-rule" | "blank";

/** How a repair proposal ended. `"unvisited"` is a real, recorded outcome (FR-015). */
export type RepairOutcome = "applied" | "changed" | "declined" | "unvisited";

/**
 * A misleading-key repair proposal (data-model.md §4, FR-009).
 *
 * Invariant: a repair is never applied without an outcome of `"applied"` or
 * `"changed"` recorded first; `"unvisited"` at download passes the key
 * through unapplied, with its warning recorded and listed at Output (the
 * FR-015 ruling — preselection is a presentation default, never consent).
 */
export interface RepairProposal {
  recordId: string;
  /** The misleading key's occurrence address (same format as {@link KeyIdentityDecision.keyRef}). */
  keyRef: string;
  /** The criteria-supplied default for this key, preselected in the list. */
  defaultAction: RepairAction;
  /** The full FR-009 option set offered for this key. */
  options: readonly RepairAction[];
  outcome: RepairOutcome;
  /** Epoch ms. */
  recordedAt: number;
  /** `recordId` of the proposal this one replaces, or `null`. */
  supersedes: string | null;
}

/** One cloned rule of a transplant: source rule node → clone rule node. */
export interface TransplantRuleClone {
  sourceNodeId: string;
  cloneNodeId: string;
}

/**
 * A severance transplant record (data-model.md §5, FR-008).
 *
 * Invariants: a refused transplant emits NO clones (`clonedRuleNodeIds` is
 * empty and `refusalBinding` names the binding that caused the refusal —
 * a shared store/deadkey/key binding, a group/order conflict, or a
 * target-id collision). A completed transplant is the only artefact a
 * re-link (FR-029) may delete, and re-linking consumes exactly its clone
 * list. `layersAffected` is the layer family where arm 0 failed; other
 * families keep the K_ id and their rules untouched.
 */
export interface TransplantRecord {
  recordId: string;
  /** The id severed from, e.g. `"K_1"`. */
  sourceId: string;
  /** The minted id severed to, e.g. a `T_`-class mint. */
  targetId: string;
  layersAffected: readonly string[];
  clonedRuleNodeIds: readonly TransplantRuleClone[];
  outcome: "completed" | "refused";
  /** Present iff `outcome` is `"refused"`. */
  refusalBinding?: string;
  /** Epoch ms. */
  recordedAt: number;
  /** `recordId` of the record this one replaces, or `null`. */
  supersedes: string | null;
}
