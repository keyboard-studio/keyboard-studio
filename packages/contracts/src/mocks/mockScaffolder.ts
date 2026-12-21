import type { ScaffolderService } from "../scaffolder";
import { validateScaffolderKeyboardId } from "../scaffolder";
import { scaffoldedFS } from "./mockVirtualFS";

export const mockScaffolder: ScaffolderService = {
  validateKeyboardId(id) {
    return validateScaffolderKeyboardId(id);
  },
  scaffold(_base, keyboardId, _displayName, _opts) {
    const idError = this.validateKeyboardId(keyboardId);
    return idError === null
      ? Promise.resolve({ vfs: scaffoldedFS, warnings: [], fonts: [], stylesheets: [] })
      : Promise.reject(new Error(`invalid keyboardId: ${idError}`));
  },
  listTemplates() {
    return Promise.resolve(["qwerty-qwertz", "azerty", "non-roman"]);
  },
};
