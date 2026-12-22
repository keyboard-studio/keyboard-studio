// CLDR currency-by-territory data (spec 084 Batch 3, criterion 18.7).
//
// Provenance: Unicode CLDR 48 (the version this repo pins — scripts/cldr-version.json), via
// unicode-org/cldr-json, retrieved 2026-10-14:
//   - territory -> currencies: cldr-core/supplemental/currencyData.json
//     (`supplemental.currencyData.region`)
//   - currency -> symbol: cldr-numbers-full/main/en/currencies.json
//     (`main.en.numbers.currencies`)
//
// Generation rule (deterministic; regenerate, don't hand-edit): for each ISO 3166 alpha-2
// territory, take the FIRST currency in CLDR's list that is current tender (no `_to` date and
// `_tender` is not "false"); its symbol is `symbol-alt-narrow` when CLDR gives one, else
// `symbol`. Territories whose current currency has no CLDR symbol are omitted — criterion 18.7
// degrades to Not yet checkable there rather than guessing. Copyright (c) 1991-2025 Unicode,
// Inc.; CLDR data is distributed under the Unicode License v3.

/** One territory's current currency and its CLDR symbol. */
export interface TerritoryCurrency {
  /** ISO 4217 currency code (e.g. "XAF"). */
  currency: string;
  /** CLDR symbol for the currency (e.g. "FCFA", "€", "GH₵"). */
  symbol: string;
}

// One row per territory: territory, currency, symbol (which may contain spaces).
const ROWS = `
AC SHP £
AD EUR €
AE AED AED
AF AFN ؋
AG XCD $
AI XCD $
AL ALL ALL
AM AMD ֏
AO AOA Kz
AR ARS $
AS USD $
AT EUR €
AU AUD $
AW AWG AWG
AX EUR €
AZ AZN ₼
BA BAM KM
BB BBD $
BD BDT ৳
BE EUR €
BF XOF F CFA
BG EUR €
BH BHD BHD
BI BIF BIF
BJ XOF F CFA
BL EUR €
BM BMD $
BN BND $
BO BOB Bs
BQ USD $
BR BRL R$
BS BSD $
BT BTN BTN
BV NOK kr
BW BWP P
BY BYN BYN
BZ BZD $
CA CAD $
CC AUD $
CD CDF CDF
CF XAF FCFA
CG XAF FCFA
CH CHF CHF
CI XOF F CFA
CK NZD $
CL CLP $
CM XAF FCFA
CN CNY ¥
CO COP $
CR CRC ₡
CU CUP $
CV CVE CVE
CW XCG Cg.
CX AUD $
CY EUR €
CZ CZK Kč
DE EUR €
DG USD $
DJ DJF DJF
DK DKK kr
DM XCD $
DO DOP $
DZ DZD DZD
EA EUR €
EC USD $
EE EUR €
EG EGP E£
EH MAD MAD
ER ERN ERN
ES EUR €
ET ETB ETB
EU EUR €
FI EUR €
FJ FJD $
FK FKP £
FM USD $
FO DKK kr
FR EUR €
GA XAF FCFA
GB GBP £
GD XCD $
GE GEL ₾
GF EUR €
GG GBP £
GH GHS GH₵
GI GIP £
GL DKK kr
GM GMD GMD
GN GNF FG
GP EUR €
GQ XAF FCFA
GR EUR €
GS GBP £
GT GTQ Q
GU USD $
GW XOF F CFA
GY GYD $
HK HKD $
HM AUD $
HN HNL L
HR EUR €
HT HTG HTG
HU HUF Ft
IC EUR €
ID IDR Rp
IE EUR €
IL ILS ₪
IM GBP £
IN INR ₹
IO USD $
IQ IQD IQD
IR IRR IRR
IS ISK kr
IT EUR €
JE GBP £
JM JMD $
JO JOD JOD
JP JPY ¥
KE KES KES
KG KGS ⃀
KH KHR ៛
KI AUD $
KM KMF CF
KN XCD $
KP KPW ₩
KR KRW ₩
KW KWD KWD
KY KYD $
KZ KZT ₸
LA LAK ₭
LB LBP L£
LC XCD $
LI CHF CHF
LK LKR Rs
LR LRD $
LS ZAR R
LT EUR €
LU EUR €
LV EUR €
LY LYD LYD
MA MAD MAD
MC EUR €
MD MDL MDL
ME EUR €
MF EUR €
MG MGA Ar
MH USD $
MK MKD MKD
ML XOF F CFA
MM MMK K
MN MNT ₮
MO MOP MOP
MP USD $
MQ EUR €
MR MRU MRU
MS XCD $
MT EUR €
MU MUR Rs
MV MVR MVR
MW MWK MWK
MX MXN $
MY MYR RM
MZ MZN MZN
NA NAD $
NC XPF CFPF
NE XOF F CFA
NF AUD $
NG NGN ₦
NI NIO C$
NL EUR €
NO NOK kr
NP NPR Rs
NR AUD $
NU NZD $
NZ NZD $
OM OMR OMR
PA PAB PAB
PE PEN PEN
PF XPF CFPF
PG PGK PGK
PH PHP ₱
PK PKR Rs
PL PLN zł
PM EUR €
PN NZD $
PR USD $
PS ILS ₪
PT EUR €
PW USD $
PY PYG ₲
QA QAR QAR
RE EUR €
RO RON lei
RS RSD RSD
RU RUB ₽
RW RWF RF
SA SAR SAR
SB SBD $
SC SCR SCR
SD SDG SDG
SE SEK kr
SG SGD $
SH SHP £
SI EUR €
SJ NOK kr
SK EUR €
SL SLE SLE
SM EUR €
SN XOF F CFA
SO SOS SOS
SR SRD $
SS SSP £
ST STN Db
SV USD $
SX XCG Cg.
SY SYP £
SZ SZL SZL
TA GBP £
TC USD $
TD XAF FCFA
TF EUR €
TG XOF F CFA
TH THB ฿
TJ TJS TJS
TK NZD $
TL USD $
TM TMT TMT
TN TND TND
TO TOP T$
TR TRY ₺
TT TTD $
TV AUD $
TW TWD $
TZ TZS TZS
UA UAH ₴
UG UGX UGX
UM USD $
US USD $
UY UYU $
UZ UZS UZS
VA EUR €
VC XCD $
VE VES VES
VG USD $
VI USD $
VN VND ₫
VU VUV VUV
WF XPF CFPF
WS WST WST
XK EUR €
YE YER YER
YT EUR €
ZA ZAR R
ZM ZMW ZK
ZW ZWG ZWG
`;

/** Territory (uppercase ISO 3166 alpha-2 / BCP47 region) -> currency. */
export const CLDR_TERRITORY_CURRENCY: Readonly<Record<string, TerritoryCurrency>> =
  Object.fromEntries(
    ROWS.trim()
      .split("\n")
      .map((row): [string, TerritoryCurrency] => {
        const [territory = "", currency = "", ...symbol] = row.split(" ");
        return [territory, { currency, symbol: symbol.join(" ") }];
      }),
  );
