import type { ScaffolderService } from "../scaffolder";
import { validateScaffolderKeyboardId } from "../scaffolder";
import { scaffoldedFS } from "./mockVirtualFS";

export const mockScaffolder: ScaffolderService = {
  validateKeyboardId: validateScaffolderKeyboardId,
  scaffold(_base, keyboardId) {
    const idError = this.validateKeyboardId(keyboardId);
    return idError === null
      ? Promise.resolve({ vfs: scaffoldedFS, warnings: [], fonts: [], stylesheets: [] })
      : Promise.reject(new Error(`invalid keyboardId: ${idError}`));
  },
  listTemplates: () => Promise.resolve(["qwerty-qwertz", "azerty", "non-roman"]),
};
