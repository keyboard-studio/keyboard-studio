// Canonical `.keyman-touch-layout` JSON parser, shared by the engine codec and keyboard-lint.
// It lives in `contracts` because Layer C (keyboard-lint) must not import the engine (spec §10).
// Single source of truth for the engine codec (round-trip, via parseTouchLayoutString) and keyboard-lint
// (via the VFS adapter parseTouchLayoutFromVfs).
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
  // Longpress preselect on a sub-key (spec 063 FR-030); a JSON boolean on the wire (unlike
  // `sp`/`width`/`pad`), but a "true"/"1" string is accepted defensively: the parser reads what
  // corpus files actually contain.
  default?: unknown;
  // Also read: `p`, the per-key provenance (spec-014 FR-008/-010; non-standard, absent/legacy
  // ⇒ `"hand-set"`), and the display fields `font`, `fontsize` (CSS-ish, e.g. ".6em") and `dk`, carried
  // opaquely as raw strings (#2083).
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
// it carries — is deliberately dropped (unlike the older lint parser, which mapped every raw.flick
// entry). Unreachable on valid corpus; it only affects malformed input, where dropping a bogus
// direction (incl. its check-18-5 reachability) is correct.
export const FLICK_DIRECTIONS = ["n", "s", "e", "w", "ne", "nw", "se", "sw"] as const;

// Provenance wire field (spec-014 US3 / T028, FR-008/-009/-010)
// Per-key touch provenance must survive the codec round-trip so the no-clobber re-propagation
// rule (US2) has a durable source. The Keyman touch-layout schema reserves no `"p"` property
// and kmc-kmn's `TouchLayoutFileReader.read()` passes unknown properties through, so writing it
// is non-breaking on the build path. Keyman Developer's IDE validates on load (KM04000), so the
// output projection strips `p`: it lives in the working copy only. An absent / legacy /
// out-of-vocabulary value defaults to `DEFAULT_TOUCH_PROVENANCE` (FR-009 — conservative, never
// auto-clobbered). The engine emitter imports this key so parse and emit share one wire key. This
// project's own `kmcmplib.wasm` oracle validates `.kmn` only and never reads touch-layout JSON; the
// reader's separate strict `validate()` (`additionalProperties: false`) would reject `"p"`, but the
// compiler build path never invokes it. A downloaded layout therefore reimports as `hand-set`.
export const PROVENANCE_WIRE_KEY = "p" as const;

// Absent, legacy or out-of-vocabulary values default to `"hand-set"` (FR-009). Validation
// reuses TouchKeyProvenanceSchema so the vocabulary has one drift-guarded source.
function readProvenance(raw: unknown): TouchKeyProvenance {
  const parsed = TouchKeyProvenanceSchema.safeParse(raw);
  return parsed.success ? parsed.data : DEFAULT_TOUCH_PROVENANCE;
}

/** VFS path of a keyboard's `.keyman-touch-layout`, shared so the string is not duplicated. */
export function touchLayoutPath(keyboardId: string): string {
  return `source/${keyboardId}.keyman-touch-layout`;
}

/** Coerces a wire numeric (string | number) to a finite number, or undefined. */
function toNumber(value: WireNumber | undefined): number | undefined {
  if (value === undefined || value === "") return undefined;
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/**
 * Wire encoding to write for a numeric `sp`/`width`/`pad` field (#2216): the `*Wire` hint while
 * it still denotes `value`, otherwise the string form of `value`, so a stale hint is never trusted.
 * The hint is a self-validating cache: emit correctness does not depend on every writer having
 * maintained it (mutators also delete it when they change the numeric, so the IR carries no stale pair).
 */
export function resolveWireEncoding(
  wire: string | number | undefined,
  value: number,
): string | number {
  return wire !== undefined && toNumber(wire) === value ? wire : String(value);
}

// `default` is a real JSON boolean on the wire, so the string/number arms are defensive only. An
// unrecognized value stays absent (`undefined`) rather than silently becoming `false` (no
// `Boolean(v)` fallback), so a preselect expressed in a form we do not read is a visible absence,
// not a quiet reversal.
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
  // The wire `layer` feeds both `layer` (the authoritative per-key modifier override, spec 063
  // FR-030) and `layerAnnotation` (the engine's free-text surface). It is load-bearing beyond
  // display: it makes a duplicate key id within one layer two distinct keys rather than a collision.
  const layer = nonEmptyString(raw.layer);
  if (layer !== undefined) key.layerAnnotation = layer;
  // An empty hint renders nothing at runtime, so `""` and unset are indistinguishable and it is
  // treated as absent (the old lint parser kept `""`; no Layer C check reads `hint`).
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
      // One counter per layer, advanced in row-major order: the scope and order an address's
      // occurrence is defined in. Without it a layer with twenty-five `T_BLANK`s collapsed to one
      // address and left twenty-four node references unreachable.
      const occurrenceOf = createKeyOccurrenceCounter();
      const rows: Row[] = [];
      for (const rawRow of rawLayer.row ?? []) {
        const keys: TouchKeyIR[] = [];
        for (const rawKey of rawRow.key ?? []) {
          const key = convertKey(rawKey, nextId);
          keys.push(key);
          const occurrence = occurrenceOf(key.id);
          // Built by the shared builders (touch-key-address.ts), not re-interpolated: `nodeIds` and
          // every `touchKeyAddress` caller must agree byte-for-byte or an overlay operation resolves
          // against a node the index cannot find.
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
        // The source row id is kept so the emitter writes it back instead of regenerating `rowIdx + 1`
        // (#2083); absent on synthesized layouts.
        rows.push(typeof rawRow.id === "number" ? { id: rawRow.id, keys } : { keys });
      }
      layers.push({ id: layerId, rows });
    }

    // Platform display fields (#2083) are preserved verbatim; `defaultHint` is not defaulted, so the
    // emitter writes back only what the source stated.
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

/**
 * Lenient VFS entry point used by keyboard-lint, which must not throw on malformed corpus files:
 * `undefined` when the keyboard's layout file is absent or unparseable.
 */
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
