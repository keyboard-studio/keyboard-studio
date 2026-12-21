import type { ValidatorService } from "../validator";
import { validatorFindings } from "../fixtures/index";

export const mockValidator: ValidatorService = {
  validate: () => Promise.resolve([...validatorFindings]),
  validateFragment: () => Promise.resolve(validatorFindings.filter((f) => f.layer === "A")),
};
