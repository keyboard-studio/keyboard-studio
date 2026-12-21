import type { AnswerType } from "./pattern";
import type { DiscoveryAxisVector } from "./axes";
import type { KeyboardIdentity } from "./keyboardIdentity";
import type { MechanismAssignment } from "./assignmentMap";

export type SurveyPhase = "A" | "B" | "C" | "C-prime" | "D" | "E" | "F" | "G";

type AnswerValueMap = {
  "char-list": string[];
  "char-single": string;
  "key-name": string;
  "store-content": string;
  "boolean": boolean;
  "select": string;
  "text": string;
};

export type SurveyAnswer = {
  [K in AnswerType]: {
    questionId: string;
    answerType: K;
    value: K extends keyof AnswerValueMap ? AnswerValueMap[K] : never;
  };
}[AnswerType];

export interface SurveyPhaseResult {
  phase: SurveyPhase;
  answers: SurveyAnswer[];
  identity?: KeyboardIdentity;
  computedAxes?: Partial<DiscoveryAxisVector>;
  selectedPatternIds?: string[];
  assignments?: MechanismAssignment[];
  confirmedInventory?: string[];
}
