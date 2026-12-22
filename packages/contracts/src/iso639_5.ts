// ISO 639-5 collective language codes (spec 084 Batch 3, criterion 12.2).
//
// Provenance: the ISO 639-5 Registration Authority list published by the Library of Congress
// (https://www.loc.gov/standards/iso639-5/iso639-5.tab), retrieved 2026-10-14. Every identifier in
// that table is a collective code (a language family / group / remainder group), none of them names
// an individual language, so a BCP47 tag whose primary subtag is one of these codes is always a
// tagging error for a keyboard (the source review rule: "We don't accept ISO 639-5 codes
// (collective languages)").
//
// The table is data, not code: regenerate it from the .tab file's first column rather than editing
// entries by hand. 114 codes at retrieval.

/** Every ISO 639-5 collective language code (lowercase, 3 letters). */
export const ISO_639_5_COLLECTIVE_CODES: ReadonlySet<string> = new Set(
  `
aav afa alg alv apa aqa aql art ath auf aus awd azc bad bai bat ber bnt btk
cai cau cba ccn ccs cdc cdd cel cmc cpe cpf cpp crp csu cus day dmn dra egx
esx euq fiu fox gem gme gmq gmw grk hmx hok hyx iir ijo inc ine ira iro itc
jpx kar kdo khi kro map mkh mno mun myn nah nai ngf nic nub omq omv oto paa
phi plf poz pqe pqw pra qwe roa sai sal sdv sem sgn sio sit sla smi son sqj
ssa syd tai tbq trk tup tut tuw urj wak wen xgn xnd ypk zhx zle zls zlw znd
`
    .trim()
    .split(/\s+/),
);
