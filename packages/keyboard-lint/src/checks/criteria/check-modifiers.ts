// Check 7.4 — KM_LINT_MODIFIER_NAME_INCONSISTENT (spec 084 Batch 2).

import type { KeyboardIR, KvksIR, LintFinding, TouchLayoutIR } from "@keyboard-studio/contracts";
import { ruleKeystrokeLoose } from "@keyboard-studio/contracts";
import { checkFailed as failed, checkPassed as pass, type CheckResult, criteriaFinding as finding, kmnPath } from
  "./_shared.js";

export type ModifierFamily = "shift" | "ctrl" | "alt" | "caps";
export type ModifierSide = "left" | "right" | "any";

export interface ModifierAtom { family: ModifierFamily; side: ModifierSide; }
// NCAPS deliberately unmapped: a state negation, not a modifier name.
const atomMap = (rows: Array<[string, ModifierFamily, ModifierSide]>): Readonly<Record<string, ModifierAtom>> =>
  Object.fromEntries(rows.map(([k, family, side]) => [k, { family, side }]));

/** The .kmn vocabulary: vkey-bracket token -> canonical atom. */
export const KMN_MODIFIER_MAP = atomMap([
  ["SHIFT", "shift", "any"], ["RSHIFT", "shift", "right"], ["CTRL", "ctrl", "any"],
  ["LCTRL", "ctrl", "left"], ["RCTRL", "ctrl", "right"], ["ALT", "alt", "any"],
  ["LALT", "alt", "left"], ["RALT", "alt", "right"], ["CAPS", "caps", "any"],
]);

/** The touch-layout vocabulary: layer-id word -> canonical atom. */
export const TOUCH_MODIFIER_MAP = atomMap([
  ["shift", "shift", "any"], ["leftshift", "shift", "left"], ["rightshift", "shift", "right"],
  ["ctrl", "ctrl", "any"], ["leftctrl", "ctrl", "left"], ["rightctrl", "ctrl", "right"],
  ["alt", "alt", "any"], ["leftalt", "alt", "left"], ["rightalt", "alt", "right"],
  ["altgr", "alt", "right"], ["caps", "caps", "any"],
]);

const KVKS_BASE: Readonly<Record<string, ModifierFamily>> = { S: "shift", C: "ctrl", A: "alt" };

/** The .kvks vocabulary: one <layer shift="..."> code -> its atoms. */
export function kvksShiftAtoms(shift: string): ModifierAtom[] | null {
  const atoms: ModifierAtom[] = [];
  let i = 0;
  while (i < shift.length) {
    const ch = shift[i]!;
    if (ch === "L" || ch === "R") {
      const base = shift[i + 1];
      if (base === undefined || KVKS_BASE[base] === undefined) return null;
      atoms.push({
        family: KVKS_BASE[base]!, side: ch === "L" ? "left" : "right",
      });
      i += 2;
      continue;
    }
    const family = KVKS_BASE[ch];
    if (family === undefined) return null;
    atoms.push({ family, side: "any" });
    i += 1;
  }
  return atoms;
}

/** Per-source modifier usage: per family, the sides + raw spellings seen. */
interface SourceUsage {
  byFamily: Map<ModifierFamily, { sides: Set<ModifierSide>; spellings: Set<string> }>;
}

function record(usage: SourceUsage, atom: ModifierAtom, spelling: string): void {
  let entry = usage.byFamily.get(atom.family);
  if (entry === undefined) {
    entry = { sides: new Set(), spellings: new Set() };
    usage.byFamily.set(atom.family, entry);
  }
  entry.sides.add(atom.side);
  entry.spellings.add(spelling);
}

function collect(pairs: Iterable<readonly [ModifierAtom | undefined, string]>): SourceUsage {
  const usage: SourceUsage = { byFamily: new Map() };
  for (const [atom, spelling] of pairs) if (atom !== undefined) record(usage, atom, spelling);
  return usage;
}
const kmnUsage = (ir: KeyboardIR): SourceUsage => collect(ir.groups.flatMap((g) => g.rules.flatMap((rule) => {
  const el = ruleKeystrokeLoose(rule);
  return el?.kind !== "vkey" ? [] : el.modifiers.map((m) => [KMN_MODIFIER_MAP[m.toUpperCase()], m.toUpperCase()] as const);
})));
const kvksUsage = (kvks: KvksIR): SourceUsage => collect(kvks.layers.flatMap((layer) =>
  (kvksShiftAtoms(layer.shift) ?? []).map((atom) => [atom, layer.shift] as const)));
const touchUsage = (t: TouchLayoutIR): SourceUsage => collect(t.platforms.flatMap((p) => p.layers.flatMap((layer) =>
  layer.id.toLowerCase().split("-").map((w) => [TOUCH_MODIFIER_MAP[w], layer.id] as const))));

const FAMILY_LABEL: Readonly<Record<ModifierFamily, string>> = { shift: "Shift", ctrl: "Ctrl", alt: "Alt", caps: "Caps" };

/** 7.4 — for each modifier family, the sources that use it must agree on */
export function checkModifierNamesConsistent(input: {
  ir: KeyboardIR;
  kvks?: KvksIR;
  touchLayout?: TouchLayoutIR;
}): CheckResult {
  const code = "KM_LINT_MODIFIER_NAME_INCONSISTENT";
  const sources = [
    { name: ".kmn", usage: kmnUsage(input.ir) },
    ...(input.kvks !== undefined ? [{ name: ".kvks", usage: kvksUsage(input.kvks) }] : []),
    ...(input.touchLayout !== undefined ? [{ name: "touch layout", usage: touchUsage(input.touchLayout) }] : []),
  ];

  const offenderFindings: LintFinding[] = [];
  const verified: string[] = [];
  for (const family of Object.keys(FAMILY_LABEL) as ModifierFamily[]) {
    const present = sources.filter((s) => s.usage.byFamily.has(family));
    if (present.length === 0) continue;
    const spellingsOf = (s: (typeof present)[number]): string =>
      [...s.usage.byFamily.get(family)!.spellings].sort().join(", ");
    const spellings = present.map((s) => `${s.name}: ${spellingsOf(s)}`).join("; ");
    if (present.length < 2) {
      verified.push(`${FAMILY_LABEL[family]}: ${spellings} — single source, nothing to compare.`);
      continue;
    }
    const allSides = new Set(present.flatMap((s) => [...s.usage.byFamily.get(family)!.sides]));
    if (allSides.size < 2) {
      verified.push(`${FAMILY_LABEL[family]}: ${spellings} — consistent.`);
      continue;
    }
    const detail = present.map((s) => `${s.name} uses ${spellingsOf(s)}`).join("; ");
    offenderFindings.push(finding({
    code: "KM_LINT_MODIFIER_NAME_INCONSISTENT", file: kmnPath(input.ir.header.keyboardId),
        message: `Modifier names for ${FAMILY_LABEL[family]} are inconsistent across the keyboard sources: ${detail}.`,
        hint: `Use the same ${FAMILY_LABEL[family]} modifier name in the .kmn, the .kvks, and the touch layout (e.g. RALT in the .kmn, RA in the .kvks, rightalt in the touch layout).`,
      }));
  }
  if (offenderFindings.length > 0) return failed(code, offenderFindings);
  if (verified.length === 0)
    return pass(code, ["No modifier keys used in any source."]);
  return pass(code, verified);
}
