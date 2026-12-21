import type { LintEngineService } from "../lintEngine";
import { layerCFindings } from "../fixtures/index";

export const mockLintEngine: LintEngineService = {
  lint(_fs, _keyboardId) {
    return Promise.resolve([...layerCFindings]);
  },
};
