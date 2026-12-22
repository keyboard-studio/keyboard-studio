// see spec.md section 11 — ScaffolderService mock

import type { ScaffolderService } from "../scaffolder";
import { validateScaffolderKeyboardId } from "../scaffolder";
import { scaffoldedFS } from "./mockVirtualFS";

/** @see spec.md §11 */
export const mockScaffolder: ScaffolderService = {
  validateKeyboardId(id) {
    return validateScaffolderKeyboardId(id);
  },

  scaffold(_base, keyboardId, _displayName, opts) {
    const idError = this.validateKeyboardId(keyboardId);
    if (idError !== null) {
      return Promise.reject(new Error(`invalid keyboardId: ${idError}`));
    }
    // Returns the pre-built scaffolded FS fixture. A real implementation would clone base and run the
    // template-cleanup pipeline with the routing decision in opts.group (or auto-detected from base).
    return Promise.resolve({
      vfs: scaffoldedFS,
      warnings: [],
      fonts: [],
      stylesheets: [],
      // Mirror the real scaffolder (spec 064): attribution present means a copyright notice was
      // emitted. Derived rather than hard-coded so a caller testing the un-attributed gate gets the
      // same answer from the mock.
      attributionMissing: opts?.attribution === undefined,
      // The mock fetches nothing, so it inherits nothing.
      inheritedHolderCount: 0,
    });
  },

  // Three templates matching spec §9's Three-group routing exactly. (§9's routing table treats
  // QWERTY/QWERTZ as a single group with one set of decisions, so the combined "qwerty-qwertz"
  // template aligns with `RoutingGroup` in scaffolder.ts rather than a qwerty / qwertz split. See #105.)
  listTemplates() {
    return Promise.resolve(["qwerty-qwertz", "azerty", "non-roman"]);
  },
};
