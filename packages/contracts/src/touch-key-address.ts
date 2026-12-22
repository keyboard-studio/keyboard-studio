// Address format `<platform>:<layerId>:<keyId>[#<n>]` plus `:sk:<subId>` / `:multitap:<subId>` /
// `:flick:<direction>` for a sub-entry. It is the composite key `parseTouchLayoutString` builds
// for `TouchLayoutIR.nodeIds` (spec §11 "JSON round-trip compatibility"), built from ids, never
// array positions. It addresses one node (main key, longpress sub-key, multitap entry, or flick
// direction) for the pre-existing-touch-method deletion overlay (`workingCopyStore.deletedTouchKeyIds`).
// It is NOT a new convention: this module only adds the `multitap`/`flick` suffix forms the
// nodeIds map does not need (nodeIds tracks sk only), and exports the builders so the enumeration
// and removal passes can never independently drift on the format.
//
// Stability: built from the platform id, layer id, and the ORIGINAL key/sub-key id of the
// pre-deletion layout, so it survives re-derivation across debounce cycles while the id is
// unchanged. A key whose id an earlier projection step already neutralized (e.g. the desktop-carve
// cascade's `T_carved_*` rewrite, `applyCarveKeycapRemovalsToVfs`) no longer matches its old
// address, so a stale `deletedTouchKeyIds` entry silently fails to resolve: the intended
// idempotent behaviour (a key already blanked is never double-processed or errored).
//
// Duplicate ids and the `#<n>` occurrence suffix: a real `.keyman-touch-layout` routinely repeats
// key ids within one layer (blank and spacer keys have nothing to name them: `sil_cameroon_azerty`
// spells `T_BLANK` twenty-five times in one tablet layer and `K_SHIFT` twice; every scaffolded
// layout does the same). Without an occurrence, selecting one blank selected all of them and
// edited the first, so a key past the first could not be put back into service. The suffix is
// written only for n >= 1:
//   - `phone:default:T_BLANK`    the first `T_BLANK` in the layer
//   - `phone:default:T_BLANK#3`  the fourth
// This is additive, deliberately: every address written before occurrences existed keeps its
// spelling and meaning (a bare address means "the first"), so persisted overlay operations and
// `deletedTouchKeyIds` entries resolve without migration. Stability under editing is the same
// bargain one level finer: inserting or removing another key with the SAME id earlier in the layer
// shifts later occurrences, just as renaming a key invalidates its address; both degrade to an
// ordinary unresolved-address orphan, which replay reports rather than throws.
//
// Residual parse ambiguity: a key id whose own text ends in `#` plus digits (`T_\S+` admits it)
// is pinned as parsing to an occurrence, as the `:sk:` ambiguity is pinned to a sub-entry; the
// addresses are equal strings, so no parser can separate them.
//
// Why this module sits in contracts (spec 063 T114): `touch-key-diagnostics.ts`'s detectors
// need to build addresses and live in contracts by force (FR-040's one-implementation rule;
// Layer C cannot import engine). The engine's `pattern-apply/touchKeyAddress.ts` re-exports it
// (a shim, so every engine and studio import site is unchanged); a third copy of the format was
// the alternative, and a second copy is a defect. Contracts is also the format's true origin:
// `parseTouchLayout.ts` builds the identical composite for `TouchLayoutIR.nodeIds`.

/**
 * Which key with a given id an address means, counted row-major within its layer from 0.
 * `0` and `undefined` both give the bare address, so pre-occurrence addresses keep their meaning.
 */
export type TouchKeyOccurrence = number | undefined;

/** `occurrence` disambiguates a key id that repeats within its layer; omit it (or pass 0) for the first, which yields the unsuffixed address. */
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
 * key with an id, 1 for the next. Every address-building walker must count through this rather
 * than keep its own tally (a dozen exist: the grid's view model, the diagnostics detectors, the
 * nodeIds index, the collateral scan, ...). An occurrence is only meaningful if all count it the
 * same way: a walker that counted per ROW, or skipped non-interactive keys, would hand out
 * addresses `resolveKeyAddress` could not find. Create a fresh counter per (platform, layer).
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
  /** Absent when the address has no `#<n>` suffix, which means the first such key, so a consumer that ignores this field behaves as it did before occurrences existed. */
  occurrence?: number;
  /** `id` is the sub-key id, or the direction for a flick. */
  sub?: { kind: "sk" | "multitap" | "flick"; id: string };
}

/**
 * Inverse of the builders; `undefined` (never a throw) for a malformed address: callers replaying
 * an operation log against a re-derived layout hit unresolvable input as a matter of course, and
 * an exception would turn a reportable orphan into a crash.
 *
 * Not a naive `split(":")`: key ids may hold colons (the `T_*` grammar accepts any non-whitespace
 * run), while platform and layer ids come from fixed vocabularies and never do. So the parse
 * anchors on the first two fields and on a trailing `:<sk|multitap|flick>:<id>` (recognized only
 * when the field two from the end is exactly one of those); everything between is the key id. A
 * key id ending in `:sk:<x>` is pinned as a sub-entry, matching what the builders produce for the
 * shorter id. A key id ending in `#<n>` (no leading zero; the builder never writes `#0`) reads as
 * an occurrence.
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

  // The occurrence qualifies the key, so it is read after the sub-entry suffix is removed:
  // `phone:default:T_BLANK#3:sk:U_00E1` is the fourth T_BLANK's longpress U_00E1.
  const numbered = /^(.+)#([1-9][0-9]*)$/.exec(parts.keyId);
  if (numbered) {
    parts.keyId = numbered[1] as string;
    parts.occurrence = Number(numbered[2]);
  }
  if (sub) parts.sub = sub;
  return parts;
}
