// Data types passed between the survey / scaffolder / validator / compiler / output phases.
export * from "./assignmentMap";
export * from "./attribution";
export * from "./axes";
export * from "./axisFill";
export * from "./capability/format-capability";
export * from "./carveDisposition";
export * from "./cldrCurrency";
export * from "./compileResult";
export * from "./confirmedAlphabet";
export * from "./copyright";
export * from "./criteria";
export * from "./criteriaLintInput";
// The append-only per-keyboard decision audit (specs/053-decision-audit). Sits alongside the
// survey/IR types it derives from rather than under a subpath — engine, studio, and the packaged
// sidecar all read the same shapes.
export * from "./decisionRecord";
export * from "./doc-members";
export * from "./fallbackPolicy";
export * from "./help-docs";
export * from "./iso639_5";
export * from "./keyboard-ir";
export * from "./keyboardId";
export * from "./keyboardIdentity";
// The single authoritative key-budget determination (spec 052 FR-016); axis A7 in ./axes is its
// projection, never an independent measurement.
export * from "./keyBudget";
// Layout-tab edits and the `kmn-edits` decision value (spec 117).
export * from "./kmnEdits";
export * from "./layoutOps";
export * from "./linguistInventory";
export * from "./lintFinding";
export * from "./openKeyboard";
export * from "./pattern";
export * from "./patternMatch";
export * from "./placementMap";
export * from "./placementStrategy";
export * from "./provenance";
export * from "./removalCapability";
// Versioned rule-pack schema for spec 082 Track B (rule builder): packs are Behaviour records
// with structured parameters + provenance, never raw .kmn.
export * from "./rulePack";
export * from "./simulation";
export * from "./startKeyboard";
export * from "./strategy";
export * from "./strategyDivergence";
export * from "./surveyPhaseResult";
export * from "./surveySession";
export * from "./toleranceReport";
export * from "./virtualFS";

// Runtime schemas — zod mirrors of the locked contract types (spec §5, §11). Used at the
// data-file load boundaries to validate criteria.json and the pattern-library YAML; compile-time
// drift guards keep schema and type in sync.
export * from "./schemas";

// Service interfaces; the mocks subpath holds fixture-driven implementations.
export * from "./characterDiscovery";
export * from "./compiler";
export * from "./lintEngine";
export * from "./outputService";
export * from "./patternLibrary";
export * from "./scaffolder";
export * from "./startBrowser";
export * from "./validator";

// IR utilities shared by engine and keyboard-lint, which cannot import engine.
export { assertNever } from "./assert-never";
export * from "./ir/backspaceContext";
export * from "./ir/casedKeys";
export * from "./ir/composable";
export * from "./ir/deadkeys";
export * from "./ir/outputRepertoire";
export * from "./ir/outsStores";
export * from "./ir/producedSet";
// The reachability-aware sibling view (spec 063). Deliberately a separate function, not an
// option on buildProducedSet - see both module headers.
export * from "./ir/reachableProducedSet";
export * from "./ir/resolveStoreItems";
export * from "./ir/storeItemText";
export * from "./ir/touchLayerRules";
export * from "./ir/usBaseLayout";
export * from "./keyboardIRRoundTrip";
export * from "./parseTouchLayout";
// Row geometry and the ONE keys-per-row threshold table (spec 065). Pinned here for the same
// reason as the join and the diagnostics below: Layer C's check 18.3 reads the thresholds and
// cannot import engine.
export * from "./row-metrics";
export * from "./rule-shape";
export * from "./touch-coverage";
// The touch-node address scheme (spec 063 T114). Defined in engine originally; moved here
// because the diagnostics detectors below build addresses and are pinned to contracts.
// `engine/src/pattern-apply/touchKeyAddress.ts` is now a re-export shim over this module.
export * from "./touch-key-address";
// The edit-time touch-key diagnostics (spec 063 Phase 9). Same forced placement as the join
// below: FR-040 requires the edit-time surface and its Layer C siblings to share ONE
// implementation, and contracts is the only package both can import.
export * from "./touch-key-diagnostics";
// The canonical touch key <-> rule join (spec 063). Lives here because keyboard-lint must
// consume it and cannot import engine — the same forced placement as buildProducedSet and
// computeTouchCoverage.
export * from "./touch-key-rule-join";
// The one production resolver + the key-id destination decision (spec 104 FR-003/FR-005). Built
// on the rule-join above; same forced placement — keyboard-lint consumes production verdicts
// and cannot import engine.
export * from "./touchProduction";

// IRPath — typed key-path over KeyboardIR (P2 contract, FR-012). Invalid paths are compile
// errors (G1); stale paths fail typecheck (G2). Consumed by QuestionModule.inputs/writes and the
// P0 dashboard.
export * from "./ir-path";

export * from "./utils/bcp47";
export * from "./utils/charUtils";

// Loaders of checked-in data files.
export * from "./axisPriors";
export * from "./criteriaData";
export * from "./docForms";
export * from "./fontEntry";
export * from "./fontGlyphCoverage";
export * from "./langtags";
