// spec.md section 11: criteria.md compliance; section 14 decision 4 (four bands)

export type CriteriaBand =
  | "scaffolder-bake" // band 1: enforced at scaffold time, never user-visible
  | "layer-c-enforce" // band 2: lint engine blocks on violation
  | "yellow-survey" // band 3: surfaced as a plain-language question
  | "red-checklist"; // band 4: manual pre-submit checklist

/**
 * The six DISCUS keyboard-design principles, tagged on the section-18 ("Design heuristics (DISCUS)") criteria.
 * @see docs/discus-principles-integration.md
 * @see docs/keyboard-design-principles.md
 */
export type DiscusPrinciple =
  | "discoverability"
  | "intuition"
  | "simplicity"
  | "consistency"
  | "usability"
  | "standards";

interface BaseCriterion {
  /** criteria.md section number plus rule slug, e.g. "1.1-no-files-outside-keyboard-folder". */
  id: string;
  /** criteria.md section heading. */
  section: string;
  description: string;
  /** Set on the section-18 design-heuristics rows only. */
  principle?: DiscusPrinciple;
}

export interface ScaffolderBakeCriterion extends BaseCriterion {
  band: "scaffolder-bake";
  scaffolderRule: string;
}

export interface LayerCEnforceCriterion extends BaseCriterion {
  band: "layer-c-enforce";
  lintRuleId: string;
}

export interface YellowSurveyCriterion extends BaseCriterion {
  band: "yellow-survey";
  /** PatternQuestion id or survey-flow question id. */
  surveyQuestionId: string;
}

export interface RedChecklistCriterion extends BaseCriterion {
  band: "red-checklist";
  preSubmitChecklistText: string;
}

/**
 * Each variant carries only its band's hook field, and that field is required: all 148 entries of
 * `criteria.json` are populated (#70), so a missing or wrong-band hook is a compile-time error.
 * @see spec.md §11 / §14 D4
 * @see #103 (this type narrowing)
 * @see #70 (content-side population of the hooks)
 */
export type Criterion =
  | ScaffolderBakeCriterion
  | LayerCEnforceCriterion
  | YellowSurveyCriterion
  | RedChecklistCriterion;
