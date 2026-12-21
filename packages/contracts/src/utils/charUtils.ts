export function stripUndefined<T extends object>(obj: T): T {
  return Object.fromEntries(Object.entries(obj).filter(([, value]) => value !== undefined)) as T;
}

export function toUPlusNotation(char: string): string {
  return "U+" + char.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0");
}

export function isDecomposableAccented(char: string): boolean {
  const cps = [...char.normalize("NFD")];
  const mark = cps[1]?.codePointAt(0) ?? 0;
  return cps.length === 2 && mark >= 0x0300 && mark <= 0x036f;
}

export function isNoncharacterCodePoint(cp: number): boolean {
  return (cp >= 0xfdd0 && cp <= 0xfdef) || (cp & 0xfffe) === 0xfffe;
}

// Accepts "U+XXXX", "u+XXXX" or bare hex (4-6 digits); private-use code points are valid.
export function parseUPlusNotation(s: string): string | null {
  const hex = /^(?:[Uu]\+)?([0-9A-Fa-f]{4,6})$/.exec(s)?.[1];
  if (hex === undefined) return null;
  const cp = parseInt(hex, 16);
  const isSurrogate = cp >= 0xd800 && cp <= 0xdfff;
  return isSurrogate || cp > 0x10ffff || isNoncharacterCodePoint(cp) ? null : String.fromCodePoint(cp);
}
