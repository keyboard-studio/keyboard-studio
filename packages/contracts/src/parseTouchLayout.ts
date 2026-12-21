import type { TouchLayoutIR, TouchKeyIR, IRNodeRef, TouchKeyProvenance } from "./keyboard-ir";
import type { VirtualFS } from "./virtualFS";
import { TouchKeyProvenanceSchema, DEFAULT_TOUCH_PROVENANCE } from "./schemas";
import { stripUndefined } from "./utils/charUtils";

// The ES2022 lib this package compiles against does not declare TextDecoder.
declare const TextDecoder: {
  new (): { decode(input: Uint8Array): string };
};

type Numeric = string | number;

interface RawKey {
  id?: string;
  text?: string;
  output?: string;
  nextlayer?: string;
  hint?: string;
  sk?: RawKey[];
  multitap?: RawKey[];
  flick?: Record<string, RawKey>;
  sp?: Numeric;
  width?: Numeric;
  pad?: Numeric;
  p?: string;
  [key: string]: unknown;
}

type RawTouchLayout = Record<string, { layer?: Array<{ id?: string; row?: Array<{ key?: RawKey[] }> }>; font?: string }>;

type Platform = TouchLayoutIR["platforms"][number];
type Layer = Platform["layers"][number];

// Non-standard key property holding TouchKeyIR.provenance in the layout file.
export const PROVENANCE_WIRE_KEY = "p" as const;

export function touchLayoutPath(keyboardId: string): string {
  return `source/${keyboardId}.keyman-touch-layout`;
}

function readProvenance(raw: unknown): TouchKeyProvenance {
  const parsed = TouchKeyProvenanceSchema.safeParse(raw);
  return parsed.success ? parsed.data : DEFAULT_TOUCH_PROVENANCE;
}

function toNumber(value: Numeric | undefined): number | undefined {
  const n = value === undefined || value === "" ? NaN : Number(value);
  return Number.isFinite(n) ? n : undefined;
}

// Result spreads into a literal as optional keys that satisfy exactOptionalPropertyTypes.
const defined = <T extends object>(obj: T) =>
  stripUndefined(obj) as unknown as { [K in keyof T]?: Exclude<T[K], undefined> };

function convertKey(raw: RawKey, nextId: () => string): TouchKeyIR {
  const key: TouchKeyIR = {
    nodeId: nextId(),
    id: raw.id ?? "",
    provenance: readProvenance(raw[PROVENANCE_WIRE_KEY]),
    ...defined({
      text: raw.text,
      output: raw.output,
      nextlayer: raw.nextlayer,
      hint: typeof raw.hint === "string" && raw.hint ? raw.hint : undefined,
      sp: toNumber(raw.sp),
      width: toNumber(raw.width),
      pad: toNumber(raw.pad),
    }),
  };
  const convertAll = (keys: RawKey[]) => keys.map((k) => convertKey(k, nextId));
  if (Array.isArray(raw.sk) && raw.sk.length > 0) key.sk = convertAll(raw.sk);
  if (Array.isArray(raw.multitap) && raw.multitap.length > 0) key.multitap = convertAll(raw.multitap);
  if (raw.flick && typeof raw.flick === "object") {
    const flick: NonNullable<TouchKeyIR["flick"]> = {};
    // Any other direction name is dropped.
    for (const direction of ["n", "s", "e", "w", "ne", "nw", "se", "sw"] as const) {
      const flickKey = raw.flick[direction];
      if (flickKey && typeof flickKey === "object") flick[direction] = convertKey(flickKey, nextId);
    }
    key.flick = flick;
  }
  return key;
}

// Throws SyntaxError on invalid JSON and TypeError when the JSON is not an object.
export function parseTouchLayoutString(json: string): TouchLayoutIR {
  const layout = JSON.parse(json) as RawTouchLayout | null;
  if (typeof layout !== "object" || layout === null || Array.isArray(layout)) {
    throw new TypeError("Touch layout JSON must be an object");
  }

  let minted = 0;
  const nextId = () => `touchKey#${minted++}`;
  const platforms: Platform[] = [];
  const nodeIds: Array<[string, IRNodeRef]> = [];
  const index = (path: string, key: TouchKeyIR) => nodeIds.push([path, { kind: "touchKey", nodeId: key.nodeId }]);

  for (const platformId of ["desktop", "tablet", "phone"] as const) {
    const platform = layout[platformId];
    if (!platform || !Array.isArray(platform.layer)) continue;

    const layers: Layer[] = [];
    for (const rawLayer of platform.layer) {
      const id = rawLayer.id ?? "default";
      const rows: Layer["rows"] = [];
      for (const rawRow of rawLayer.row ?? []) {
        const keys: TouchKeyIR[] = [];
        for (const rawKey of rawRow.key ?? []) {
          const key = convertKey(rawKey, nextId);
          const path = `${platformId}:${id}:${key.id}`;
          keys.push(key);
          index(path, key);
          for (const sub of key.sk ?? []) index(`${path}:sk:${sub.id}`, sub);
        }
        rows.push({ keys });
      }
      layers.push({ id, rows });
    }
    platforms.push({ id: platformId, ...(platform.font !== undefined ? { font: platform.font } : {}), layers });
  }

  return { platforms, nodeIds };
}

// Lenient: a missing or unparseable file gives undefined instead of an exception.
export function parseTouchLayoutFromVfs(fs: VirtualFS, keyboardId: string): TouchLayoutIR | undefined {
  const content = fs.get(touchLayoutPath(keyboardId))?.content;
  if (content === undefined) return undefined;
  try {
    return parseTouchLayoutString(typeof content === "string" ? content : new TextDecoder().decode(content));
  } catch {
    return undefined;
  }
}
