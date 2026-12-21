// Pinned in-repo Unicode data table (spec 082, FR-021): the one source of General_Category,
// canonical combining class and character name for engine, contracts and studio. The checked-in
// data module is generated from `lib/ucd/UnicodeData.txt` by `node scripts/generate-unicode-data.mjs`.
// Import from "@keyboard-studio/contracts/unicode", never the package root: the table is ~1.5 MB.
//
// Policy: do not hand-roll a codepoint range, block list or "common marks" list anywhere in this
// repo for a question this table answers; every one shipped so far has been wrong somewhere.
// Exceptions, documented at their call site: structural invariants (surrogate bounds, 0x10FFFF,
// noncharacters), product policy ranges, Unicode block boundaries (not in this table), and engine
// `\p{…}` regexes.

import {
  CATEGORIES,
  NAME_DATA,
  NAME_KIND,
  NAME_OFFSETS,
  RUNS,
  UNICODE_VERSION,
} from "./unicodeData.generated.js";

export { UNICODE_VERSION };

export type GeneralCategory = (typeof CATEGORIES)[number];

// The run holding `cp`; undefined when `cp` is unassigned, out of range or not an integer.
function findRun(cp: number) {
  if (!Number.isInteger(cp) || cp < 0 || cp > 0x10ffff) return undefined;
  let low = 0;
  let high = RUNS.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    const run = RUNS[mid];
    if (run && run[1] < cp) low = mid + 1;
    else high = mid;
  }
  const run = RUNS[low];
  return run && run[0] <= cp ? run : undefined;
}

// Hangul syllable names are algorithmic (Unicode Standard §3.12, normative and version-stable).
const HANGUL_L = "G GG N D DD R M B BB S SS  J JJ C K T P H".split(" ");
const HANGUL_V = "A AE YA YAE EO E YEO YE O WA WAE OE YO U WEO WE WI YU EU YI I".split(" ");
const HANGUL_T = " G GG GS N NJ NH D L LG LM LB LS LT LP LH M B BS S SS NG J C K T P H".split(" ");

function hangulSyllableName(cp: number): string | undefined {
  const index = cp - 0xac00;
  const l = HANGUL_L[Math.floor(index / 588)];
  const v = HANGUL_V[Math.floor((index % 588) / 28)];
  const t = HANGUL_T[index % 28];
  return l === undefined || v === undefined || t === undefined
    ? undefined
    : `HANGUL SYLLABLE ${l}${v}${t}`;
}

/** "Lu", "Mn", …; `undefined` for an unassigned or out-of-range `cp` (never "Cn"). */
export function getCategory(cp: number): GeneralCategory | undefined {
  const run = findRun(cp);
  return run && CATEGORIES[run[2]];
}

/** Canonical combining class (0–255); `undefined` for an unassigned or out-of-range `cp`. */
export function getCCC(cp: number): number | undefined {
  return findRun(cp)?.[3];
}

/**
 * `undefined` for an unassigned or out-of-range `cp` and where UnicodeData has no real name
 * (`<control>` rows, surrogates, private use). CJK, Tangut and Hangul ranges get their algorithmic names.
 */
export function getName(cp: number): string | undefined {
  const run = findRun(cp);
  if (!run) return undefined;
  const [start, , , , kind, nameBase] = run;
  if (kind === NAME_KIND.CJK) return `CJK UNIFIED IDEOGRAPH-${cp.toString(16).toUpperCase()}`;
  if (kind === NAME_KIND.TANGUT) return `TANGUT IDEOGRAPH-${cp.toString(16).toUpperCase()}`;
  if (kind === NAME_KIND.HANGUL) return hangulSyllableName(cp);
  if (kind !== NAME_KIND.STORED) return undefined;
  const index = nameBase + cp - start;
  const offset = NAME_OFFSETS[index];
  if (offset === undefined) return undefined;
  const next = NAME_OFFSETS[index + 1];
  // Names are joined with "\n", so a name ends one before the next offset.
  return NAME_DATA.slice(offset, next === undefined ? undefined : next - 1);
}
