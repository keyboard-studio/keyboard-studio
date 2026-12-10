// capsLogic — the pure rules behind the caps-handling decision (spec 112):
// the casing gate and which modes are offered. React-free.

import { ruleContextElements } from "@keyboard-studio/contracts";
import { caseCounterpart, isCapsModifier, isMnemonicLayout } from "@keyboard-studio/contracts";
import type { KeyboardIR } from "@keyboard-studio/contracts";
import type { CapsHandlingValue } from "../../decisions/decisionTypes.ts";

// The mnemonic predicate lives in contracts (ir/casedKeys.ts), shared with
// keyboard-lint's check 7.28; re-exported here so caps call sites keep one
// import surface. Contracts-only imports keep the question modules
// engine-free for the i18n extractor.
export { isMnemonicLayout };

/** True when at least one character of the alphabet has a case pair. */
export function isCasedAlphabet(chars: readonly string[], bcp47?: string): boolean {
  return chars.some((c) => caseCounterpart(c, bcp47) !== null);
}

/** True when any rule of the keyboard tests CAPS or NCAPS. */
export function hasCapsRules(ir: KeyboardIR): boolean {
  return ir.groups.some((g) =>
    g.rules.some((r) =>
      ruleContextElements(r).some(
        (el) => el.kind === "vkey" && el.modifiers.some(isCapsModifier),
      ),
    ),
  );
}

/**
 * The modes offered for a copied keyboard; explicit-rules needs rules to
 * keep, and cased-keys is not supported with mnemonic layouts.
 */
export function capsModesOffered(ir: KeyboardIR | null): CapsHandlingValue["mode"][] {
  const modes: CapsHandlingValue["mode"][] = [];
  if (!isMnemonicLayout(ir)) modes.push("cased-keys");
  if (ir !== null && hasCapsRules(ir)) modes.push("explicit-rules");
  modes.push("none");
  return modes;
}

/** The confirmed alphabet's characters out of the recorded character-inventory value. */
export function alphabetOf(value: unknown): string[] {
  const chars = (value as { chars?: unknown } | undefined)?.chars;
  return Array.isArray(chars) ? chars.filter((c): c is string => typeof c === "string") : [];
}
