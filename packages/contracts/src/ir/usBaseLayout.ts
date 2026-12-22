// [vkey suffix, unshifted char, shifted char]
const PUNCTUATION: ReadonlyArray<readonly [string, string, string]> = [
  ["BKQUOTE", "`", "~"],
  ["HYPHEN", "-", "_"],
  ["EQUAL", "=", "+"],
  ["LBRKT", "[", "{"],
  ["RBRKT", "]", "}"],
  ["BKSLASH", "\\", "|"],
  ["COLON", ";", ":"],
  ["QUOTE", "'", '"'],
  ["COMMA", ",", "<"],
  ["PERIOD", ".", ">"],
  ["SLASH", "/", "?"],
  ["SPACE", " ", " "],
];
const SHIFTED_DIGITS = ")!@#$%^&*(";

const keys: Array<readonly [string, string, string]> = [
  ...[..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"].map((c) => [c, c.toLowerCase(), c] as const),
  ...[..."1234567890"].map((d) => [d, d, SHIFTED_DIGITS[Number(d)]!] as const),
  ...PUNCTUATION,
];

/** US-QWERTY base layout: virtual-key name to the character it produces; `"K_A"` → unshifted char, `"S+K_A"` → shifted char. */
export const US_BASE_LAYOUT: ReadonlyMap<string, string> = new Map(
  keys.flatMap(([name, plain, shifted]): Array<[string, string]> => [
    [`K_${name}`, plain],
    [`S+K_${name}`, shifted],
  ]),
);
