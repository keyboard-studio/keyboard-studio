import type { LintEngineService } from "../lintEngine";
import { layerCFindings } from "../fixtures/index";

export const mockLintEngine: LintEngineService = {
  lint: () => Promise.resolve([...layerCFindings]),
};
