// Per-keyboard decision record: the append-only audit of what the author decided and what each
// decision did to the source (specs/053-decision-audit).
// Contract: specs/053-decision-audit/contracts/decision-record.contract.md §1.
// Field semantics + validation: specs/053-decision-audit/data-model.md.
//
// Three shape rules are load-bearing and must not be "tidied":
//   1. `AnswerType` is imported from ./pattern, never redeclared: a second copy would fork a
//      locked contract type (research D-01).
//   2. `kind` lives on `payload` only, so an entry cannot disagree with its own payload.
//   3. `SurveyAnswer` in ./surveyPhaseResult is not extended: `DecisionPayload` derives its value
//      shapes from it, so the two cannot drift and the locked survey type gains no audit field
//      (research D-03).
// Provenance is two axes: `agency` says whose value this is, `source` where a proposal came from,
// so a headline can tell "Accepted suggested X from langtags" from "Chose X" (research D-03).
//
// @see specs/053-decision-audit/spec.md — FR-001, FR-003, FR-007, FR-021
// @see specs/032-journey-corpus/spec.md — the event vocabulary this implements

import type { AnswerType } from "./pattern";
import type { SurveyAnswer } from "./surveyPhaseResult";

/** The specs/032-journey-corpus vocabulary (FR-007); an editor action is a step's editing, summarised at the step boundary. */
export type DecisionEventKind = "survey-answer" | "editor-action";

/**
 * Whose value the recorded value is. "base-derived" and "hand-set" are reused from
 * `TouchKeyProvenance` in ./keyboard-ir; "tool-proposed" replaces its "physical-suggested", which is
 * specific to physical-to-touch propagation and would be wrong on a survey answer.
 * "tool-proposed" means the stored value is the tool's proposal
 * unmodified; an author who overrode a proposal records "hand-set".
 */
export type DecisionAgency = "base-derived" | "tool-proposed" | "hand-set";

/** Where a proposal came from; labels of the specs/002-defaults-engine "Provenance label" entity. */
export type DecisionProposalSource =
  | "langtags"
  | "cldr"
  | "corpus"
  | "axis-fill"
  | "base"
  | "identity"
  | "region"
  | "derived-from-axis"
  /** A tool-computed finding the author acted on (spec 078), e.g. the context-tolerance report. Also reused by spec 077 (see plan.md §Coordination with spec-077). */
  | "analysis";

export interface DecisionProvenance {
  agency: DecisionAgency;
  /** Omitted for "hand-set" and for a sourceless "tool-proposed" default. */
  source?: DecisionProposalSource;
  /** The tool's offer, kept when the author overrides it (spec 078), even though `agency` is "hand-set". */
  proposed?: { value: string; siteIds?: string[] };
}

/** The specs/032-journey-corpus FR-002 vocabulary: character/carve galleries, physical mechanism assignment, touch layout. */
export type EditorActionType = "gallery_edit" | "mechanism_edit" | "touch_edit";

/**
 * One editor step's activity as counts, not a transcript: a carve removing three hundred keys is
 * three hundred in `keysRemoved` and at most EDITOR_ACTION_SAMPLE_LIMIT identifiers in `sample`.
 * `sampleTruncated` says so when the bound bites, so it is never silent (spec Edge Cases).
 * A consumer must handle the absent case explicitly. An absent count means "not measured", never 0
 * (specs/055-legible-decision-trail FR-005/FR-005a, research D-06); 0 means measured and unchanged.
 */
export interface EditorActionSummary {
  keysRemoved?: number;
  keysAdded?: number;
  mechanismsAssigned?: number;
  touchKeysAffected?: number;
  /** At most EDITOR_ACTION_SAMPLE_LIMIT affected identifiers. */
  sample: readonly string[];
  sampleTruncated: boolean;
}

/** A unified-diff hunk over the emitted `.kmn`; 1-based, and a pure insertion carries the line it follows as `oldStart`. */
export interface DiffHunk {
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  /** Each prefixed " ", "+" or "-". */
  lines: readonly string[];
}

/**
 * A code the studio renders as localized prose, so FR-016 holds though the engine writes the record
 * (research D-11).
 * - "lock-gate-dependency": the decision sits behind a lock gate that has already passed.
 * - "no-rederivable-write-path": no pure `mutate()` to re-run, or the seam is disabled (research D-05).
 * - "no-working-copy-yet": the write path exists, but no keyboard existed yet to diff against
 *   (spec 059 FR-012); choosing a base makes the effect appear. Distinct from "none" (changed
 *   nothing) and from both reasons above; reusing "no-rederivable-write-path" here would state
 *   something false.
 */
export type ImpactUnavailableReason =
  | "lock-gate-dependency"
  | "no-rederivable-write-path"
  | "no-working-copy-yet";

/** `path` is a VFS path of the projection that produces the shipped keyboard (specs/055-legible-decision-trail FR-018). */
export interface DecisionFileChange {
  path: string;
  hunks: readonly DiffHunk[];
  magnitude: { added: number; removed: number };
}

/**
 * What a decision did to the source: three states, all positive statements. "none" means it changed
 * no source, not an empty "captured", so the trail can say "changed nothing" instead of rendering a
 * blank diff as if something had failed (spec Edge Cases, FR-011). "captured" holds a set of files (specs/055-legible-decision-trail
 * FR-016/FR-018), never empty (a capture with no changed file is `{ state: "none" }`); `magnitude`
 * is the aggregate over `files`. Absent `sharedWith` means this entry is solely responsible, and it
 * never names the entry itself (research D-10).
 */
export type DecisionImpact =
  | {
      state: "captured";
      files: readonly DecisionFileChange[];
      /** Aggregate over `files`. */
      magnitude: { added: number; removed: number };
      /** `entryId`s of other entries attributed to the same boundary capture. */
      sharedWith?: readonly string[];
    }
  | { state: "none" }
  | { state: "unavailable"; reason: ImpactUnavailableReason };

/** Looked up out of `SurveyAnswer`, so a new `AnswerType` member propagates here with no edit. */
export type SurveyAnswerValueFor<K extends AnswerType> = Extract<
  SurveyAnswer,
  { answerType: K }
>["value"];

export type SurveyAnswerValue = SurveyAnswer["value"];

/**
 * What the working copy inherited, recorded once at `choose_base` (specs/055-legible-decision-trail
 * FR-030/FR-031/FR-034/FR-035, research D-11). An absent `startingKeyCount` means unmeasured, never 0.
 * `derivedAxes` and `inheritedMetadata[].field` are codes the trail renders through the catalog (FR-008).
 */
export interface StartContribution {
  kind: "base-contribution";
  startId: string;
  baseDisplayName: string;
  startingKeyCount?: number;
  derivedAxes: readonly string[];
  inheritedMetadata: readonly { field: string; value: string }[];
  /** `workingCopyStore`'s `InstantiationMode` without its `null` state. */
  instantiationMode: "new-from-base" | "adapt-existing";
}

/**
 * A gallery decision's value is the providing module's own type (spec 090); the record only requires
 * JSON. Deliberately not a per-module schema: validating module shapes here would couple the record
 * format to every module's value type and fork the one place that owns them.
 */
export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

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
      /** The decision id (spec 088's id space). */
      decisionId: string;
      value: JsonValue;
      /** Human-readable account written by the recording host (spec 090 US5, D-090-48) and rendered verbatim; at most DECISION_SUMMARY_LIMIT. */
      summary: string;
      /** Set when settling could not do all the choice implies: the touch-seed layout derivation threw, so the shipped layout is carried unadapted. */
      disposition?: "seed-derivation-failed";
      /** Error class of that failure (e.g. "TypeError"); never rendered raw (FR-008). */
      dispositionErrorClass?: string;
    };

/**
 * Append-only (FR-003): revisiting a decision appends a new entry whose `supersedes` names the one
 * it replaces, which stays as history (FR-015). Only `impact` is written later (research D-09).
 */
export interface DecisionEntry {
  entryId: string;
  /** Manifest step, or PRE_IDENTITY_STEP_ID. */
  stepId: string;
  payload: DecisionPayload;
  provenance: DecisionProvenance;
  /** Epoch ms. Order is the position in `entries`, not this field. */
  recordedAt: number;
  supersedes: string | null;
  /** Absent: not captured yet. `null`: captured, then shed to fit the save budget. */
  impact?: DecisionImpact | null;
}

export interface DecisionRecord {
  format: typeof DECISION_RECORD_FORMAT;
  version: number;
  /** `null` until the session has an identity; pre-identity entries are carried forward verbatim (FR-004). */
  keyboardId: string | null;
  /** Append order is decision order (FR-012). */
  entries: readonly DecisionEntry[];
  /** Non-null when detail was dropped to fit a save budget. */
  truncated: { shedCount: number } | null;
}

export const DECISION_RECORD_FORMAT = "keyboard-studio.decision-record" as const;

/**
 * A reader that does not recognise the version reads what it can and reports the rest as dropped
 * (contract §5, SC-009).
 * 1 -> 2 for specs/055-legible-decision-trail (research D-01/D-07): on read of `version < 2`, every
 * EditorActionSummary count becomes absent and a captured impact's single path/hunks/magnitude is
 * lifted into `files` (a reader concern, specs/055.../contracts/record-shape.contract.md §5).
 * 2 -> 3 for spec 090 US5 (D-090-48): adds the `decision` payload kind; purely additive, so that
 * read step only advances the version. The v1 transforms stay gated on `version < 2`, or they would
 * strip counts v2 measured (the FR-005a failure).
 */
export const DECISION_RECORD_VERSION = 3 as const;

/** `stepId` of a decision recorded before any step is known (FR-004). */
export const PRE_IDENTITY_STEP_ID = "__pre_identity__" as const;

/** Ceiling on `EditorActionSummary.sample` (contract §6). Exported so the recorder and its tests share one literal. */
export const EDITOR_ACTION_SAMPLE_LIMIT = 12 as const;

/**
 * Ceiling on a `decision` payload's `summary` (spec 090 US5): one human-readable clause, not a dump
 * of the value, which rides in the payload. Exported so the recording host truncates to the same
 * literal the schema enforces.
 */
export const DECISION_SUMMARY_LIMIT = 200 as const;

/** Unified-diff context lines per hunk (contract §6). */
export const DECISION_DIFF_CONTEXT_LINES = 3 as const;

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
 * The `entryId`s a later entry replaces. "Superseded" is a property of the whole record, never of an
 * entry alone (an entry only names what it replaces), hence one pass over the record.
 */
export function supersededEntryIds(entries: readonly DecisionEntry[]): ReadonlySet<string> {
  return new Set(entries.flatMap((e) => (e.supersedes === null ? [] : [e.supersedes])));
}

/**
 * Entries nothing later replaced, in order. A revisited decision leaves both entries in the record
 * (FR-015), so every surface reporting the current state reads this view or a decision revised once
 * counts twice. The latest effective entry is the last element.
 * Lives in contracts because engine's prSummary and the studio's trail both need it and the engine
 * cannot import from the studio (`engine-not-to-studio`, .dependency-cruiser.cjs).
 */
export function effectiveEntries(entries: readonly DecisionEntry[]): readonly DecisionEntry[] {
  const replaced = supersededEntryIds(entries);
  return entries.filter((e) => !replaced.has(e.entryId));
}

// Touch key identity records (spec 104): what form a key's id takes (K_/U_/T_) and why.
// Field semantics: specs/104-touch-key-id-criteria/data-model.md §2–§5; the criteria live in
// specs/104-touch-key-id-criteria/contracts/key-id-criteria.md.
// Standalone records (`recordId`, `recordedAt` epoch ms, `supersedes`) and not DecisionEntry
// payloads: the payload union is the survey/editor vocabulary (spec 053).

/** The vocabulary of data-model.md §2. */
export type KeyIdentityAction =
  | "minted"
  | "kept"
  | "severed"
  | "repaired"
  | "converted"
  | "relinked"
  | "kept-by-choice"
  | "flagged-manual";

/** The authoring track (spec 104's track split). */
export type KeyIdentityTrack = "creation" | "copy" | "adapt";

/**
 * A key's id form was set, severed, repaired, kept by choice or re-linked (data-model.md §2).
 * `criterion` names what fired: a contracts §2 arm ("0", "a", "b", "c", "c′", "d", "d′", "d″", "e")
 * or the governing FR ("FR-009", "FR-029", …). `authorAnswer` is present iff a choice was presented,
 * and includes "declined".
 */
export interface KeyIdentityDecision {
  recordId: string;
  /** Touch key address, `"<platform>:<layerId>:<keyId>"` plus sub-key/occurrence suffixes: the FR-001 unit. */
  keyRef: string;
  action: KeyIdentityAction;
  criterion: string;
  track: KeyIdentityTrack;
  proposer: "criteria" | "author";
  authorAnswer?: string;
  /** The FR-002 target host set (host layout ids) in force when equality was judged. */
  hostSet: readonly string[];
  recordedAt: number;
  supersedes: string | null;
}

/**
 * The per-keyboard combining-mark guard specification (data-model.md §3, FR-013). On Track 2 it is
 * seeded from the imported keyboard's guarded marks and stays `confirmed: false` until the author
 * confirms it at the marks station.
 */
export interface GuardSpecification {
  recordId: string;
  /** A mark tapped with no letter to sit on types nothing ("swallow") or appears anyway ("emit"). */
  behaviour: "swallow" | "emit";
  origin: "asked" | "seeded-from-import";
  confirmed: boolean;
  recordedAt: number;
  supersedes: string | null;
}

/** The repair actions FR-009 offers for a misleading (rule-free producing) T_ key. */
export type RepairAction = "convert-to-u" | "mint-and-rule" | "blank";

/** "unvisited" is a real, recorded outcome (FR-015). */
export type RepairOutcome = "applied" | "changed" | "declined" | "unvisited";

/**
 * A misleading-key repair proposal (data-model.md §4, FR-009). A repair is applied only after an
 * "applied" or "changed" outcome is recorded; "unvisited" at download passes the key through with
 * its warning listed at Output (the FR-015 ruling: preselection is never consent).
 */
export interface RepairProposal {
  recordId: string;
  keyRef: string;
  /** Preselected in the list. */
  defaultAction: RepairAction;
  /** The full FR-009 option set offered for this key. */
  options: readonly RepairAction[];
  outcome: RepairOutcome;
  recordedAt: number;
  supersedes: string | null;
}

export interface TransplantRuleClone {
  sourceNodeId: string;
  cloneNodeId: string;
}

/**
 * A severance transplant (data-model.md §5, FR-008). A refused transplant emits no clones and
 * `refusalBinding` names the binding that caused it (a shared store/deadkey/key binding, a group/order
 * conflict, or a target-id collision). A completed one is the only artefact a re-link (FR-029) may delete,
 * consuming exactly its clone list. `layersAffected` is the layer family where arm 0 failed; other
 * families keep the K_ id and their rules untouched.
 */
export interface TransplantRecord {
  recordId: string;
  sourceId: string;
  targetId: string;
  layersAffected: readonly string[];
  clonedRuleNodeIds: readonly TransplantRuleClone[];
  outcome: "completed" | "refused";
  /** Present iff refused. */
  refusalBinding?: string;
  recordedAt: number;
  supersedes: string | null;
}
