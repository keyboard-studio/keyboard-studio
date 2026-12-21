// ISO 639-5 collective language codes (spec 084 Batch 3, criterion 12.2).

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
