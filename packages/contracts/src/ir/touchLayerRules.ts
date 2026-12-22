// Touch layer naming and modifier-key rules shared by the touch upgrade fixers (engine) and their
// lint checks (keyboard-lint), so a check and the fixer that repairs it cannot drift apart.
//
// The rules follow the owner's `processTouch.py` (Template Cleanup), with layer ids as Keyman names
// them: only Keyman's standard modifier layer ids are modifier-aware (a key on them types with those
// modifiers), so Ctrl+Shift is `shift-ctrl`, never `ctrl-shift`. All functions are pure and accept
// the wire form (strings) or the IR form (numbers) of `sp`.

// Keyman's modifier layer naming (TIKE layoutbuilder `constants.ts`, `getModifierCombinationName`):
// the modifiers present, in this order, joined by "-"; no modifiers is "default".
const MODIFIER_ORDER = [
  "leftctrl", "rightctrl", "leftalt", "rightalt", "shift", "ctrl", "alt", "caps",
] as const;

type LayerModifier = (typeof MODIFIER_ORDER)[number];

/** Keyman's layer id for a set of modifiers. */
export function keymanModifierLayerId(mods: Iterable<LayerModifier>): string {
  const present = new Set(mods);
  return MODIFIER_ORDER.filter((mod) => present.has(mod)).join("-") || "default";
}

// The modifier combinations the touch layout editor offers without Caps (TIKE
// `validModifierCombinations`) that pair with Shift; Shift or Caps is added to each below.
const SHIFT_COMBINATIONS: ReadonlyArray<readonly LayerModifier[]> = [
  [],
  ["leftctrl"],
  ["leftalt"],
  ["leftctrl", "leftalt"],
  ["rightctrl"],
  ["rightalt"],
  ["rightctrl", "rightalt"],
  ["ctrl"],
  ["alt"],
  ["ctrl", "alt"],
];

/** A key's `sp` (wire string or IR number) as a number; undefined when absent or not numeric. */
export function touchSpValue(sp: string | number | undefined | null): number | undefined {
  if (sp === undefined || sp === null || sp === "") return undefined;
  const value = Number(sp);
  return Number.isFinite(value) ? value : undefined;
}

/** True for any caps layer, including `symbol-caps`. */
export function isTouchCapsLayerId(id: string): boolean {
  return id.toLowerCase().includes("caps");
}

/** True for any shift layer, including `rightalt-shift` and `shift-ralt`. */
export function isTouchShiftLayerId(id: string): boolean {
  return id.toLowerCase().includes("shift");
}

/**
 * Each standard shift layer with the caps layer built from it: Caps in place of Shift, named as
 * Keyman names it (`shift` -> `caps`, `rightalt-shift` -> `rightalt-caps`, `shift-ctrl` ->
 * `ctrl-caps`).
 */
export const TOUCH_CAPS_FROM_SHIFT: ReadonlyArray<readonly [shift: string, caps: string]> =
  SHIFT_COMBINATIONS.map((others) => [
    keymanModifierLayerId([...others, "shift"]),
    keymanModifierLayerId([...others, "caps"]),
  ]);

/**
 * Layer the Shift key of a shift or caps layer returns to (`shift`/`caps` → `default`,
 * `X-shift`/`shift-X`/`X-caps`/`caps-X` → `X`); undefined when `id` is neither or that layer is
 * absent.
 */
export function unshiftedTouchLayerId(id: string, layerIds: ReadonlySet<string>): string | undefined {
  const lower = id.toLowerCase();
  const word = ["shift", "caps"].find((w) => lower.includes(w));
  if (word === undefined) return undefined;
  let target = lower;
  if (target.startsWith(`${word}-`)) target = target.slice(word.length + 1);
  if (target.endsWith(`-${word}`)) target = target.slice(0, -word.length - 1);
  if (target === word) target = "default";
  if (target === lower) return undefined;
  for (const layerId of layerIds) if (layerId.toLowerCase() === target) return layerId;
  return undefined;
}

/** Caps layer a double-tap on Shift reaches from `id`, when the layout has it. */
export function touchDoubleTapTarget(id: string, layerIds: ReadonlySet<string>): string | undefined {
  for (const [, caps] of TOUCH_CAPS_FROM_SHIFT) {
    // The caps layer whose Caps-less form is `id`: default -> caps, rightalt -> rightalt-caps.
    const capsless = caps === "caps" ? "default" : caps.replace(/-caps$/, "");
    if (capsless === id) return layerIds.has(caps) ? caps : undefined;
  }
  return undefined;
}

// One-shot Shift: a key that returns to `default` after one tap must not be a special (sp 1),
// active special (2), deadkey (8), blank (9) or spacer (10) key.
const STICKY_SP: ReadonlySet<number | undefined> = new Set([1, 2, 8, 9, 10]);

/** True for a key that should return to `default` after one tap on a non-default, non-caps layer. */
export function isTouchOneShotKey(sp: string | number | undefined | null): boolean {
  return !STICKY_SP.has(touchSpValue(sp));
}

// Ctrl / RAlt modifier keys (process_modifier_key).
const MODIFIER_KEY_IDS = ["K_LCONTROL", "K_RCONTROL", "K_CONTROL", "K_ALT", "K_RALT", "K_LALT"];
const SHIFTED_ALT_LABELS = ["s-alt", "s alt", "shift alt", "shift-ralt"];
const ALT_LABELS = ["*alt*", "ralt", "rightalt"];

/** The fields a modifier key must have, limited to those that differ. */
export interface TouchModifierKeyPatch {
  id?: string;
  text?: string;
  sp?: number;
  nextlayer?: string;
}

/**
 * What a Ctrl or RAlt key (ids `K_LCONTROL` ... `K_LALT`, not blank) on `layerId` must look like:
 * id `K_RALT`, label `*Ctrl*`/`*RAlt*`, the layer it opens (the matching shift or caps variant when
 * the layout has one) and the active-special style (sp 2) on the layer that key opened. A key whose
 * label is not one of the legacy spellings is left alone. Returns only the fields that differ; `{}`
 * when the key is already consistent or is not a modifier key.
 */
export function touchModifierKeyPatch(
  layerId: string,
  key: { id?: string; text?: string; sp?: string | number | null; nextlayer?: string | null },
  layerIds: ReadonlySet<string>,
): TouchModifierKeyPatch {
  const sp = touchSpValue(key.sp);
  if (key.id === undefined || !MODIFIER_KEY_IDS.includes(key.id) || sp === 9) return {};
  const label = (key.text ?? "").toLowerCase();
  const onRalt = /rightalt|ralt/i.test(layerId);
  const onCtrl = /ctrl|control/i.test(layerId);
  const onShiftOrCaps = layerId === "shift" || layerId === "caps";
  const state = isTouchCapsLayerId(layerId) ? "caps" : isTouchShiftLayerId(layerId) ? "shift" : "default";
  const opens = (family: "ctrl" | "rightalt"): string => {
    if (state === "default") return family;
    const variant = keymanModifierLayerId([family, state]);
    return layerIds.has(variant) ? variant : family;
  };
  // On the layer the key itself opened it is drawn active and returns to the plain layer of that shift state.
  const active: TouchModifierKeyPatch = { sp: 2, nextlayer: state };
  const ralt: TouchModifierKeyPatch = { id: "K_RALT", text: "*RAlt*" };

  let want: TouchModifierKeyPatch = {};
  if (label === "ctrl") {
    want = { text: "*Ctrl*", ...(onCtrl ? active : { nextlayer: opens("ctrl") }) };
  } else if (ALT_LABELS.includes(label)) {
    want = { ...ralt, ...(onRalt ? active : onShiftOrCaps ? { nextlayer: opens("rightalt") } : {}) };
  } else if (label === "default") {
    if (onRalt) want = { ...ralt, sp: 2 };
    else if (onCtrl) want = { text: "*Ctrl*", sp: 2 };
    else if (onShiftOrCaps) want = { ...ralt, nextlayer: opens("rightalt") };
  } else if (SHIFTED_ALT_LABELS.includes(label)) {
    want = { ...ralt, ...(onRalt ? active : {}) };
  }

  const patch: TouchModifierKeyPatch = {};
  const { id, text, nextlayer } = want;
  if (id !== undefined && id !== key.id) patch.id = id;
  if (text !== undefined && text !== key.text) patch.text = text;
  if (want.sp !== undefined && want.sp !== sp) patch.sp = want.sp;
  if (nextlayer !== undefined && nextlayer !== (key.nextlayer ?? undefined)) patch.nextlayer = nextlayer;
  return patch;
}
