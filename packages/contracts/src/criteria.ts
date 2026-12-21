export type CriteriaBand =
  | "scaffolder-bake"
  | "layer-c-enforce"
  | "yellow-survey"
  | "red-checklist";

export type DiscusPrinciple =
  | "discoverability"
  | "intuition"
  | "simplicity"
  | "consistency"
  | "usability"
  | "standards";

interface BaseCriterion {
  id: string;
  section: string;
  description: string;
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
  surveyQuestionId: string;
}
export interface RedChecklistCriterion extends BaseCriterion {
  band: "red-checklist";
  preSubmitChecklistText: string;
}

export type Criterion =
  | ScaffolderBakeCriterion
  | LayerCEnforceCriterion
  | YellowSurveyCriterion
  | RedChecklistCriterion;
