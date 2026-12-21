import type { LintFinding } from "./lintFinding";

export interface FragmentValidationContext {
  existingStores: ReadonlySet<string>;
  existingGroups: ReadonlySet<string>;
  existingDeadkeys: ReadonlySet<string>;
}

export interface ValidatorService {
  validate(kmnSource: string): Promise<LintFinding[]>;
  validateFragment(
    kmnFragment: string,
    slots: Record<string, string>,
    projectContext?: FragmentValidationContext,
  ): Promise<LintFinding[]>;
}
