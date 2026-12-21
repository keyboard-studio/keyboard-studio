import type { VirtualFS } from "./virtualFS";
import type { LintFinding } from "./lintFinding";

export interface LintEngineService {
  lint(fs: VirtualFS, keyboardId: string): Promise<LintFinding[]>;
}
