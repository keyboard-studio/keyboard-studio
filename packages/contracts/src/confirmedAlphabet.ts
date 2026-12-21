// Three-store confirmed-alphabet model + the marks-series placement worklist
// (specs/046-marks-question-series).
// All types here are additive contract surface (no locked-type edits): they are carried as
// optional fields on SurveyPhaseResult / SurveySession and mirrored by zod schemas in schemas.ts
// (compile-time drift guards).

import { toHex4 } from "./utils/charUtils";

export type DeclaredRole = "letter" | "mark";

/**
 * Where an attested stack's pairing evidence came from (#1784 — the pair-level version of spec 050
 * FR-007's exemplar-vs-text attribution). Attribution is first-origin, mirroring the
 * character-level provenance rule (spec 044 T053): the pick that first attested the pairing
 * decides.
 */
export type AttestedStackSource = "text";

export interface AttestedStack {
  base: string;
  /** One or more lone combining characters, closest to the base first. */
  marks: string[];
  source?: AttestedStackSource;
}

export interface ConfirmedAlphabet {
  bases: string[];
  marks: string[];
  attestedStacks: AttestedStack[];
  declaredRoles: Record<string, DeclaredRole>;
}

export type AttachmentState = "attested" | "plausible-accepted" | "blocked";

export interface MarkUnit {
  mark: string;
  /** Whether the mark's key is pressed before ("prefix") or after ("postfix") the base letter's key. */
  inputOrder: "prefix" | "postfix";
}

export interface BlockedCombination {
  base: string;
  mark: string;
}

/**
 * The S4 whole-keyboard output-form decision (issue #2297; scope ruling 2026-10-19, #2297 comment
 * 6277630830): ONE keyboard-wide composition policy, never per-mark/per-class/per-combination.
 * Recorded separately from input order and from placement treatment, which are #2293's axes.
 */
export type OutputForm = "ready-made" | "base-plus-mark";

/**
 * The S4 backspace decision (issue #2302; spec 071 amendment 2026-10-19): what one backspace press
 * does to a marked letter, recorded as its OWN whole-keyboard answer alongside {@link OutputForm}.
 */
export type BackspaceBehaviour = "peel" | "whole-stack";

export interface PlacementWorklist {
  ownLetterUnits: string[];
  markUnits: MarkUnit[];
  blockedCombinations: BlockedCombination[];
  /**
   * Per mark, the non-base contexts the author allowed it after (spec 106 FR-013): today only
   * U+0020, from the attachment station's space column.
   */
  allowedContexts?: Record<string, string[]>;
  /** Per mark, whether the attachment station's "start of line" box is ticked (issue #2374). */
  bareMarkAllowed?: Record<string, boolean>;
}

export function makeConfirmedAlphabet(init?: Partial<ConfirmedAlphabet>): ConfirmedAlphabet {
  return {
    bases: init?.bases ?? [],
    marks: init?.marks ?? [],
    attestedStacks: init?.attestedStacks ?? [],
    declaredRoles: init?.declaredRoles ?? {},
  };
}

export function makeEmptyPlacementWorklist(): PlacementWorklist {
  return { ownLetterUnits: [], markUnits: [], blockedCombinations: [] };
}

/**
 * The legacy flat inventory: bases, then composed stacks, then lone marks —
 * NFC-normalised, trimmed, deduped in first-appearance order.
 */
export function deriveConfirmedInventory(alphabet: ConfirmedAlphabet): string[] {
  const graphemes = [
    ...alphabet.bases,
    ...alphabet.attestedStacks.map(composeStack),
    ...alphabet.marks,
  ].map((raw) => raw.normalize("NFC").trim());
  return [...new Set(graphemes)].filter((grapheme) => grapheme !== "");
}

export function validateConfirmedAlphabet(alphabet: ConfirmedAlphabet): string[] {
  const { bases, marks, attestedStacks, declaredRoles } = alphabet;
  const problems: string[] = [];
  for (const stack of attestedStacks) {
    const base = describeChar(stack.base);
    if (!bases.includes(stack.base)) problems.push(`attested stack base ${base} is not in bases`);
    if (stack.marks.length === 0) problems.push(`attested stack on ${base} has no marks`);
    for (const mark of stack.marks) {
      if (!marks.includes(mark)) {
        problems.push(`attested stack mark ${describeChar(mark)} (on ${base}) is not in marks`);
      }
    }
  }
  for (const ch of [...bases, ...marks]) {
    if (isPrivateUseChar(ch) && declaredRoles[ch] === undefined) {
      problems.push(`private-use character ${describeChar(ch)} has no declared role`);
    }
  }
  return problems;
}

function describeChar(ch: string): string {
  const cp = ch.codePointAt(0);
  return `"${ch}" (U+${cp === undefined ? "????" : toHex4(cp)})`;
}

// Mirrors the engine's private-use ranges by hand: contracts cannot depend on engine.
function isPrivateUseChar(ch: string): boolean {
  const cp = ch.codePointAt(0) ?? 0;
  return (
    (cp >= 0xe000 && cp <= 0xf8ff) ||
    (cp >= 0xf0000 && cp <= 0xffffd) ||
    (cp >= 0x100000 && cp <= 0x10fffd)
  );
}

export function nonAlphabetConfirmedInventory(
  confirmedInventory: readonly string[],
  alphabet: ConfirmedAlphabet | undefined,
): Set<string> {
  const fromAlphabet = new Set(deriveConfirmedInventory(alphabet ?? makeConfirmedAlphabet()));
  return new Set(
    confirmedInventory.map((ch) => ch.normalize("NFC")).filter((ch) => !fromAlphabet.has(ch)),
  );
}

export function stackKey(stack: AttestedStack): string {
  return `${stack.base} ${stack.marks.join(" ")}`;
}

export function composeStack(stack: AttestedStack): string {
  return (stack.base + stack.marks.join("")).normalize("NFC");
}

export function confirmedAlphabetKey(alphabet: ConfirmedAlphabet | undefined): string {
  if (alphabet === undefined) return "";
  const stacks = alphabet.attestedStacks.map((s) => `${s.base}:${s.marks.join("")}`);
  const roles = Object.entries(alphabet.declaredRoles)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([ch, role]) => `${ch}=${role}`);
  return [alphabet.bases, alphabet.marks, stacks, roles].join("|");
}
