import type { ContextElement } from "../keyboard-ir.js";

export function isBackspaceVkeyName(name: string): boolean {
  return name.toUpperCase() === "K_BKSP";
}

// Input context only: a rule that merely outputs a backspace-like construct is still a producer.
export function contextHasDirectBackspace(context: readonly ContextElement[]): boolean {
  for (const el of context) if (el.kind === "vkey" && isBackspaceVkeyName(el.name)) return true;
  return false;
}
