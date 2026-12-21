import type { Glottocode } from "./types.js";

// Glottolog roots that are not genealogical families; recheck at each pin bump.
export const PSEUDO_FAMILIES: ReadonlySet<Glottocode> = new Set([
  "book1242",
  "uncl1493",
  "unat1236",
  "arti1236",
  "sign1238",
  "mixe1287",
  "pidg1258",
  "spee1234",
]);
