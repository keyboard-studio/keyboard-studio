// characterClass — the physical gallery's character-class scope (spec §7.7:
// individual > character-class > keyboard-default).
//
// A class here is the set of inventory characters that share the same
// combining mark sequence on different base letters (á é í ó ú — the "tone
// vowels" shape). That is the grouping a single deadkey mechanism genuinely
// generalizes across: one trigger, one base-letter store, one accented-form
// store. It is the complement of siblingAccents.ts (same base, different
// marks — the touch longpress family); neither re-derives the other.
//
// INVENTORY-DRIVEN, like siblingAccents: members come only from the
// characters the author is being asked to place (`lettersToAdd`), never from
// a Unicode-derived family the language does not use. The class is only ever
// PROPOSED (a checkbox on the deadkey card, off by default); recording it is
// the author's explicit choice, and the recorded assignment carries its
// member list so coverage, precedence, and persistence read one definition.

import { isDecomposableAccented } from "@keyboard-studio/contracts";

/** One class member: the character and the base letter the deadkey composes on. */
export interface CharacterClassMember {
  char: string;
  base: string;
}

/** A proposed character class for the character being placed. */
export interface CharacterClassProposal {
  /** Stable class id recorded as the assignment target, e.g. `mark:U+0301`. */
  classId: string;
  /** The shared combining mark sequence (NFD order). */
  marks: string[];
  /** All members, current character first, then inventory order. */
  members: CharacterClassMember[];
}

/**
 * Decompose `char` into a single-code-point base plus its combining marks,
 * or null when it is not a decomposable accented character whose NFC form
 * is a single code point. The single-code-point guards keep the deadkey
 * store pairing (`baseLetters`/`accentedForms` index alignment) exact: a
 * multi-code-point base or output would desynchronize the two stores.
 */
function decompose(char: string): { base: string; marks: string[] } | null {
  const nfc = char.normalize("NFC");
  if ([...nfc].length !== 1) return null;
  if (!isDecomposableAccented(nfc)) return null;
  const parts = [...nfc.normalize("NFD")];
  const base = parts[0];
  if (base === undefined || parts.length < 2) return null;
  return { base, marks: parts.slice(1) };
}

/**
 * The character class `currentChar` belongs to within `lettersToAdd`: every
 * character sharing its exact mark sequence on a different base letter.
 * Returns null when the current character does not decompose or no sibling
 * shares its marks — there is no class to offer, and the gallery records an
 * individual assignment exactly as before.
 *
 * A sibling already covered by an individual assignment is excluded by the
 * caller passing only still-uncovered characters, or kept: membership is
 * harmless either way because an individual assignment outranks the class
 * (§7.7 precedence). Duplicate bases (the same base+marks twice) collapse.
 */
export function characterClassFor(
  currentChar: string,
  lettersToAdd: readonly string[],
): CharacterClassProposal | null {
  const current = decompose(currentChar);
  if (current === null) return null;
  const markKey = current.marks.join("");
  const members: CharacterClassMember[] = [
    { char: currentChar.normalize("NFC"), base: current.base },
  ];
  const seenBases = new Set([current.base]);
  for (const candidate of lettersToAdd) {
    const parts = decompose(candidate);
    if (parts === null) continue;
    if (parts.marks.join("") !== markKey) continue;
    if (seenBases.has(parts.base)) continue;
    seenBases.add(parts.base);
    members.push({ char: candidate.normalize("NFC"), base: parts.base });
  }
  if (members.length < 2) return null;
  const classId =
    "mark:" +
    current.marks
      .map((m) => `U+${(m.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0")}`)
      .join("+");
  return { classId, marks: current.marks, members };
}
