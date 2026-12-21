// Shared definitions for the Ctrl checks (7.29 raw Ctrl, 7.30 sided Ctrl advisory).

// Alt-family: Ctrl + one of these is AltGr, not raw Ctrl.
export const ALT_MODIFIERS: ReadonlySet<string> = new Set(["ALT", "LALT", "RALT"]);

// basic_* (Windows reference) keyboards have frozen Ctrl content.
export function isBasicKeyboard(keyboardId: string): boolean {
  return keyboardId.toLowerCase().startsWith("basic_");
}
