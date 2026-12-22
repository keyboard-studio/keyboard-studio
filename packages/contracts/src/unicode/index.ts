// Pinned in-repo Unicode data table (spec 082, FR-021): the one source of General_Category,
// canonical combining class and character name for engine, contracts and studio. Generated from the
// repo's SHA-256-pinned `lib/ucd/UnicodeData.txt` (Unicode 17.0.0, see scripts/ucd-version.json) by
// `node scripts/generate-unicode-data.mjs`; the generated data module (`unicodeData.generated.ts`)
// is checked in so builds never need network.
// Import from "@keyboard-studio/contracts/unicode", never the package root: the table is ~1.5 MB
// and is only parsed when this subpath is imported.
//
// Behaviour: full range 0x0-0x10FFFF. Unassigned codepoints appear in no run, so all three lookups
// return `undefined` (never "Cn"); so does out-of-range input (negative, > 0x10FFFF, non-integer,
// NaN). `getName` returns `undefined` where UnicodeData has no real name (`<control>` rows,
// surrogates, private-use); CJK ideograph, Tangut and Hangul syllable ranges use their normative
// algorithmic names — never "?", never a `<…>` placeholder.
//
// Policy: do not hand-roll a codepoint range (`cp >= 0x0300 && cp <= 0x036f`-style), block list or
// "common marks" list anywhere in this repo for a question this table answers. The table is
// pinned, versioned and tested; a hand-rolled range is none of those, and every one shipped so far
// has been wrong somewhere (see marks/mark-classes.ts's retired v1 gap: U+035C "double breve BELOW"
// was bucketed "above"). Exceptions, documented at their call site: structural invariants the
// table cannot express (surrogate bounds, 0x10FFFF maximum, noncharacters), product policy ranges
// (key-id minting segments) that are not Unicode claims, Unicode *block* boundaries (this table
// carries category/name/ccc only; a block question needs a Blocks.txt join, future work), and
// engine `\p{…}` regexes, which read the runtime's own ICU data. If you are about to write a range
// over codepoints, check this module first.

import {
  CATEGORIES,
  NAME_DATA,
  NAME_KIND,
  NAME_OFFSETS,
  RUNS,
  UNICODE_VERSION,
} from "./unicodeData.generated.js";

export { UNICODE_VERSION };

/** Every General_Category value present in the pinned table. */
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

// Hangul syllable names are algorithmic (Unicode Standard §3.12, normative and version-stable; the
// generator asserts the U+AC00-U+D7A3 range length).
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
