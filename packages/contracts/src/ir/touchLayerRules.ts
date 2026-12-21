// Keyman's modifier layer naming: present modifiers in this order joined by "-"; none is "default".
const MODIFIER_ORDER = [
  "leftctrl", "rightctrl", "leftalt", "rightalt", "shift", "ctrl", "alt", "caps",
] as const;

type LayerModifier = (typeof MODIFIER_ORDER)[number];

export function keymanModifierLayerId(mods: Iterable<LayerModifier>): string {
  const present = new Set(mods);
  return MODIFIER_ORDER.filter((mod) => present.has(mod)).join("-") || "default";
}

// The shift-bearing modifier combinations Keyman's touch layout editor offers.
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

export function isTouchCapsLayerId(id: string): boolean {
  return id.toLowerCase().includes("caps");
}

export function isTouchShiftLayerId(id: string): boolean {
  return id.toLowerCase().includes("shift");
}

/** Each standard shift layer with the caps layer that has Caps in place of Shift. */
export const TOUCH_CAPS_FROM_SHIFT: ReadonlyArray<readonly [shift: string, caps: string]> =
  SHIFT_COMBINATIONS.map((others) => [
    keymanModifierLayerId([...others, "shift"]),
    keymanModifierLayerId([...others, "caps"]),
  ]);

/**
 * Layer the Shift key of a shift or caps layer returns to (`shift`/`caps` → `default`,
 * `X-shift`/`shift-X` → `X`); undefined when `id` is neither or that layer is absent.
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
    const capsless = caps === "caps" ? "default" : caps.replace(/-caps$/, "");
    if (capsless === id) return layerIds.has(caps) ? caps : undefined;
  }
  return undefined;
}

// sp 1 special, 2 active special, 8 deadkey, 9 blank, 10 spacer never return to default.
const STICKY_SP: ReadonlySet<number | undefined> = new Set([1, 2, 8, 9, 10]);

/** True for a key that should return to `default` after one tap on a non-default, non-caps layer. */
export function isTouchOneShotKey(sp: string | number | undefined | null): boolean {
  return !STICKY_SP.has(touchSpValue(sp));
}

const MODIFIER_KEY_IDS = ["K_LCONTROL", "K_RCONTROL", "K_CONTROL", "K_ALT", "K_RALT", "K_LALT"];
const SHIFTED_ALT_LABELS = ["s-alt", "s alt", "shift alt", "shift-ralt"];
const ALT_LABELS = ["*alt*", "ralt", "rightalt"];

export interface TouchModifierKeyPatch {
  id?: string;
  text?: string;
  sp?: number;
  nextlayer?: string;
}

/**
 * Fields a Ctrl/RAlt key on `layerId` must change to be consistent: id `K_RALT`, label
 * `*Ctrl*`/`*RAlt*`, the layer it opens (the shift/caps variant when the layout has it) and
 * sp 2 on the layer that key opened. `{}` for non-modifier, blank, unknown-label or consistent keys.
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
