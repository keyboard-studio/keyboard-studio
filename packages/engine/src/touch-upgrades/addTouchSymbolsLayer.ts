/**
 * Symbols-layer upgrade for a touch layout (spec 111 T059c).
 *
 * Adds the owner's `symbol` layer (`symbols.json`, embedded in
 * `symbolsLayerData.ts`) when a platform has none, and a `K_SYMBOLS` link key
 * on every other layer: `symbol` from most layers, `symbol-caps` from the caps
 * layers (that layer is derived from `symbol`, its `*abc*` key replaced by an
 * `*ABC*` key that returns to `caps`).
 *
 * The link key follows the keyboards fork's "add K_SYMBOLS link key" change:
 * one placement for the whole platform so keys do not move between layers --
 * on the row that holds `K_SPACE`, just after `K_LOPT`, as wide as `K_LOPT`,
 * taking its room from the row's slack first and from `K_SPACE` for the rest
 * (the spacebar never goes below 500). A platform where that does not fit is
 * left alone.
 *
 * Platforms on the numerals scheme (a `K_NUMERALS` key) already reach symbols
 * through their own layers and are not touched. Raw JSON in, raw JSON out; a
 * layout with nothing to add comes back as the same string.
 */

import { isTouchCapsLayerId, isTouchOneShotKey } from "@keyboard-studio/contracts";
import {
  spliceTouchLayoutText,
  touchLayerKeys,
  touchPlatforms,
  type RawKey,
  type RawLayer,
  type RawRow,
} from "../touch-layout/touchLayoutDocument.js";
import { SYMBOLS_LAYER } from "./symbolsLayerData.js";

const DEFAULT_KEY_WIDTH = 100;
const DEFAULT_PAD = 15;
const DEFAULT_LINK_WIDTH = 140;
const SPACE_FLOOR = 500;

/** Layers of the symbols route carry no K_SYMBOLS link of their own. */
const isSymbolFamily = (id: string): boolean => /^(symbol|numeric|currency)/i.test(id);

const num = (v: string | number | undefined): number | undefined => {
  if (v === undefined || v === "") return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
};
const hasKey = (layer: RawLayer, id: string): boolean => touchLayerKeys(layer).some((k) => k.id === id);
const rowTotal = (row: RawRow): number =>
  (row.key ?? []).reduce(
    (sum, k) => sum + (num(k.width) ?? DEFAULT_KEY_WIDTH) + (num(k.pad) ?? DEFAULT_PAD),
    0,
  );

/**
 * A copy of the symbols data whose character keys return to `back` after one
 * tap (the one-shot rule the caps upgrade applies to every non-default layer,
 * so the two upgrades agree whichever runs first).
 */
function symbolsLayer(id: "symbol" | "symbol-caps", back: string): RawLayer {
  const layer = structuredClone(SYMBOLS_LAYER) as RawLayer;
  layer.id = id;
  for (const row of layer.row ?? []) {
    row.key = (row.key ?? []).map((k) => {
      if (id === "symbol-caps" && k.id === "K_LOWER") {
        return { id: "T_UPPER", text: "*ABC*", sp: 2, nextlayer: "caps" };
      }
      const returns = k.nextlayer === undefined ? isTouchOneShotKey(k.sp) : k.nextlayer === "default";
      return returns ? { ...k, nextlayer: back } : k;
    });
  }
  return layer;
}

interface Slot {
  layer: RawLayer;
  /** The row holding K_SPACE. */
  keys: RawKey[];
  /** Index the link key is inserted at: after K_LOPT, else before K_SPACE. */
  at: number;
  space: RawKey;
  /** Width the row can take before it becomes the layer's widest. */
  slack: number;
}

/** Where a layer's K_SYMBOLS goes, or undefined when the layer has no K_SPACE row. */
function slotFor(layer: RawLayer): Slot | undefined {
  const rows = layer.row ?? [];
  for (const row of rows) {
    const space = (row.key ?? []).find((k) => k.id === "K_SPACE");
    if (space === undefined) continue;
    const keys = (row.key ??= []);
    const lopt = keys.findIndex((k) => k.id === "K_LOPT");
    return {
      layer,
      keys,
      at: lopt >= 0 ? lopt + 1 : keys.indexOf(space),
      space,
      slack: Math.max(...rows.map(rowTotal)) - rowTotal(row),
    };
  }
  return undefined;
}

/**
 * Add what one platform lacks; returns true when anything changed.
 *
 * The link key has one width (K_LOPT's) for the whole platform, taken from each row's slack
 * first and from K_SPACE for the rest. A platform on the numerals scheme, or one the key does
 * not fit, is left alone.
 */
function fixPlatform(layers: RawLayer[]): boolean {
  const def = layers.find((l) => l.id === "default");
  if (def === undefined || layers.some((l) => hasKey(l, "K_NUMERALS"))) return false;

  // Plan the link key first: a platform it does not fit is left untouched.
  const outsideRoute = layers.filter((l) => typeof l.id === "string" && !isSymbolFamily(l.id));
  const slots: Slot[] = [];
  for (const layer of outsideRoute) {
    if (hasKey(layer, "K_SYMBOLS")) continue;
    const slot = slotFor(layer);
    if (slot === undefined) return false;
    slots.push(slot);
  }
  const width = num(touchLayerKeys(def).find((k) => k.id === "K_LOPT")?.width) ?? DEFAULT_LINK_WIDTH;
  const shrink = Math.max(0, ...slots.map((s) => width + DEFAULT_PAD - s.slack));
  const spaceWidth = (s: Slot): number => num(s.space.width) ?? DEFAULT_KEY_WIDTH;
  if (slots.some((s) => spaceWidth(s) - shrink < SPACE_FLOOR)) return false;

  const added: RawLayer[] = [];
  if (!layers.some((l) => l.id === "symbol")) added.push(symbolsLayer("symbol", "default"));
  if (
    outsideRoute.some((l) => isTouchCapsLayerId(l.id as string)) &&
    !layers.some((l) => l.id === "symbol-caps")
  ) {
    added.push(symbolsLayer("symbol-caps", "caps"));
  }
  layers.push(...added);

  for (const slot of slots) {
    slot.keys.splice(slot.at, 0, {
      id: "K_SYMBOLS",
      text: "*Symbol*",
      sp: 1,
      width,
      nextlayer: isTouchCapsLayerId(slot.layer.id as string) ? "symbol-caps" : "symbol",
    });
    if (shrink > 0) {
      const narrowed = spaceWidth(slot) - shrink;
      slot.space.width = typeof slot.space.width === "string" ? String(narrowed) : narrowed;
    }
  }
  return added.length + slots.length > 0;
}

export function addTouchSymbolsLayerRaw(rawJson: string): { json: string; changed: boolean } {
  return spliceTouchLayoutText(rawJson, (doc) => {
    let changed = false;
    for (const [, platform] of touchPlatforms(doc)) {
      changed = fixPlatform(platform.layer) || changed;
    }
    return changed;
  });
}
