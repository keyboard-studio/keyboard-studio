// Decision-spike types (km/decisions-spike).
//
// A Decision is the single unit everything else views: a question module ASKS
// for it, an `extract()` probe reads it from a base keyboard's IR, and a
// renderer EDITS it. One id space, three views — this is what lets questions
// be added, removed, and reordered without touching any flow glue.

import type { IRPath } from "@keyboard-studio/contracts";

/** The typed facts the spike tracks, by stable id. */
export type DecisionId =
  | "language-name"
  // Spec 115: why the picked language matched a dialect/variety name the author typed.
  | "language-search-match"
  // Spec 115 FR-045: the Glottolog code of a language with no ISO 639-3 code ("" when it has one).
  | "language-glottocode"
  // Spec 115 FR-007/FR-012: the confirmed dialect subtag, its source, and the
  // dialect's Glottolog code ("" when there is no dialect).
  | "language-dialect"
  | "language-dialect-source"
  | "dialect-glottocode"
  | "language-region"
  | "language-autonym"
  | "language-code"
  | "target-script"
  | "author-name"
  | "author-email"
  | "copyright-holder"
  | "character-inventory"
  | "authoring-track"
  | "project-display-name"
  | "project-keyboard-id"
  // Proposed full-identity (reserve) flow answers (spec 087 US4) — distinct from the live il_* ids
  // so the two flows never double-provide a decision.
  | "reserve-desktop-notice"
  | "reserve-language-name"
  | "reserve-language-autonym"
  | "reserve-language-code"
  | "reserve-language-region"
  | "reserve-primary-script"
  | "reserve-writing-direction"
  | "reserve-layout-family"
  | "reserve-script-family"
  | "reserve-primary-target"
  | "reserve-author-name"
  | "reserve-author-email"
  | "reserve-copyright-holder"
  | "reserve-provenance-opt-in"
  | "reserve-requester-name"
  | "reserve-requester-contact"
  | "reserve-requester-affiliation"
  | "reserve-requester-relation"
  | "reserve-community-rep-name"
  | "reserve-community-rep-role"
  | "reserve-community-rep-email"
  | "reserve-speaker-count"
  | "reserve-regions"
  | "reserve-language-status"
  | "reserve-existing-tools"
  | "reserve-orthography-url"
  | "reserve-community-involvement"
  | "reserve-casing-notes"
  | "reserve-additional-notes"
  // Phase B character-discovery answers (spec 087 US4)
  | "text-sample"
  | "special-letters"
  | "latin-digraphs-wanted"
  | "indic-onset-vowels-wanted"
  | "syllabic-finals-wanted"
  // Phase F help-doc answers (spec 087 US4)
  | "help-welcome-paragraph"
  | "help-body-parity"
  | "help-usage-tip-1"
  | "help-usage-tip-2"
  | "help-history-bullets"
  | "help-doc-language"
  | "help-doc-language-other"
  | "help-doc-language-second"
  | "help-doc-language-second-other"
  | "help-font-guidance"
  | "help-scope-variety"
  | "help-provenance-basis"
  | "help-canonical-order"
  | "help-script-glossary"
  | "help-example-words"
  | "help-troubleshooting"
  | "help-related-keyboards"
  | "help-known-limitations"
  | "help-further-reading"
  | "help-project-url"
  | "help-credits"
  | "help-contact-info"
  // Phase B/F, reserve and parked-question answers whose modules previously
  // carried no provides (spec 087 US4) — every answerable module now provides.
  | "additional-methods"
  | "azerty-qz-swap"
  | "char-count"
  | "co-installed-keyboards"
  | "contact-language"
  | "digit-set"
  | "discovery-intro"
  | "existing-keyboards"
  | "help-design-rationale"
  | "help-history-entry"
  | "help-more-detail"
  | "help-usage-tip-3"
  | "help-usage-tip-4"
  | "help-usage-tip-5"
  | "indic-conjuncts-wanted"
  | "indic-nukta-detail"
  | "indic-nukta-wanted"
  | "indic-onset-vowels-list"
  | "indic-pre-base-vowels"
  | "indic-virama"
  | "indic-vowels-separate"
  | "ip1-keep-strategies"
  | "ip2-keep-device-targets"
  | "ip3-keep-script-conventions"
  | "latin-azerty-branch"
  | "latin-digraphs-list"
  | "latin-qwerty-branch"
  | "legacy-encoding"
  | "linguist-confirm"
  | "mark-input-order"
  | "non-roman-branch"
  | "other-free-entry"
  | "picker-confirm"
  | "punctuation-list"
  | "punctuation-wanted"
  | "rtl-direction-confirm"
  | "rtl-short-vowels"
  | "rtl-special-letters"
  | "sa1-target-script-spread"
  | "sa2-base-script-mismatch"
  | "sa3-latin-flavor"
  | "sea-medials"
  | "sea-stacked-consonants"
  | "spare-keys-azerty"
  | "spare-keys-qwerty"
  | "special-letters-notes"
  | "special-letters-wanted"
  | "standard-letters"
  | "syllabic-finals-list"
  | "syllabic-grid"
  | "syllabic-note"
  | "text-sample-review"
  | "tp1-confidence-threshold"
  | "tp2-fallback-tier-prefill"
  | "tp3-orthography-join"
  | "typing-approach"
  | "use-case"
  // Wizard-step decisions (spec 087 US4): what an editor step settles that no
  // question module asks for. Provided/required by the screens' gallery
  // modules (spec 090) and ordered by the same orderByDependencies as the
  // questions.
  | "windows-layout"
  | "caps-handling"
  | "base-keyboard"
  | "marks-treatment"
  | "punctuation-inventory"
  | "invisibles-inventory"
  | "retained-convenience-chars"
  | "carved-layout"
  | "deadkeys-defined"
  | "rule-set"
  | "physical-layout"
  | "fallback-policy"
  | "osk-layout"
  | "touch-seed-source"
  | "language-list"
  | "open-issues"
  | "open-basic-keyboard"
  | "missing-letters-review"
  | "upgrades-review"
  | "touch-layout"
  | "custom-css"
  | "help-docs"
  | "welcome-htm"
  // Spec 117: the Layout tab's replayable edit log. Recorded at each confirm (edit time),
  // not at a step completion; registered outside the wizard's gallery modules.
  | "kmn-edits"
  | "icon"
  | "trial"
  | "publish";

/**
 * The `caps-handling` decision value (spec 112): how the copied keyboard
 * treats Caps Lock. The derived key set is never stored; projection step 2.8
 * recomputes it from the working copy.
 */
export interface CapsHandlingValue {
  mode: "cased-keys" | "explicit-rules" | "none";
}

/**
 * Where a decision's value came from.
 *
 * `"derived"` (spec 088 FR-002) is computed from other decisions. It is
 * declared here and first written by spec 090; no 088 code path writes it.
 * This is the studio-local vocabulary — `packages/contracts` exports a
 * different `DecisionProvenance` for the spec-053 record, and that one does
 * not gain this member.
 */
export type DecisionProvenance = "asked" | "extracted" | "default" | "derived";

/**
 * One resolved fact about the keyboard.
 *
 * `source` names the origin for extracted values (e.g. the base keyboard id),
 * so a future UI can render "from sil_cameroon_qwerty — tap to change".
 */
/**
 * A visible disposition recorded with a decision when settling it could not
 * do everything the choice normally implies. `seed-derivation-failed`: the
 * touch-seed-source choice was kept (R4 advisory — derivation failure never
 * gates the author), but deriving its seed threw, so the shipped touch
 * layout is carried unadapted. The choice value itself stays two-member;
 * this is metadata beside it, never a third value.
 */
export type DecisionDisposition = "seed-derivation-failed";

/** The meta a renderer may report alongside its value (see DecisionRendererProps.onChange). */
export interface DecisionChangeMeta {
  disposition?: DecisionDisposition;
  dispositionErrorClass?: string;
}

export interface Decision<T = unknown> {
  id: DecisionId;
  value: T;
  provenance: DecisionProvenance;
  source?: string;
  /**
   * Spec 088 FR-001: the values of this decision's `requires` as they stood
   * when it was decided. Absent when the providing module declares no
   * `requires`. Never mutated after the write — a re-answer replaces the
   * whole record.
   */
  inputs?: Partial<Record<DecisionId, unknown>>;
  /**
   * Spec 088 FR-001: the pre-filled value the author overrode (the saved
   * answer's proposal value when the completed value differs). Absent when
   * nothing was offered or the offer was accepted unchanged.
   */
  offered?: unknown;
  /**
   * Spec 088 FR-001: the step that asked the question when this record was
   * written. Display metadata only — never a key, never read by routing,
   * ordering, or gating.
   */
  step?: string;
  /**
   * Spec 093 (US1 scenario 6): set when a change gates this decision off.
   * The record — value, provenance, history — is kept whole; replay skips
   * it while the flag stands, and clearing the gate restores the record
   * unchanged (the flag is simply removed). Absent = active.
   */
  inactive?: boolean;
  /** See {@link DecisionDisposition}. Absent = settled normally. A re-answer
   *  replaces the whole record, so a later successful derivation clears it. */
  disposition?: DecisionDisposition;
  /** The disposition failure's error class, when known. Record metadata only. */
  dispositionErrorClass?: string;
}

/**
 * The resolved decisions so far. Partial by design: gated-out or never-asked
 * decisions simply have no entry (an exact Record would force placeholder
 * entries for questions the author was never asked).
 */
export type DecisionSet = Readonly<Partial<Record<DecisionId, Decision<unknown>>>>;

/**
 * The one prop contract every decision renderer satisfies (km/decisions-spike
 * fix 3). The runner owns the value; the renderer only renders and reports.
 * `T` is the module's answer type (e.g. `string[]` for a character
 * inventory); the registry field uses `DecisionRendererProps<any>` because
 * modules in one registry carry different `T`s — the same heterogeneous-
 * registry pattern as `EditorStepProps` in steps/types.ts.
 */
export interface DecisionRendererProps<T = unknown> {
  value: T | undefined;
  /**
   * Report a change. `meta` carries a disposition when settling the value
   * could not do everything the choice implies (see DecisionDisposition);
   * renderers that settle normally pass no meta.
   */
  onChange: (value: T, meta?: DecisionChangeMeta) => void;
  decisionId: DecisionId;
  /**
   * Spec 090 FR-001: the recorded decision's provenance, so a renderer can
   * badge a value the studio proposed or derived differently from one the
   * author answered directly. `"asked"` when no decision is recorded yet.
   */
  provenance: DecisionProvenance;
  /** The recorded decision's `source`, when it carries one (e.g. a base id). */
  source?: string;
  /**
   * Spec 092: the value the extraction pass placed beside the author's
   * answer (the record's `offered`), passed through so a renderer can show
   * the extracted/defaulted value the author did not take — e.g. a
   * "from <keyboard>" comparison — without computing any seed itself.
   * Absent when nothing was offered or the offer was accepted unchanged.
   */
  offered?: unknown;
}

/**
 * Declared relation between each decision and the KeyboardIR locations it
 * populates (km/decisions-spike fix 1).
 *
 * This is what keeps the two dependency graphs — ordering (`provides` /
 * `requires`) and data flow (`inputs` / `writes`) — from diverging silently:
 * `decisionIRConsistency.test.ts` asserts every provider's declared `writes`
 * covers its mapped paths (each mapped path must be a prefix of, or equal to,
 * a declared write). The `Record` type makes the map exhaustive at compile
 * time: a new DecisionId cannot be added without declaring its IR relation.
 *
 * Most decisions reach their artifact through `outputs` (package-descriptor)
 * or a step's own `writes`, so their entry is `[]`; the test pins that set as
 * an explicit allowlist. A decision whose provider declares IR `writes` must
 * map to those paths instead (the test fails on `[]` there, and on a mapped
 * path the provider never writes).
 */
export const decisionIRPaths: Record<DecisionId, readonly IRPath[]> = {
  "language-name": [],
  "language-search-match": [],
  "language-glottocode": [],
  "language-dialect": [],
  "language-dialect-source": [],
  "dialect-glottocode": [],
  "language-region": [],
  "language-autonym": [],
  "language-code": [],
  "target-script": [],
  "author-name": [],
  "author-email": [],
  "copyright-holder": [],
  "character-inventory": [],
  "authoring-track": [],
  "project-display-name": [["header", "name"]],
  "project-keyboard-id": [["header", "keyboardId"]],
  "reserve-desktop-notice": [],
  "reserve-language-name": [["header", "name"]],
  "reserve-language-autonym": [],
  "reserve-language-code": [["header", "bcp47"]],
  "reserve-language-region": [],
  "reserve-primary-script": [["header", "bcp47"]],
  "reserve-writing-direction": [],
  "reserve-layout-family": [],
  "reserve-script-family": [],
  "reserve-primary-target": [],
  "reserve-author-name": [],
  "reserve-author-email": [],
  "reserve-copyright-holder": [["header", "copyright"]],
  "reserve-provenance-opt-in": [],
  "reserve-requester-name": [],
  "reserve-requester-contact": [],
  "reserve-requester-affiliation": [],
  "reserve-requester-relation": [],
  "reserve-community-rep-name": [],
  "reserve-community-rep-role": [],
  "reserve-community-rep-email": [],
  "reserve-speaker-count": [],
  "reserve-regions": [],
  "reserve-language-status": [],
  "reserve-existing-tools": [],
  "reserve-orthography-url": [],
  "reserve-community-involvement": [],
  "reserve-casing-notes": [],
  "reserve-additional-notes": [],
  "text-sample": [],
  "special-letters": [],
  "latin-digraphs-wanted": [],
  "indic-onset-vowels-wanted": [],
  "syllabic-finals-wanted": [],
  // Phase F help-doc answers: package-descriptor / help output, no IR writes.
  "help-welcome-paragraph": [],
  // Issue #2530: the body-parity answer writes the doc-fix-proposals
  // working-copy slice via its apply, not the IR.
  "help-body-parity": [],
  "help-usage-tip-1": [],
  "help-usage-tip-2": [],
  "help-history-bullets": [],
  "help-doc-language": [],
  "help-doc-language-other": [],
  "help-doc-language-second": [],
  "help-doc-language-second-other": [],
  "help-font-guidance": [],
  "help-scope-variety": [],
  "help-provenance-basis": [],
  "help-canonical-order": [],
  "help-script-glossary": [],
  "help-example-words": [],
  "help-troubleshooting": [],
  "help-related-keyboards": [],
  "help-known-limitations": [],
  "help-further-reading": [],
  "help-project-url": [],
  "help-credits": [],
  "help-contact-info": [],
  // Previously provides-less Phase B/F, reserve and parked-question modules.
  "additional-methods": [],
  "azerty-qz-swap": [],
  "char-count": [],
  "co-installed-keyboards": [],
  "contact-language": [],
  "digit-set": [],
  "discovery-intro": [],
  "existing-keyboards": [],
  "help-design-rationale": [],
  "help-history-entry": [],
  "help-more-detail": [],
  "help-usage-tip-3": [],
  "help-usage-tip-4": [],
  "help-usage-tip-5": [],
  "indic-conjuncts-wanted": [],
  "indic-nukta-detail": [],
  "indic-nukta-wanted": [],
  "indic-onset-vowels-list": [],
  "indic-pre-base-vowels": [],
  "indic-virama": [],
  "indic-vowels-separate": [],
  "ip1-keep-strategies": [],
  "ip2-keep-device-targets": [],
  "ip3-keep-script-conventions": [],
  "latin-azerty-branch": [],
  "latin-digraphs-list": [],
  "latin-qwerty-branch": [],
  "legacy-encoding": [],
  "linguist-confirm": [],
  "mark-input-order": [],
  "non-roman-branch": [],
  "other-free-entry": [],
  "picker-confirm": [],
  "punctuation-list": [],
  "punctuation-wanted": [],
  "rtl-direction-confirm": [],
  "rtl-short-vowels": [],
  "rtl-special-letters": [],
  "sa1-target-script-spread": [],
  "sa2-base-script-mismatch": [],
  "sa3-latin-flavor": [],
  "sea-medials": [],
  "sea-stacked-consonants": [],
  "spare-keys-azerty": [],
  "spare-keys-qwerty": [],
  "special-letters-notes": [],
  "special-letters-wanted": [],
  "standard-letters": [["stores", { kind: "[]" }]],
  "syllabic-finals-list": [],
  "syllabic-grid": [],
  "syllabic-note": [],
  "text-sample-review": [],
  "tp1-confidence-threshold": [],
  "tp2-fallback-tier-prefill": [],
  "tp3-orthography-join": [],
  "typing-approach": [],
  "use-case": [],
  // spec 106 FR-011: the mark guards are generated by the projection
  // (step 2.6), so the marks-treatment apply writes nothing.
  "marks-treatment": [],
  // Wizard-step decisions: editor steps write through their own declared
  // `writes` (steps/editorMutate.ts), not through a decision -> IR mapping.
  "windows-layout": [],
  // spec 112: caps handling is derived at projection step 2.8, never
  // written into the working IR.
  "caps-handling": [],
  "base-keyboard": [],
  "punctuation-inventory": [],
  "invisibles-inventory": [],
  "retained-convenience-chars": [],
  "carved-layout": [],
  // spec 090 T033: the deadkeys module's apply replays the op log,
  // writing the groups/stores/raw subtrees (DEADKEY_WRITES).
  "deadkeys-defined": [["groups"], ["stores"], ["raw"]],
  // spec 090 T034: the rule-set module's apply splices the builder
  // additions into the groups/stores subtrees.
  "rule-set": [["groups"], ["stores"]],
  "physical-layout": [],
  "fallback-policy": [],
  "osk-layout": [],
  "touch-seed-source": [],
  "language-list": [],
  // spec 111 Open walk: the baseline's problem kinds (derived) and the two
  // reviewed marks; none of them reach the IR.
  "open-issues": [],
  "open-basic-keyboard": [],
  "missing-letters-review": [],
  "upgrades-review": [],
  "touch-layout": [],
  "custom-css": [],
  "help-docs": [],
  "welcome-htm": [],
  // spec 117: the module's apply replays the Layout-tab edit log over the groups array
  // (LAYOUT_WRITES; an array is one patch leaf, so the declared path is the whole array). A
  // Code-tab entry (US8) also reaches stores, raw fragments, and the header (CODE_WRITES).
  "kmn-edits": [["groups"], ["stores"], ["comments"], ["raw"], ["header"]],
  "icon": [],
  "trial": [],
  "publish": [],
};
