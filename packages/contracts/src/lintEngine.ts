// see spec.md section 10 — lint engine (Layer C: criteria.md hygiene)

import type { VirtualFS } from "./virtualFS";
import type { LintFinding } from "./lintFinding";

/**
 * A Layer C finding with severity "error" or "fatal" blocks phase progression (band 2:
 * "layer-c-enforce", §14 Decision 4).
 * @see spec.md §10 (Layer C)
 * @see spec.md §11 (criteria.md compliance bands)
 * @see spec.md §14 Decision 4 (four quality bands)
 */
export interface LintEngineService {
  /**
   * Checks the entire keyboard folder layout (§12) against the `layer-c-enforce` band criteria,
   * read-only.
   * @see spec.md §10 Layer C
   * @see spec.md §11
   */
  lint(fs: VirtualFS, keyboardId: string): Promise<LintFinding[]>;
}
