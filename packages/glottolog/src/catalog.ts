import { byIso, languoids } from "./generated/index.js";
import { PSEUDO_FAMILIES } from "./pseudo-families.js";
import type { Glottocode, Iso639P3, Languoid } from "./types.js";

export function getLanguoid(glottocode: Glottocode): Languoid | null {
  const rec = languoids[glottocode];
  if (!rec) return null;
  const { name, level, iso639p3, parentId } = rec;
  const familyId = rec.familyId ?? glottocode;
  return {
    glottocode,
    name,
    level,
    ...(iso639p3 !== undefined ? { iso639p3 } : {}),
    ...(parentId !== undefined ? { parentId } : {}),
    familyId,
    isPseudoFamily: PSEUDO_FAMILIES.has(familyId),
  };
}

const resolveAll = (codes: readonly Glottocode[]): Languoid[] =>
  codes.flatMap((gc) => getLanguoid(gc) ?? []);

export function byIso639p3(iso: Iso639P3): Languoid[] {
  return resolveAll(byIso[iso.toLowerCase()] ?? []);
}

/** Root-first, without the languoid itself. */
export function ancestorCodes(glottocode: Glottocode): Glottocode[] {
  const chain: Glottocode[] = [];
  for (
    let cur = languoids[glottocode]?.parentId;
    cur && cur !== glottocode && !chain.includes(cur);
    cur = languoids[cur]?.parentId
  )
    chain.unshift(cur);
  return chain;
}

export function ancestors(glottocode: Glottocode): Languoid[] {
  return resolveAll(ancestorCodes(glottocode));
}

let familyIndex: Map<Glottocode, Glottocode[]> | undefined;

/** Glottocodes with this family root, sorted. */
export function familyMembers(familyId: Glottocode): Glottocode[] {
  if (!familyIndex) {
    familyIndex = new Map();
    for (const gc of Object.keys(languoids)) {
      const family = languoids[gc]?.familyId ?? gc;
      const members = familyIndex.get(family);
      if (members) members.push(gc);
      else familyIndex.set(family, [gc]);
    }
    for (const members of familyIndex.values())
      members.sort((a, b) => a.localeCompare(b));
  }
  return familyIndex.get(familyId) ?? [];
}
