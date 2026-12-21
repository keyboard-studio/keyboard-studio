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
    return Promise.resolve({
      vfs: scaffoldedFS,
      warnings: [],
      fonts: [],
      stylesheets: [],
      // Mirror the real scaffolder (spec 064): attribution present means a copyright notice was
      // emitted.
      attributionMissing: opts?.attribution === undefined,
      inheritedHolderCount: 0,
    });
  },

  // Three templates matching spec §9's Three-group routing exactly. (§9's routing table treats
  // QWERTY/QWERTZ as a single group with one set of decisions. See #105.)
  listTemplates() {
    return Promise.resolve(["qwerty-qwertz", "azerty", "non-roman"]);
  },
};
