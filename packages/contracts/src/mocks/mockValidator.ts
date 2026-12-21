import type { ValidatorService } from "../validator";
import { validatorFindings } from "../fixtures/index";

export const mockValidator: ValidatorService = {
  validate(_kmnSource) {
    return Promise.resolve([...validatorFindings]);
  },
  validateFragment(_kmnFragment, _slots, _projectContext) {
    return Promise.resolve(validatorFindings.filter((f) => f.layer === "A"));
  },
};
