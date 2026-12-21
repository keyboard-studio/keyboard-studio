// Address format `<platform>:<layerId>:<keyId>[#<n>]` plus `:sk:<subId>` / `:multitap:<subId>` /
// `:flick:<direction>` for a sub-entry. It is the composite key `parseTouchLayoutString` builds
// for `TouchLayoutIR.nodeIds` (spec §11 "JSON round-trip compatibility"), built from ids, never
// array positions.
//
// Why this module sits in contracts (spec 063 T114): `touch-key-diagnostics.ts`'s detectors
// need to build addresses and live in contracts by force (FR-040's one-implementation rule;
// Layer C cannot import engine). The engine's `pattern-apply/touchKeyAddress.ts` re-exports it.

/**
 * Which key with a given id an address means, counted row-major within its layer from 0.
 * `0` and `undefined` both give the bare address, so pre-occurrence addresses keep their meaning.
 */
export type TouchKeyOccurrence = number | undefined;

export function touchKeyAddress(
  platform: string,
  layerId: string,
  keyId: string,
  occurrence?: TouchKeyOccurrence,
): string {
  const suffix = occurrence === undefined || occurrence <= 0 ? "" : `#${occurrence}`;
  return `${platform}:${layerId}:${keyId}${suffix}`;
}

export function touchSubKeyAddress(
  platform: string,
  layerId: string,
  keyId: string,
  kind: "sk" | "multitap",
  subId: string,
  occurrence?: TouchKeyOccurrence,
): string {
  return `${touchKeyAddress(platform, layerId, keyId, occurrence)}:${kind}:${subId}`;
}

export function touchFlickAddress(
  platform: string,
  layerId: string,
  keyId: string,
  direction: string,
  occurrence?: TouchKeyOccurrence,
): string {
  return `${touchKeyAddress(platform, layerId, keyId, occurrence)}:flick:${direction}`;
}

/**
 * Per-layer occurrence counter: call once per key in row-major order; returns 0 for the first
 * key with an id, 1 for the next. Every address-building walker must count through this.
 */
export function createKeyOccurrenceCounter(): (keyId: string) => number {
  const counts: Record<string, number> = Object.create(null);
  return (keyId) => {
    const occurrence = counts[keyId] ?? 0;
    counts[keyId] = occurrence + 1;
    return occurrence;
  };
}

export interface TouchKeyAddressParts {
  platform: string;
  layerId: string;
  keyId: string;
  /** Absent when the address has no `#<n>` suffix, which means the first such key. */
  occurrence?: number;
  /** `id` is the sub-key id, or the direction for a flick. */
  sub?: { kind: "sk" | "multitap" | "flick"; id: string };
}

/**
 * Inverse of the builders; `undefined` (never a throw) for a malformed address. Key ids may
 * hold colons, so the parse anchors on the first two fields and on a trailing
 * `:<sk|multitap|flick>:<id>`; a key id ending in `#<n>` (no leading zero) reads as an occurrence.
 */
export function parseTouchKeyAddress(address: string): TouchKeyAddressParts | undefined {
  if (typeof address !== "string") return undefined;
  const [platform, layerId, ...rest] = address.split(":");
  if (!platform || !layerId) return undefined;

  const parts: TouchKeyAddressParts = { platform, layerId, keyId: "" };
  const subKind = rest.length >= 3 ? rest[rest.length - 2] : undefined;
  let sub: TouchKeyAddressParts["sub"];
  if (subKind === "sk" || subKind === "multitap" || subKind === "flick") {
    const id = rest[rest.length - 1];
    if (!id) return undefined;
    sub = { kind: subKind, id };
    rest.length -= 2;
  }
  parts.keyId = rest.join(":");
  if (parts.keyId === "") return undefined;

  // The occurrence qualifies the key, so it is read after the sub-entry suffix is removed.
  const numbered = /^(.+)#([1-9][0-9]*)$/.exec(parts.keyId);
  if (numbered) {
    parts.keyId = numbered[1] as string;
    parts.occurrence = Number(numbered[2]);
  }
  if (sub) parts.sub = sub;
  return parts;
}
