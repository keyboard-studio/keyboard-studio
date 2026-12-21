import type { VirtualFS } from "./virtualFS";
import type { BaseKeyboard } from "./baseKeyboard";
import type { KeyboardIR } from "./keyboard-ir";
import type { KpsFontEntry, KpsStylesheetEntry } from "./fontEntry";

export type RoutingGroup = "qwerty-qwertz" | "azerty" | "non-roman";

export interface ScaffoldOptions {
  group?: RoutingGroup;
  ir?: KeyboardIR;
}

export interface ScaffoldResult {
  vfs: VirtualFS;
  warnings: string[];
  fonts: KpsFontEntry[];
  stylesheets: KpsStylesheetEntry[];
}

export const KEYBOARD_ID_INVALID_CHARS = /[-\s(),[\]]/;

// Returns the reason the id is rejected, or null when it is acceptable.
export function validateScaffolderKeyboardId(id: string): string | null {
  if (id.length === 0) return "keyboard id cannot be empty";
  if (id.length > 255) return "keyboard id is longer than 255 characters";
  if (KEYBOARD_ID_INVALID_CHARS.test(id))
    return "keyboard id contains a disallowed character (spaces, parens, brackets, commas, control chars are not allowed)";
  return null;
}

export interface ScaffolderService {
  validateKeyboardId(id: string): string | null;
  scaffold(base: BaseKeyboard, keyboardId: string, displayName: string, opts?: ScaffoldOptions): Promise<ScaffoldResult>;
  listTemplates(): Promise<string[]>;
}
