import type { Glottocode } from "./types.js";

// Curated, version-pinned Glottolog "pseudo-family" roots (spec 036 FR-012).
// A languoid whose familyId is in this set is non-genealogical: it never
// registers relatedness, and sharing only a pseudo-family is not relatedness.
// Checked-in codes because glottocodes are stable across releases while
// name-matching breaks on rename/localisation, and languages.csv carries no
// reliable category flag to derive from. REVIEW AT EACH PIN BUMP (FR-005):
// confirm each code still resolves to the intended top-level pseudo-family
// in the newly pinned release (scripts/glottolog-version.json).
export const PSEUDO_FAMILIES: ReadonlySet<Glottocode> = new Set<Glottocode>([
  "book1242", // Bookkeeping
  "uncl1493", // Unclassifiable
  "unat1236", // Unattested
  "arti1236", // Artificial Language
  "sign1238", // Sign Language
  "mixe1287", // Mixed Language
  "pidg1258", // Pidgin
  "spee1234", // Speech Register
]);
