// Canonical `.keyman-touch-layout` JSON parser, shared by the engine codec and keyboard-lint.
// It lives in `contracts` because Layer C (keyboard-lint) must not import the engine (spec §10).
// Lenient: unknown fields are ignored and nothing is validated — that is the lint checks' job.

import type { TouchLayoutIR, TouchKeyIR, IRNodeRef, TouchKeyProvenance } from "./keyboard-ir";
import type { VirtualFS } from "./virtualFS";
import { TouchKeyProvenanceSchema, DEFAULT_TOUCH_PROVENANCE } from "./schemas";
import {
  createKeyOccurrenceCounter,
  touchKeyAddress,
  touchSubKeyAddress,
} from "./touch-key-address";

// A runtime global in Node and browsers that the package's ES2022 lib does not declare.
declare const TextDecoder: { new (): { decode(input: Uint8Array): string } };

type WireNumber = string | number;

// Only the fields the parser reads with a fixed type; the rest are checked where they are read.
interface RawKey {
  id?: string;
  text?: string;
  output?: string;
  nextlayer?: string;
  // `sp`, `width` and `pad` are JSON strings on the wire (`"sp": "1"`); numbers are accepted too.
  sp?: WireNumber;
  width?: WireNumber;
  pad?: WireNumber;
  sk?: RawKey[];
  multitap?: RawKey[];
  flick?: Record<string, RawKey>;
  hint?: unknown;
  // The per-key modifier override (spec 063 FR-030).
  layer?: unknown;
  // Longpress preselect on a sub-key (spec 063 FR-030); a JSON boolean on the wire.
  default?: unknown;
  // Also read: `p`, the per-key provenance (spec-014 FR-008/-010; non-standard, absent/legacy
  // ⇒ `"hand-set"`), and the display fields `font`, `fontsize` and `dk`.
  [field: string]: unknown;
}

interface RawPlatform {
  layer?: { id?: string; row?: { id?: number; key?: RawKey[] }[] }[];
  displayUnderlying?: boolean;
  font?: string;
  fontsize?: string;
  defaultHint?: string;
}

type Platform = TouchLayoutIR["platforms"][number];
type Layer = Platform["layers"][number];
type Row = Layer["rows"][number];

const PLATFORM_ORDER = ["desktop", "tablet", "phone"] as const;

// Keyman's 8 compass flick directions. Any other direction in the file — and any `nextlayer`
// it carries — is deliberately dropped.
export const FLICK_DIRECTIONS = ["n", "s", "e", "w", "ne", "nw", "se", "sw"] as const;

// Provenance wire field (spec-014 US3 / T028, FR-008/-009/-010)
// Per-key touch provenance must survive the codec round-trip so the no-clobber re-propagation
// rule (US2) has a durable source. The Keyman touch-layout schema reserves no `"p"` property
// and kmc-kmn's `TouchLayoutFileReader.read()` passes unknown properties through, so writing it
// is non-breaking on the build path. Keyman Developer's IDE validates on load (KM04000), so the
// output projection strips `p`: it lives in the working copy only. An absent / legacy /
// out-of-vocabulary value defaults to `DEFAULT_TOUCH_PROVENANCE` (FR-009 — conservative, never
// auto-clobbered). The engine emitter imports this key so parse and emit share one wire key.
export const PROVENANCE_WIRE_KEY = "p" as const;

// Absent, legacy or out-of-vocabulary values default to `"hand-set"` (FR-009). Validation
// reuses TouchKeyProvenanceSchema so the vocabulary has one drift-guarded source.
function readProvenance(raw: unknown): TouchKeyProvenance {
  const parsed = TouchKeyProvenanceSchema.safeParse(raw);
  return parsed.success ? parsed.data : DEFAULT_TOUCH_PROVENANCE;
}

export function touchLayoutPath(keyboardId: string): string {
  return `source/${keyboardId}.keyman-touch-layout`;
}

function toNumber(value: WireNumber | undefined): number | undefined {
  if (value === undefined || value === "") return undefined;
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/**
 * Wire encoding to write for a numeric `sp`/`width`/`pad` field (#2216): the `*Wire` hint while
 * it still denotes `value`, otherwise the string form of `value`, so a stale hint is never trusted.
 */
export function resolveWireEncoding(
  wire: string | number | undefined,
  value: number,
): string | number {
  return wire !== undefined && toNumber(wire) === value ? wire : String(value);
}

// An unrecognized value stays absent (`undefined`) rather than silently becoming `false`.
function toBoolean(value: unknown): boolean | undefined {
  const text = typeof value === "string" ? value.trim().toLowerCase() : value;
  if (text === true || text === 1 || text === "true" || text === "1") return true;
  if (text === false || text === 0 || text === "false" || text === "0") return false;
  return undefined;
}

function nonEmptyString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

// `nextId` is called for the key before its sub-keys (sk, multitap, then flick directions).
function convertKey(raw: RawKey, nextId: () => string): TouchKeyIR {
  const key: TouchKeyIR = {
    nodeId: nextId(),
    id: raw.id ?? "",
    // Always materialised (FR-009/T028), so the no-clobber rule always has a tag to read.
    provenance: readProvenance(raw[PROVENANCE_WIRE_KEY]),
  };
  if (raw.text !== undefined) key.text = raw.text;
  if (raw.output !== undefined) key.output = raw.output;
  if (raw.nextlayer !== undefined) key.nextlayer = raw.nextlayer;
  // The wire `layer` feeds both the per-key modifier override and longpress preselect fields
  // of spec 063 FR-030 (`layer`, `default`) and the engine's free-text `layerAnnotation`.
  const layer = nonEmptyString(raw.layer);
  if (layer !== undefined) key.layerAnnotation = layer;
  // An empty hint renders nothing, so it is treated as absent.
  const hint = nonEmptyString(raw.hint);
  if (hint !== undefined) key.hint = hint;
  if (layer !== undefined) key.layer = layer;
  const preselect = toBoolean(raw.default);
  if (preselect !== undefined) key.default = preselect;

  for (const [field, wireField] of [
    ["sp", "spWire"],
    ["width", "widthWire"],
    ["pad", "padWire"],
  ] as const) {
    const wire = raw[field];
    const value = toNumber(wire);
    if (value === undefined || wire === undefined) continue;
    key[field] = value;
    // The source encoding, so the emitter does not turn a numeric `1` into `"1"`.
    key[wireField] = wire;
  }
  for (const field of ["font", "fontsize", "dk"] as const) {
    const value = nonEmptyString(raw[field]);
    if (value !== undefined) key[field] = value;
  }

  const convertAll = (subs: unknown): TouchKeyIR[] | undefined =>
    Array.isArray(subs) && subs.length > 0
      ? (subs as RawKey[]).map((sub) => convertKey(sub, nextId))
      : undefined;
  const sk = convertAll(raw.sk);
  if (sk) key.sk = sk;
  const multitap = convertAll(raw.multitap);
  if (multitap) key.multitap = multitap;
  if (raw.flick && typeof raw.flick === "object") {
    const flick: NonNullable<TouchKeyIR["flick"]> = {};
    for (const direction of FLICK_DIRECTIONS) {
      const sub = raw.flick[direction];
      if (sub && typeof sub === "object") flick[direction] = convertKey(sub, nextId);
    }
    key.flick = flick;
  }
  return key;
}

/**
 * Parses `.keyman-touch-layout` JSON. Platforms come out in the order desktop, tablet, phone;
 * node ids are minted `touchKey#<n>` from a per-call counter; `nodeIds` maps each main key's
 * and `sk` sub-key's address to its node.
 *
 * @throws SyntaxError if the input is not valid JSON.
 * @throws TypeError if the JSON structure is not an object.
 */
export function parseTouchLayoutString(json: string): TouchLayoutIR {
  const parsed = JSON.parse(json) as unknown;
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new TypeError("Touch layout JSON must be an object");
  }
  const layout = parsed as Record<string, RawPlatform>;
  let minted = 0;
  const nextId = (): string => `touchKey#${minted++}`;
  const nodeIds: Array<[string, IRNodeRef]> = [];
  const platforms: Platform[] = [];

  for (const platformId of PLATFORM_ORDER) {
    const platform = layout[platformId];
    if (!platform || !Array.isArray(platform.layer)) continue;
    const layers: Layer[] = [];
    for (const rawLayer of platform.layer) {
      const layerId = rawLayer.id ?? "default";
      // Occurrences are scoped to the layer and counted in row-major order.
      const occurrenceOf = createKeyOccurrenceCounter();
      const rows: Row[] = [];
      for (const rawRow of rawLayer.row ?? []) {
        const keys: TouchKeyIR[] = [];
        for (const rawKey of rawRow.key ?? []) {
          const key = convertKey(rawKey, nextId);
          keys.push(key);
          const occurrence = occurrenceOf(key.id);
          nodeIds.push([
            touchKeyAddress(platformId, layerId, key.id, occurrence),
            { kind: "touchKey", nodeId: key.nodeId },
          ]);
          for (const sub of key.sk ?? []) {
            nodeIds.push([
              touchSubKeyAddress(platformId, layerId, key.id, "sk", sub.id, occurrence),
              { kind: "touchKey", nodeId: sub.nodeId },
            ]);
          }
        }
        // The source row id is kept so the emitter writes it back.
        rows.push(typeof rawRow.id === "number" ? { id: rawRow.id, keys } : { keys });
      }
      layers.push({ id: layerId, rows });
    }

    // Platform display fields are preserved verbatim; `defaultHint` is not defaulted.
    const fontsize = nonEmptyString(platform.fontsize);
    const defaultHint = nonEmptyString(platform.defaultHint);
    platforms.push({
      id: platformId,
      ...(platform.font !== undefined ? { font: platform.font } : {}),
      ...(fontsize !== undefined ? { fontsize } : {}),
      ...(typeof platform.displayUnderlying === "boolean"
        ? { displayUnderlying: platform.displayUnderlying }
        : {}),
      ...(defaultHint !== undefined ? { defaultHint } : {}),
      layers,
    });
  }
  return { platforms, nodeIds };
}

/** Lenient VFS entry point: `undefined` when the keyboard's layout file is absent or unparseable. */
export function parseTouchLayoutFromVfs(
  fs: VirtualFS,
  keyboardId: string,
): TouchLayoutIR | undefined {
  const content = fs.get(touchLayoutPath(keyboardId))?.content;
  if (content === undefined) return undefined;
  try {
    return parseTouchLayoutString(
      typeof content === "string" ? content : new TextDecoder().decode(content),
    );
  } catch {
    return undefined;
  }
}
