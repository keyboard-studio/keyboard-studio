import type { IRStore, KeyboardIR } from "../keyboard-ir.js";
import { ruleConditions, ruleHasNulContext, ruleKeystroke, rulePreContext } from "../rule-shape.js";
import { withoutOutsStores } from "./outsStores.js";
import { storeItemText } from "./storeItemText.js";

const LOWER_RE = /^\p{Ll}$/u;
const UPPER_RE = /^\p{Lu}$/u;

// Case-map `char` with `toLocale{Upper,Lower}Case` when `bcp47` is supplied. Per ECMA-402 these
// throw a RangeError for a tag that is not a structurally valid BCP47 string (e.g. "not a tag!!");
// a caller-supplied identity `bcp47` should degrade the proposal, not crash the studio, so fall
// back to the plain locale-insensitive mapping.
function mapCase(char: string, bcp47: string | undefined, upper: boolean): string {
  if (bcp47 !== undefined) {
    try {
      return upper ? char.toLocaleUpperCase(bcp47) : char.toLocaleLowerCase(bcp47);
    } catch (err) {
      if (!(err instanceof RangeError)) throw err;
    }
  }
  return upper ? char.toUpperCase() : char.toLowerCase();
}

/**
 * Case counterpart of one `\p{Ll}` / `\p{Lu}` code point, or null when the mapping is not a
 * different single code point of the opposite category (ß → SS, caseless scripts, marks).
 * A pure Unicode fact with no suppression list: Turkic "i" → "İ" under `tr` is intended, and
 * orthographic judgments (e.g. Georgian) belong to the caller. A multi-character expansion
 * (ß → SS, ﬃ → FFI) and a self-mapping letter (U+0138 LATIN SMALL LETTER KRA) return null, as do
 * combining marks. `bcp47` (e.g. "tr") selects locale-sensitive mapping; a malformed tag falls
 * back to the plain one rather than throwing (see `mapCase`).
 *
 * A deterministic case-pair helper for the studio's shift-layer proposal (the studio maps a
 * lowercase key to θ, the engine proposes Θ on the shift layer). Distinct from
 * `isCovered` (character-discovery/suggestMissing.ts), which answers "is this candidate already
 * produced by the base keyboard, treating case as fungible?" and deliberately suppresses
 * case-folding for Latin-script Turkic locales (the dotted-I hazard), because a false "covered"
 * would hide a needed character from the survey. This one is bidirectional and always computes a
 * candidate. Do not merge the two: swapping that suppression in here would refuse to propose "İ"
 * for "i" under `tr`, exactly the proposal this function exists to make.
 *
 * Known limitation: the guards are Unicode general-category tests, not orthographic-convention
 * tests. Georgian Mkhedruli is the sharp case: Unicode 11.0 gave it a formal Mtavruli uppercase
 * (ა U+10D0 -> Ⴀ U+1C90), but standard Georgian orthography does not case-alternate (Mtavruli is a
 * headers/inscriptions register). Cherokee (ꭰ U+AB70 <-> Ꭰ U+13A0) is nominally bicameral the same
 * way. There is deliberately no suppression list here; the one caller that turns a counterpart
 * into an authored proposal, the studio's `propose()` in
 * `packages/studio/src/editors/assignLoop/casePairCompanion.ts`, suppresses Georgian (corpus
 * evidence: `basic_kbdgeo` maps every `[SHIFT K_x]` to the identical codepoint as its base rule,
 * and the facet classifier labels it caseless). Cherokee and any other
 * Unicode-bicameral-but-arguably-unicameral script remain a known, accepted v1 gap mitigated by
 * propose-then-confirm.
 */
export function caseCounterpart(
  char: string,
  bcp47?: string,
): { counterpart: string; direction: "toUpper" | "toLower" } | null {
  const upper = LOWER_RE.test(char);
  if (!upper && !UPPER_RE.test(char)) return null;
  const counterpart = mapCase(char, bcp47, upper);
  if (counterpart === char || !(upper ? UPPER_RE : LOWER_RE).test(counterpart)) return null;
  return { counterpart, direction: upper ? "toUpper" : "toLower" };
}

// Key-level cased-key derivation (spec 112, research R1)

export type Plane = "base" | "shift" | "ralt" | "shift-ralt";

type PlaneOutputs = Map<string, Partial<Record<Plane, string>>>;
type PlaneFor = (modifiers: readonly string[]) => Plane | null;

/** True for the CAPS / NCAPS modifier tokens (any spelling case). */
export function isCapsModifier(modifier: string): boolean {
  const upper = modifier.toUpperCase();
  return upper === "CAPS" || upper === "NCAPS";
}

/**
 * True when the keyboard declares `&MNEMONICLAYOUT = 1` (quoted or bare, store name
 * case-insensitive). kmc rejects `&CasedKeys` alongside it (5251179), so every cased-keys
 * seed/offer/project/lint site exempts such keyboards. This is the one shared reading of the store
 * for studio and keyboard-lint (lint cannot import engine, and the engine's own copies read the
 * value with different semantics, so they stay separate). A null IR (nothing instantiated yet) is
 * not mnemonic.
 */
export function isMnemonicLayout(ir: KeyboardIR | null): ir is KeyboardIR {
  const store = ir?.stores.find((s) => s.isSystem && s.name.toUpperCase() === "MNEMONICLAYOUT");
  if (store === undefined) return false;
  const value = store.items.map((item) => storeItemText(item)).join("");
  return /^['"]?1['"]?$/.test(value.trim());
}

const normalizeVKey = (name: string): string => name.trim().toUpperCase();

// Resolve bracket modifiers to a plane; null unless they name one of the four planes. NCAPS is
// ignored, CTRL+ALT reads as RALT.
function planeOf(modifiers: readonly string[]): Plane | null {
  const mods = new Set(modifiers.map((mod) => mod.toUpperCase()));
  mods.delete("NCAPS");
  const shift = mods.delete("SHIFT");
  const ctrl = mods.delete("CTRL");
  const alt = mods.delete("ALT");
  const ralt = mods.delete("RALT");
  if (mods.size > 0 || ctrl !== alt || (ctrl && ralt)) return null;
  if (ralt || ctrl) return shift ? "shift-ralt" : "ralt";
  return shift ? "shift" : "base";
}

// Plane of a CAPS rule with CAPS dropped (e.g. `[CAPS K_1]` -> base, `[SHIFT CAPS K_1]` -> shift);
// null for a rule without CAPS.
function capsPlaneOf(modifiers: readonly string[]): Plane | null {
  const rest = modifiers.filter((mod) => mod.toUpperCase() !== "CAPS");
  return rest.length === modifiers.length ? null : planeOf(rest);
}

function findStore(ir: KeyboardIR, name: string): IRStore | undefined {
  const lower = name.toLowerCase();
  return (
    ir.stores.find((store) => store.name === name) ??
    ir.stores.find((store) => store.name.toLowerCase() === lower)
  );
}

/**
 * Single-character output per key per plane, from bare-keystroke rules and the
 * `any(keys) > index(chars, 1)` form. Rules with any other context element (deadkeys, preceding
 * characters) are skipped; CAPS rules are skipped, so a CAPS/NCAPS pair folds to the NCAPS output.
 */
export function keyPlaneOutputs(ir: KeyboardIR): Map<string, Partial<Record<Plane, string>>> {
  return planeOutputs(ir, planeOf);
}

/**
 * What each key's own CAPS rules type, by the plane the rule sits on with Caps on (e.g.
 * `[CAPS K_1]` -> base, `[SHIFT CAPS K_1]` -> shift).
 */
export function capsPlaneOutputs(ir: KeyboardIR): Map<string, Partial<Record<Plane, string>>> {
  return planeOutputs(ir, capsPlaneOf);
}

function planeOutputs(source: KeyboardIR, planeFor: PlaneFor): PlaneOutputs {
  // `any(keys)` pairs with `index(chars, n)` by position, so stores holding outs() are left out.
  const ir = withoutOutsStores(source);
  const outputs: PlaneOutputs = new Map();
  const record = (vkey: string, plane: Plane | null, ch: string): void => {
    if (plane === null) return;
    const key = normalizeVKey(vkey);
    const planes = outputs.get(key) ?? {};
    outputs.set(key, planes);
    planes[plane] ??= ch;
  };
  for (const group of ir.groups) {
    if (!group.usingKeys) continue;
    for (const rule of group.rules) {
      const { output } = rule;
      // A bare keystroke: no `nul`, condition or pre-context around it.
      const bare =
        output.length > 0 &&
        !ruleHasNulContext(rule) &&
        ruleConditions(rule).length === 0 &&
        rulePreContext(rule, group).length === 0;
      const keystroke = bare ? ruleKeystroke(rule, group) : undefined;
      if (keystroke?.kind === "vkey") {
        const text = output.map((el) => (el.kind === "char" ? el.value : "")).join("");
        if (output.every((el) => el.kind === "char") && Array.from(text).length === 1) {
          record(keystroke.name, planeFor(keystroke.modifiers), text);
        }
      } else if (keystroke?.kind === "any") {
        const target = output.length === 1 ? output[0] : undefined;
        if (target?.kind !== "index" || target.offset !== 1) continue;
        const keys = findStore(ir, keystroke.storeRef);
        const chars = findStore(ir, target.storeRef);
        if (keys === undefined || chars === undefined) continue;
        keys.items.forEach((item, i) => {
          const char = chars.items[i];
          if (char?.kind !== "char") return;
          if (item.kind === "vkey") {
            if (planeFor([]) !== null) record(item.name, "base", char.value);
          } else if (item.kind === "raw") {
            // A `[MODS K_X]` key spec kept as raw text.
            const words = /^\[([^\]]*)\]$/.exec(item.text.trim())?.[1]?.trim().split(/\s+/);
            const vkey = words?.pop();
            if (words && vkey) record(vkey, planeFor(words), char.value);
          }
        });
      }
    }
  }
  return outputs;
}

const SINGLE_KEY_RE = /^K_([A-Za-z0-9])$/;

/** The parsed `&CasedKeys` store with `[K_A] .. [K_Z]` ranges expanded (every key between two single-character key names); undefined when not declared. */
export function declaredCasedKeys(ir: KeyboardIR): Set<string> | undefined {
  const store = ir.stores.find((s) => s.isSystem && /^&?casedkeys$/i.test(s.name));
  if (store === undefined) return undefined;
  const names: string[] = [];
  for (const item of store.items) {
    if (item.kind === "vkey") names.push(item.name);
    else if (item.kind === "raw") {
      const name = item.text.trim() === ".." ? ".." : /([KTU]_[A-Za-z0-9_]+)\s*\]?$/.exec(item.text.trim())?.[1];
      if (name !== undefined) names.push(name);
    }
  }
  const keys = new Set<string>();
  names.forEach((name, i) => {
    if (name === "..") return;
    keys.add(name);
    if (names[i + 1] !== "..") return;
    const from = SINGLE_KEY_RE.exec(name)?.[1]?.toUpperCase().charCodeAt(0);
    const to = SINGLE_KEY_RE.exec(names[i + 2] ?? "")?.[1]?.toUpperCase().charCodeAt(0);
    if (from === undefined || to === undefined) return;
    for (let code = from; code <= to; code++) keys.add(`K_${String.fromCharCode(code)}`);
  });
  return keys;
}

export interface CasedKeySet {
  keys: string[];
  extra: string[];
  conflicts: { vkey: string; plane: Plane; unshifted: string; shifted: string }[];
}

const LETTER_KEYS = Array.from("ABCDEFGHIJKLMNOPQRSTUVWXYZ", (letter) => `K_${letter}`);

// Windows virtual-key order, for the extra keys after the floor.
const KEY_CODE_ORDER: readonly string[] = [
  ...Array.from("1234567890", (digit) => `K_${digit}`),
  ...LETTER_KEYS,
  "K_COLON", "K_EQUAL", "K_COMMA", "K_HYPHEN", "K_PERIOD", "K_SLASH", "K_BKQUOTE",
  "K_LBRKT", "K_BKSLASH", "K_RBRKT", "K_QUOTE", "K_OE2",
];

function byKeyCode(a: string, b: string): number {
  const rank = (vkey: string): number => (KEY_CODE_ORDER.indexOf(vkey) + 1 || KEY_CODE_ORDER.length + 1);
  return rank(a) - rank(b);
}

const PLANE_PAIRS = [
  ["base", "shift"],
  ["ralt", "shift-ralt"],
] as const;

/**
 * The keys `&CasedKeys` should list (research R1): the family floor, plus any key whose Caps
 * acts as Shift on a used plane, minus any key where Caps would not (reported in `conflicts`,
 * even when it is in the floor). `&CasedKeys` makes Caps act as Shift on every plane of a listed
 * key, so a key qualifies only when that holds on each plane whose unshifted and shifted outputs
 * differ. Where the key has CAPS rules on a plane they decide: Caps acts as Shift when it types the
 * shifted output, case pair or not (AZERTY's number row types its digits under Caps). Where it has
 * none, the plane must be a case pair.
 */
export function casedKeySet(
  ir: KeyboardIR,
  opts: { bcp47?: string; floor: readonly string[] },
): CasedKeySet {
  const capsOutputs = capsPlaneOutputs(ir);
  const floor = opts.floor.map(normalizeVKey);
  const qualifying: string[] = [];
  const conflicted = new Set<string>();
  const conflicts: CasedKeySet["conflicts"] = [];

  for (const [vkey, planes] of keyPlaneOutputs(ir)) {
    let capsShifts = false;
    let conflict: CasedKeySet["conflicts"][number] | undefined;
    for (const [plane, shiftedPlane] of PLANE_PAIRS) {
      const unshifted = planes[plane];
      const shifted = planes[shiftedPlane];
      if (unshifted === undefined || shifted === undefined || unshifted === shifted) continue;
      const underCaps = capsOutputs.get(vkey)?.[plane] ?? caseCounterpart(unshifted, opts.bcp47)?.counterpart;
      if (underCaps === shifted) capsShifts = true;
      else conflict ??= { vkey, plane, unshifted, shifted };
    }
    if (conflict !== undefined) {
      conflicted.add(vkey);
      if (capsShifts || floor.includes(vkey)) conflicts.push(conflict);
    } else if (capsShifts && !floor.includes(vkey)) {
      qualifying.push(vkey);
    }
  }

  const extra = qualifying.sort((a, b) => byKeyCode(a, b) || a.localeCompare(b));
  conflicts.sort((a, b) => byKeyCode(a.vkey, b.vkey));
  return { keys: [...floor.filter((key) => !conflicted.has(key)), ...extra], extra, conflicts };
}

/** Store items for a key list: `[K_A]..[K_Z]` when the floor (all letters) is complete, then the rest. */
export function casedKeysStoreText(keys: readonly string[]): string {
  const have = new Set(keys.map(normalizeVKey));
  const allLetters = LETTER_KEYS.every((key) => have.has(key));
  const rest = [...have]
    .filter((key) => !(allLetters && LETTER_KEYS.includes(key)))
    .sort((a, b) => byKeyCode(a, b) || a.localeCompare(b))
    .map((key) => `[${key === "K_OE2" ? "K_oE2" : key}]`);
  return [...(allLetters ? ["[K_A]..[K_Z]"] : []), ...rest].join(" ");
}

// Touch frame keys (spec 112, research R8): layout frame (control) keys, never character keys.

const TOUCH_FRAME_KEY_IDS = [
  "K_SHIFT", "K_LOPT", "K_ROPT", "K_RALT", "K_LALT", "K_LCONTROL", "K_RCONTROL", "K_CAPS",
  "K_NUMLOCK", "K_SYMBOLS", "K_BKSP", "K_ENTER", "K_SPACE", "K_TAB", "K_ALT", "K_CONTROL",
];

/**
 * True for a frame (control) key, which may switch layers (Shift returns to `default`, the
 * symbol/RAlt keys reach their own layers); every other key is a character key, which must not
 * switch layer after typing on a caps layer (FR-003). A `*Glyph*` special label counts too.
 */
export function isTouchFrameKey(key: { id: string; text?: string }): boolean {
  return (
    TOUCH_FRAME_KEY_IDS.includes(key.id.toUpperCase()) ||
    (key.text !== undefined && /^\*.+\*$/.test(key.text))
  );
}
