// Checks 7.5 / 7.16 — the .kvks visual keyboard (spec 084 Batch 1).

import type { KeyboardIR, KvksIR } from "@keyboard-studio/contracts";
import { ruleKeystrokeLoose } from "@keyboard-studio/contracts";
import { checkFailed as failed, checkPassed as pass, type CheckResult, criteriaFinding as finding, kmnPath } from
  "./_shared.js";

const fail = (f: Parameters<typeof finding>[0]): CheckResult => failed(f.code, [finding(f)]);

/** True when any rule context presses a key with the RALT modifier. */
export function irUsesRalt(ir: KeyboardIR): boolean {
  return ir.groups.some((g) => g.rules.some((rule) => {
    const el = ruleKeystrokeLoose(rule);
    return el?.kind === "vkey" && el.modifiers.some((m) => m.toUpperCase() === "RALT");
  }));
}

/** 7.5 — RALT in the rules + a .kvks without usealtgr → finding. */
export function checkRaltMissingUsealtgr(ir: KeyboardIR, kvks: KvksIR | undefined, kvksPath: string | undefined,
): CheckResult {
  const code = "KM_LINT_RALT_MISSING_USEALTGR";
  if (kvks === undefined)
    return pass(code, ["No .kvks to check."]);
  if (kvks.usealtgr)
    return pass(code, ["The .kvks includes the usealtgr flag."]);
  if (!irUsesRalt(ir))
    return pass(code, ["No RALT chords in the rules."]);
  return fail({
    code: "KM_LINT_RALT_MISSING_USEALTGR", file: kvksPath ?? kmnPath(ir.header.keyboardId),
    message: "The keyboard uses RALT chords, but the .kvks does not include the usealtgr tag.",
    hint: "Add the usealtgr flag to the .kvks so the on-screen keyboard shows the AltGr layer.",
  });
}

/** 7.16 — a present .kvks with no layers, or no keys in any layer, is */
export function checkKvksBlank(kvks: KvksIR | undefined, kvksPath: string): CheckResult {
  const code = "KM_LINT_KVKS_BLANK";
  if (kvks === undefined) {
    return fail({
    code: "KM_LINT_KVKS_BLANK", file: kvksPath,
        message: "The .kvks visual keyboard could not be parsed into any layers — it is blank or unreadable.",
        hint: "Replace the .kvks with a populated visual keyboard layout.",
  });
  }
  const keyCount = kvks.layers.reduce((n, layer) => n + layer.keys.length, 0);
  if (kvks.layers.length > 0 && keyCount > 0)
    return pass(code, [`The .kvks defines ${kvks.layers.length} layer(s) with ${keyCount} key(s) in total.`]);
  return fail({
    code: "KM_LINT_KVKS_BLANK", file: kvksPath,
    message: `The .kvks visual keyboard is blank: it defines ${kvks.layers.length} layer(s) with ${keyCount} key(s) in total.`,
    hint: "Populate the .kvks with the keyboard's layers and keys, or remove the empty file.",
  });
}
