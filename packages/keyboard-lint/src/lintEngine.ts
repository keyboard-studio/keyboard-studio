// Layer C lint engine — implements LintEngineService from contracts.
// Phase E exit -> 18.1–18.5 touch checks via the locked lint() contract;
// compile gate / submit -> lintWithContext() (adds 18.6, 19.x, docs,
// criteria when their inputs are present). 18.7 lives in
// checks/criteria/check-currency.ts; 1.10b/2.7 KPJ pair in criteriaChecks.

import type { LintEngineService, LintFinding, VirtualFS } from "@keyboard-studio/contracts";
import { lintWithContext, type LintContext } from "./lintContext.js";

export class KeyboardLintEngine implements LintEngineService {
  async lint(fs: VirtualFS, keyboardId: string): Promise<LintFinding[]> {
    return (await lintWithContext(fs, keyboardId, {})).findings;
  }

  /** Method form so single-instance callers need not import the standalone function. */
  async lintWithContext(
    fs: VirtualFS,
    keyboardId: string,
    ctx: LintContext,
  ): Promise<{ findings: LintFinding[]; verifiedByCode: Map<string, string[]> }> {
    return lintWithContext(fs, keyboardId, ctx);
  }
}
