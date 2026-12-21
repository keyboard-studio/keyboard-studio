// touch-key-diagnostics — the `TouchKeyFinding` / `TouchKeyFix` shape and the detectors of the
// edit-time touch-key diagnostics (spec 063 T113; FR-040, FR-041, FR-044; data-model.md §10 of
// specs/063-touch-key-editor).
//
// Why contracts and not engine: FR-040's operative clause is that "edit-time diagnostics and
// their Layer C siblings MUST share one underlying implementation … so the two cannot drift
// apart". Layer C (`@keymanapp/keyboard-lint`) may not import engine (`lint-not-to-engine`) and
// contracts may not import any workspace package (`contracts-is-the-dependency-root`), so the
// shape and, from T114, the detectors live here, as `touch-key-rule-join.ts` does. Engine's
// `pattern-apply/touchKeyDiagnostics.ts` (T113) re-exports every symbol and keeps the one
// detector that reads the engine-owned `KeyEditOverlay`, `findMixedSuppressRemove`.
//
// No English prose crosses this boundary (FR-044 / FR-051): every `TouchKeyFinding.fields`
// value is structured data, and the studio composes and localizes the copy; a `message:` string
// in this file is a defect. Layer C's `LintFinding` does carry prose, being a terminal report:
// Layer C is a formatter over these detectors (T114), not a second detector.
//
// Codes: FR-040 names ten upstream/net-new checks. Nine are findings; the tenth, `0x05A`
// (`ERROR_TouchLayoutInvalidIdentifier`), is a validity concern that FR-040 routes to edit-time
// rejection (FR-045, T118) for author input and to Layer A′ import-fidelity
// (`layer-a-prime.ts`, T043) for imported content. Nothing here emits it.
//
// code | upstream | detector's original home
// TOUCH_KEY_NO_RULE | WARN_TouchLayoutCustomKeyNotDefined 0x092 | Layer C KM_LINT_TOUCH_KEY_NO_RULE (T034)
// TOUCH_KEY_MISSING_LAYER | WARN_TouchLayoutMissingLayer 0x091 | Layer C KM_WARN_TOUCH_MISSING_LAYER (T036)
// TOUCH_KEY_UNIDENTIFIED | WARN_TouchLayoutUnidentifiedKey 0x099 | net-new at T114
// TOUCH_KEY_MISSING_REQUIRED_KEYS | WARN_TouchLayoutMissingRequiredKeys 0x093 | Layer C KM_WARN_TOUCH_MISSING_REQUIRED_KEY (T039)
// TOUCH_KEY_SPECIAL_LABEL_ON_NORMAL | WARN_TouchLayoutSpecialLabelOnNormalKey 0x0A9 | net-new at T114
// TOUCH_KEY_DUPLICATE_ID | none | Layer C KM_WARN_TOUCH_DUPLICATE_KEY_ID (T035)
// TOUCH_KEY_RULE_ORPHAN | none | Layer C KM_LINT_TOUCH_RULE_ORPHAN (T037)
// TOUCH_KEY_LAYER_SWITCH_ACTIVE_MISMATCH | none (FR-029d) | engine touchKeyDiagnostics.ts (T102)
// TOUCH_KEY_HALF_DONE_SUPPRESSION | none (FR-029c) | engine touchKeyDiagnostics.ts (T101)
//
// Riders, not part of FR-040's nine (SC-007's count does not include them):
// - TOUCH_KEY_ID_CASE — the spec's Edge Cases require the latent case asymmetry be reported
//   ("Join case-insensitively; report the mismatch as a hint"); Layer C's
//   `KM_HINT_TOUCH_KEY_ID_CASE` (T038).
// - TOUCH_KEY_MIXED_SUPPRESS_REMOVE — FR-029h / US4 AS8, shipped in Phase 8 (T103); its
//   detector stays in engine because it reads the overlay, not a layout.
// - TOUCH_KEY_ROW_CROWDED — spec 065 FR-014, the edit-time face of Layer C's check 18.3. What
//   spec 065 adds is the edit-time report and one shared threshold table (`row-metrics.ts`).
//
// Severity: data-model.md §10 names three values and no detector emits "error", on purpose.
// Keyman Developer's touch-layout validator has exactly one error (0x05A), which FR-040 routes
// away from the finding path, and keyboard-lint ships no error-severity check: the join
// contract's §5 states "every code in the table stays warning-or-hint". The value stays in the
// union because the studio's rendering already handles it; a future error needs that sign-off,
// not a type change.

import type { KeyboardIR, TouchKeyIR, TouchLayoutIR } from "./keyboard-ir";
import {
  hasAnyBinding,
  isCustomTouchKeyId,
  isJoinableKeyId,
  normalizeTouchKeyId,
  type TouchKeyRuleIndex,
} from "./touch-key-rule-join";
import { resolveTouchProduction, touchKeyStateFromLayerId } from "./touchProduction";
import { collectReachableTouchKeyIds, collectTouchRuleOrphans } from "./ir/reachableProducedSet";
import { decodeUnicodeKeyId, isDeadkeyStyledKeyClass, isSpacerKeyClass } from "./touch-coverage";
import { createKeyOccurrenceCounter, touchKeyAddress } from "./touch-key-address";
import { computeRowMetrics } from "./row-metrics";
import { touchSubKeys } from "./touch-layer-walk";

export type TouchKeyFindingSeverity = "error" | "warning" | "hint";

// Adding a code is a commitment: T115/T116 require a fix descriptor and a localized copy entry
// for every member, and `findingCopy.ts` is exhaustive over this union.
export type TouchKeyFindingCode =
  // The nine FR-040 findings.
  // 0x092: a custom (`T_`) key with no rule of any role.
  | "TOUCH_KEY_NO_RULE"
  // 0x091: a `nextlayer` naming a layer the platform does not declare.
  | "TOUCH_KEY_MISSING_LAYER"
  // 0x099: a key id the compiler cannot resolve — empty, or outside `K_`/`T_`/`U_`.
  | "TOUCH_KEY_UNIDENTIFIED"
  // 0x093: a layer missing one of upstream's `CRequiredKeys`.
  | "TOUCH_KEY_MISSING_REQUIRED_KEYS"
  // 0x0A9: a `*…*` frame label on a key that is not a frame key.
  | "TOUCH_KEY_SPECIAL_LABEL_ON_NORMAL"
  | "TOUCH_KEY_DUPLICATE_ID"
  | "TOUCH_KEY_RULE_ORPHAN"
  // FR-029d: a layer-switch key whose `sp` disagrees with the active/inactive rule.
  | "TOUCH_KEY_LAYER_SWITCH_ACTIVE_MISMATCH"
  // FR-029c: the compound suppress action applied to only one of its two halves.
  | "TOUCH_KEY_HALF_DONE_SUPPRESSION"
  // Riders, not part of FR-040's nine.
  // Edge Cases: layout and rule spell one id with different case. A hint; nothing is broken.
  | "TOUCH_KEY_ID_CASE"
  // FR-029h / US4 AS8: one layer's committed edits mix `suppress` and `remove`.
  | "TOUCH_KEY_MIXED_SUPPRESS_REMOVE"
  // Spec 065 FR-014: a row with more interactive keys than its platform's maximum. Its Layer C
  // sibling (`KM_WARN_TOUCH_KEYS_PER_ROW`, check 18.3) reads the same table (`row-metrics.ts`).
  // Non-blocking: FR-014's operative clause is that exceeding the maximum "MUST NOT be prevented".
  | "TOUCH_KEY_ROW_CROWDED"
  // Spec 065 FR-036: a keycap not recognisably related to what the key types. A hint, never
  // blocking: the five gating conditions (FR-036, contract §3.1) keep it quiet, and an author
  // who set the keycap themselves (`keycapAuthored`) is never asked.
  | "TOUCH_KEY_KEYCAP_MISMATCH";

/**
 * What `TouchKeyFinding.address` names. "layer": no one existing key (a missing required key, a
 * crowded row); "rule": a `.kmn` rule. The studio renders both in the grid's layer strip (T117).
 */
export type TouchKeyFindingScope = "key" | "layer" | "rule";

// US5 AS1's first offer for a dead `T_` key; the author chooses the output.
export interface AddRuleFix {
  readonly kind: "addRule";
  readonly address: string;
  readonly keyId: string;
}

// US5 AS1's second offer: rename to a self-outputting `U_<HEX>` id.
/** `toId` is present only when the current id already encodes the codepoint (`T_0301`). */
export interface ConvertToUnicodeIdFix {
  readonly kind: "convertToUnicodeId";
  readonly address: string;
  readonly keyId: string;
  readonly toId?: string;
}

// Without `toId` the author must choose; the fix is still concrete in FR-041's sense.
/** `toId` is present when the detector found one unambiguous target. */
export interface RenameKeyFix {
  readonly kind: "renameKey";
  readonly address: string;
  readonly toId?: string;
}

// US5 AS2's first offer.
/** `candidates` are the platform's declared layer ids. */
export interface RepointNextlayerFix {
  readonly kind: "repointNextlayer";
  readonly address: string;
  readonly from: string;
  readonly candidates: readonly string[];
}

// US5 AS2's second offer.
export interface RemoveNextlayerFix {
  readonly kind: "removeNextlayer";
  readonly address: string;
}

/** 0x093. `address` is where the first missing key would go; `keyIds` lists all of them. */
export interface AddRequiredKeysFix {
  readonly kind: "addRequiredKeys";
  readonly address: string;
  readonly platform: string;
  readonly layerId: string;
  readonly keyIds: readonly string[];
}

export interface ClearSpecialLabelFix {
  readonly kind: "clearSpecialLabel";
  readonly address: string;
  readonly text: string;
}

/** Makes the key a frame key (`sp: 1`). */
export interface MarkAsFrameKeyFix {
  readonly kind: "markAsFrameKey";
  readonly address: string;
}

/** Sets both `sp` and the paired sentinel id in one op. */
export interface CompleteSuppressionFix {
  readonly kind: "completeSuppression";
  readonly address: string;
  readonly spClass: 9 | 10;
  readonly sentinelId: string;
}

export interface SetLayerSwitchSpFix {
  readonly kind: "setSp";
  readonly address: string;
  readonly sp: 1 | 2;
}

// The fix of last resort, where no single mutation is right: a mixed suppress/remove layer
// (FR-029f offers three legitimate outcomes) or a duplicate id. FR-041 asks only that a fix be
// concrete, not that it be a data mutation.
export interface ReviewKeyFix {
  readonly kind: "reviewKey";
  readonly address: string;
}

// Spec 065 FR-014. A descriptor: which `overBy` keys to drop is the author's choice.
export interface TrimRowFix {
  readonly kind: "trimRow";
  readonly address: string;
  readonly rowIndex: number;
  readonly overBy: number;
}

// Spec 065 FR-036, FR-037. A concrete mutation; applying it does not set `keycapAuthored`.
export interface SetKeycapFix {
  readonly kind: "setKeycap";
  readonly address: string;
  readonly proposed: string;
}

export type TouchKeyFix =
  | SetKeycapFix
  | AddRuleFix
  | ConvertToUnicodeIdFix
  | RenameKeyFix
  | RepointNextlayerFix
  | RemoveNextlayerFix
  | AddRequiredKeysFix
  | ClearSpecialLabelFix
  | MarkAsFrameKeyFix
  | CompleteSuppressionFix
  | SetLayerSwitchSpFix
  | TrimRowFix
  | ReviewKeyFix;

// `fields` is structured data only (FR-044/FR-051); `fixes` always has at least one entry
// (FR-041), and `findingCopy.ts` (T116) has a localized label for every fix kind.
export interface TouchKeyFinding {
  readonly code: TouchKeyFindingCode;
  readonly severity: TouchKeyFindingSeverity;
  /**
   * `touchKeyAddress(platform, layerId, keyId)` form. For a missing required key it is the
   * address that key would have; for scope "rule" it is the rule's own struck-key id.
   */
  readonly address: string;
  /** Absent means "key". */
  readonly scope?: TouchKeyFindingScope;
  readonly fields: Readonly<Record<string, unknown>>;
  readonly fixes: readonly TouchKeyFix[];
}

export function touchKeyFindingScope(finding: TouchKeyFinding): TouchKeyFindingScope {
  return finding.scope ?? "key";
}

// The detectors (spec 063 T114). One implementation per code, called by edit-time (through
// engine's re-export, T115-T117) and by Layer C, whose `check-18-*` modules format prose from a
// finding's `fields`. Every detector is a pure join over parsed inputs: no I/O, no timer, no
// throw (FR-042 / Decision D3). The exemptions, the per-code dedup granularity and the
// opaque-fragment severity downgrade are calibrated against the corpus (T041/T042).

// Ids of a deliberately inert key; a sentinel is not a dead key (join contract §5.1).
export const TOUCH_SENTINEL_KEY_IDS = ["T_BLANK", "T_SPACER", "T_NUL"] as const;

/**
 * Id prefixes never expected to carry a rule: Keyman Developer's auto-mint (`T_NEW_`) and our
 * neutralization prefixes. Compared against an upper-cased id.
 */
export const TOUCH_RULELESS_ID_PREFIXES = [
  "T_NEW_",
  "T_REMOVED_",
  "T_CARVED_",
  "T_TOUCHDEL_",
] as const;

/** Case-insensitive. */
export function isRulelessByConvention(keyId: string): boolean {
  const id = keyId.toUpperCase();
  return isSentinelId(id) || TOUCH_RULELESS_ID_PREFIXES.some((prefix) => id.startsWith(prefix));
}

/** Any `*`-prefixed label: looser than SPECIAL_LABEL_PATTERN, as an exemption should over-match. */
export function isFrameKeyLabel(text: string | undefined): boolean {
  return text?.startsWith("*") === true;
}

/** KeymanWeb's `ActiveRow.SPECIAL_LABEL`, unanchored as upstream is. */
export const SPECIAL_LABEL_PATTERN = /\*\w+\*/;

type TouchPlatform = TouchLayoutIR["platforms"][number];
type TouchLayer = TouchPlatform["layers"][number];
type TouchRow = TouchLayer["rows"][number];

export interface TouchKeyContext {
  platform: TouchPlatform;
  layer: TouchLayer;
  row: TouchRow;
  rowIndex: number;
  key: TouchKeyIR;
  keyIndex: number;
  /**
   * Which key with this id, row-major within the layer from 0 (`touchKeyAddress`'s fourth
   * argument). Fixes mutate the key at their address, so every detector passes it.
   */
  occurrence: number;
}

type DeepTouchKeyContext = TouchKeyContext & { path: readonly TouchKeyIR[] };

function walkLayerKeys(
  platform: TouchPlatform,
  layer: TouchLayer,
  cb: (ctx: TouchKeyContext) => void,
): void {
  const nextOccurrence = createKeyOccurrenceCounter();
  layer.rows.forEach((row, rowIndex) => {
    row.keys.forEach((key, keyIndex) => {
      cb({ platform, layer, row, rowIndex, key, keyIndex, occurrence: nextOccurrence(key.id) });
    });
  });
}

// Each key, then its sub-keys depth-first (sk, multitap, flick), before the next main key.
function descending(cb: (ctx: DeepTouchKeyContext) => void): (ctx: TouchKeyContext) => void {
  return (ctx) => {
    const visit = (key: TouchKeyIR, path: readonly TouchKeyIR[]): void => {
      cb({ ...ctx, key, path });
      for (const sub of touchSubKeys(key)) visit(sub, [...path, key]);
    };
    visit(ctx.key, []);
  };
}

/** Main keys only, in platform → layer → row → key order. */
export function walkTouchKeys(layout: TouchLayoutIR, cb: (ctx: TouchKeyContext) => void): void {
  for (const platform of layout.platforms) {
    for (const layer of platform.layers) walkLayerKeys(platform, layer, cb);
  }
}

/**
 * Also visits sub-keys, whose `rowIndex`, `keyIndex` and `occurrence` are their main key's;
 * `path` is the ancestor chain, outermost first.
 */
export function walkTouchKeysDeep(
  layout: TouchLayoutIR,
  cb: (ctx: DeepTouchKeyContext) => void,
): void {
  walkTouchKeys(layout, descending(cb));
}

/**
 * The main key a finding anchors to: a sub-key has no grid cell, so its finding sits on the
 * parent's, with its own id in `fields.keyId` and the parent's in `fields.subKeyOf`.
 */
export function mainKeyOf(key: TouchKeyIR, path: readonly TouchKeyIR[]): TouchKeyIR {
  return path[0] ?? key;
}

function anchorAddress(ctx: TouchKeyContext, path: readonly TouchKeyIR[] = []): string {
  const { platform, layer, key, occurrence } = ctx;
  return touchKeyAddress(platform.id, layer.id, mainKeyOf(key, path).id, occurrence);
}

function placeFields({ key, platform, layer }: TouchKeyContext) {
  return { keyId: key.id, platform: platform.id, layerId: layer.id };
}

function subKeyField(path: readonly TouchKeyIR[]): { subKeyOf?: string } {
  return path[0] ? { subKeyOf: path[0].id } : {};
}

// `sp` absent, 0 (character) or 8 (deadkey-styled, interactive): the classes for which a
// missing or neutralized rule is a defect (0x092 parity). One definition, per FR-040.
export function isProducingKeyClass(sp: number | undefined): boolean {
  return sp === undefined || sp === 0 || isDeadkeyStyledKeyClass(sp);
}

// Exact match, the convention of `checkReservedKeyId` and `applySuppressSemantics`.
function isSentinelId(id: string): boolean {
  return (TOUCH_SENTINEL_KEY_IDS as readonly string[]).includes(id);
}

export interface TouchKeyDiagnosticInputs {
  readonly ir: KeyboardIR;
  /** The effective (overlay-folded) touch layout. */
  readonly layout: TouchLayoutIR;
  readonly ruleIndex: TouchKeyRuleIndex;
}

// TOUCH_KEY_NO_RULE — 0x092. A `T_XXXX` key produces only through a `.kmn` rule keyed on it.
// The exemptions are those of `checkTouchKeyNoRule` (T034), each with its own test (T041).
// Severity is "hint" whenever the IR holds an opaque fragment, which can hold a rule for any
// key. One finding per normalized id, anchored on its first candidate occurrence.
//
// Spec 104 (T006): the test is the production resolver's, per state. The per-occurrence gates
// define the producing class (data-model §1); the id is dead only when every state it is
// exercised in resolves `source === "none"` with empty `ruleRefs`. The `ruleRefs` conjunct is
// where FR-023 arbitrates: contracts §1 lists guard / suppression / transition bindings as
// non-producing, but FR-009/FR-023 define this finding's population as "a producing T_ key
// with no rule", and the spec wins where the two differ. A key with only such bindings is
// wired, not dead, under either reading of §1. What the resolver changes is state-awareness:
// a rule bound only under a modifier state the key's layers never exercise is not wiring.
export function findDeadTouchKeys(inputs: TouchKeyDiagnosticInputs): readonly TouchKeyFinding[] {
  const { ir, layout, ruleIndex } = inputs;
  const hasOpaque = ir.raw.length > 0;
  const candidates = new Map<string, DeepTouchKeyContext[]>();

  walkTouchKeysDeep(layout, (ctx) => {
    const { id, sp, text } = ctx.key;
    // `nextlayer` does not exempt a key. FR-006 classifies by role set: a producing key that
    // also navigates is still a producer, and the corpus idiom is the post-output layer return
    // (`T_0031` with `nextlayer: "default"`, spec 104's dead-key repair fixture, FR-028). The
    // blanket exemption from spec 058 hid exactly those dead producers.
    if (
      !isCustomTouchKeyId(id) ||
      !isProducingKeyClass(sp) ||
      isFrameKeyLabel(text) ||
      isRulelessByConvention(id)
    ) {
      return;
    }
    const normalized = normalizeTouchKeyId(id);
    const group = candidates.get(normalized);
    if (group) group.push(ctx);
    else candidates.set(normalized, [ctx]);
  });

  const findings: TouchKeyFinding[] = [];
  for (const group of candidates.values()) {
    // The test (spec 104). A `U_` id resolves to `u-decode`, so it never reads as dead.
    const live = group.some(({ key, layer }) => {
      const record = resolveTouchProduction(
        { ir, ruleIndex },
        key,
        touchKeyStateFromLayerId(layer.id),
      );
      return record.source !== "none" || record.ruleRefs.length > 0;
    });
    const first = group[0];
    if (live || !first) continue;

    const keyId = first.key.id;
    const address = anchorAddress(first, first.path);
    const toId = unicodeIdFor(keyId);
    findings.push({
      code: "TOUCH_KEY_NO_RULE",
      severity: hasOpaque ? "hint" : "warning",
      address,
      fields: { ...placeFields(first), hasOpaque, ...subKeyField(first.path) },
      fixes: [
        { kind: "addRule", address, keyId },
        { kind: "convertToUnicodeId", address, keyId, ...(toId === undefined ? {} : { toId }) },
      ],
    });
  }
  return findings;
}

/** `T_0301` → `U_0301`; undefined unless the `T_` body is already a valid `U_` body. */
function unicodeIdFor(keyId: string): string | undefined {
  const id = normalizeTouchKeyId(keyId);
  const candidate = `U_${id.slice(2)}`;
  return id.startsWith("T_") && decodeUnicodeKeyId(candidate) !== undefined ? candidate : undefined;
}

/**
 * TOUCH_KEY_RULE_ORPHAN — a rule keyed on a touch key id no reachable key carries. One finding
 * per orphaned id (a guard and its producing rule are one defect), scope "rule". For an absent
 * id the near-miss layout key is named, and `renameKey` carries that key's real address.
 */
export function findTouchRuleOrphans(inputs: TouchKeyDiagnosticInputs): readonly TouchKeyFinding[] {
  const { ir, layout, ruleIndex } = inputs;
  const orphans = collectTouchRuleOrphans(ir, ruleIndex);
  if (orphans.length === 0) return [];

  const { allIds } = collectReachableTouchKeyIds(layout);
  const reported = new Set<string>();
  const findings: TouchKeyFinding[] = [];

  for (const { binding, reason } of orphans) {
    const address = binding.keyIdAsWritten;
    const normalized = normalizeTouchKeyId(address);
    if (reported.has(normalized)) continue;
    reported.add(normalized);

    // Prefix swap only (`U_03B1` for a rule on `T_03B1`): the one near-miss with an explainable
    // cause, since a `U_` key self-outputs before any rule can run against it.
    const nearMissId =
      reason === "absent"
        ? ["U_", "T_", "K_"]
            .filter((prefix) => !normalized.startsWith(prefix))
            .map((prefix) => prefix + normalized.slice(2))
            .find((id) => allIds.has(id))
        : undefined;
    const nearMissAt = nearMissId === undefined ? undefined : firstAddressOfId(layout, nearMissId);

    findings.push({
      code: "TOUCH_KEY_RULE_ORPHAN",
      severity: "warning",
      address,
      scope: "rule",
      fields: {
        keyIdAsWritten: address,
        reason,
        ...(nearMissId === undefined
          ? {}
          : { nearMissId, nearMissSelfOutputs: nearMissId.startsWith("U_") }),
      },
      fixes: [
        nearMissAt === undefined
          ? { kind: "reviewKey", address }
          : { kind: "renameKey", address: nearMissAt, toId: address },
      ],
    });
  }
  return findings;
}

/** Bare (occurrence-less) address of the first main key with this normalized id. */
function firstAddressOfId(layout: TouchLayoutIR, normalizedId: string): string | undefined {
  let found: string | undefined;
  walkTouchKeys(layout, ({ platform, layer, key }) => {
    if (found === undefined && normalizeTouchKeyId(key.id) === normalizedId) {
      found = touchKeyAddress(platform.id, layer.id, key.id);
    }
  });
  return found;
}

/**
 * TOUCH_KEY_ID_CASE — `kmcmplib` interns key names case-insensitively and Keyman Developer's
 * validator does not, so nothing is broken: a hint. One finding per normalized id, listing
 * every differing rule spelling.
 */
export function findTouchKeyIdCaseMismatches(inputs: {
  readonly layout: TouchLayoutIR;
  readonly ruleIndex: TouchKeyRuleIndex;
}): readonly TouchKeyFinding[] {
  const reported = new Set<string>();
  const findings: TouchKeyFinding[] = [];

  walkTouchKeysDeep(inputs.layout, (ctx) => {
    const keyId = ctx.key.id;
    const normalized = normalizeTouchKeyId(keyId);
    if (keyId.length === 0 || reported.has(normalized)) return;
    const ruleSpellings = (inputs.ruleIndex.spellings.get(normalized) ?? []).filter(
      (spelling) => spelling !== keyId,
    );
    const toId = ruleSpellings[0];
    if (toId === undefined) return;

    reported.add(normalized);
    const address = anchorAddress(ctx, ctx.path);
    findings.push({
      code: "TOUCH_KEY_ID_CASE",
      severity: "hint",
      address,
      fields: { keyId, ruleSpellings },
      // Only the layout side is a key edit the overlay can express.
      fixes: [{ kind: "renameKey", address, toId }],
    });
  });
  return findings;
}

// TOUCH_KEY_DUPLICATE_ID — two main keys with one id within one (platform, layer). Reported on
// the second copy only, and addressed to that copy. Exempt: sentinel and reserved ids, blank
// and spacer classes, and keys told apart by a per-key `layer` override, which emit under
// different modifier states (~13,900 corpus findings without that exemption, ~1,170 with it;
// it needed the §18 contract change that added `TouchKeyIR.layer`).
export function findDuplicateTouchKeyIds(layout: TouchLayoutIR): readonly TouchKeyFinding[] {
  const findings: TouchKeyFinding[] = [];
  for (const platform of layout.platforms) {
    for (const layer of platform.layers) {
      const seen = new Map<string, number>();
      walkLayerKeys(platform, layer, (ctx) => {
        const { id, sp, layer: layerOverride } = ctx.key;
        if (id.length === 0 || isRulelessByConvention(id) || isSpacerKeyClass(sp)) return;
        // An escape, because a raw NUL byte makes git treat this file as binary.
        const bucket = `${normalizeTouchKeyId(id)}\u0000${layerOverride ?? ""}`;
        const count = (seen.get(bucket) ?? 0) + 1;
        seen.set(bucket, count);
        if (count !== 2) return;

        const address = anchorAddress(ctx);
        findings.push({
          code: "TOUCH_KEY_DUPLICATE_ID",
          severity: "warning",
          address,
          fields: {
            ...placeFields(ctx),
            ...(layerOverride === undefined ? {} : { layerOverride }),
          },
          fixes: [
            { kind: "renameKey", address },
            { kind: "reviewKey", address },
          ],
        });
      });
    }
  }
  return findings;
}

/**
 * Upstream `CRequiredKeys` (kmc-kmn's `kmw-compiler/constants.ts`), required of every layer of
 * every platform; the set does not vary by platform or layer.
 */
export const REQUIRED_TOUCH_KEY_IDS = ["K_LOPT", "K_BKSP", "K_ENTER"] as const;

/**
 * TOUCH_KEY_MISSING_REQUIRED_KEYS — 0x093. A required key provided as a sub-key counts, as it
 * does upstream. One finding per layer listing all its missing keys, scope "layer".
 */
export function findMissingRequiredTouchKeys(layout: TouchLayoutIR): readonly TouchKeyFinding[] {
  const findings: TouchKeyFinding[] = [];
  for (const platform of layout.platforms) {
    for (const layer of platform.layers) {
      const present = new Set<string>();
      walkLayerKeys(
        platform,
        layer,
        descending(({ key }) => present.add(normalizeTouchKeyId(key.id))),
      );
      const missing = REQUIRED_TOUCH_KEY_IDS.filter((id) => !present.has(id));
      const firstMissing = missing[0];
      if (firstMissing === undefined) continue;

      const place = { platform: platform.id, layerId: layer.id };
      const address = touchKeyAddress(platform.id, layer.id, firstMissing);
      findings.push({
        code: "TOUCH_KEY_MISSING_REQUIRED_KEYS",
        severity: "warning",
        address,
        scope: "layer",
        fields: { ...place, missingKeyIds: missing, requiredKeyIds: REQUIRED_TOUCH_KEY_IDS },
        fixes: [{ kind: "addRequiredKeys", address, ...place, keyIds: missing }],
      });
    }
  }
  return findings;
}

// TOUCH_KEY_MISSING_LAYER — 0x091: a `nextlayer` naming a layer its own platform does not
// declare. One finding per (layer, missing target), anchored on the first key carrying it.
// Stays a warning, as upstream's is; escalation belongs in edit-time rejection (T118), which
// refuses a mutation instead of emitting a finding.
export function findMissingTouchLayers(layout: TouchLayoutIR): readonly TouchKeyFinding[] {
  const findings: TouchKeyFinding[] = [];
  for (const platform of layout.platforms) {
    const declared = platform.layers.map((layer) => layer.id);
    const reported = new Set<string>();
    const report = (ctx: DeepTouchKeyContext): void => {
      const target = ctx.key.nextlayer;
      const bucket = `${ctx.layer.id}\u0000${target}`;
      if (!target || declared.includes(target) || reported.has(bucket)) return;
      reported.add(bucket);

      const address = anchorAddress(ctx, ctx.path);
      findings.push({
        code: "TOUCH_KEY_MISSING_LAYER",
        severity: "warning",
        address,
        fields: {
          platform: platform.id,
          layerId: ctx.layer.id,
          target,
          declaredLayerIds: declared,
        },
        fixes: [
          { kind: "repointNextlayer", address, from: target, candidates: declared },
          { kind: "removeNextlayer", address },
        ],
      });
    };
    for (const layer of platform.layers) walkLayerKeys(platform, layer, descending(report));
  }
  return findings;
}

/**
 * TOUCH_KEY_UNIDENTIFIED — 0x099: a key id that is empty or outside `K_`/`T_`/`U_`. Narrower
 * than upstream, which also checks a `K_` id against a virtual-key name table contracts lacks.
 * Blank and spacer keys are exempt. Deduped per (platform, layer, main key id, id).
 */
export function findUnidentifiedTouchKeys(layout: TouchLayoutIR): readonly TouchKeyFinding[] {
  const reported = new Set<string>();
  const findings: TouchKeyFinding[] = [];

  walkTouchKeysDeep(layout, (ctx) => {
    const { key, path } = ctx;
    if (isSpacerKeyClass(key.sp) || (key.id.length > 0 && isJoinableKeyId(key.id))) return;
    const place = placeFields(ctx);
    const bucket = [place.platform, place.layerId, mainKeyOf(key, path).id, key.id].join("\u0000");
    if (reported.has(bucket)) return;
    reported.add(bucket);

    const address = anchorAddress(ctx, path);
    findings.push({
      code: "TOUCH_KEY_UNIDENTIFIED",
      severity: "warning",
      address,
      fields: { ...place, empty: key.id.length === 0, ...subKeyField(path) },
      fixes: [{ kind: "renameKey", address }],
    });
  });
  return findings;
}

/**
 * TOUCH_KEY_SPECIAL_LABEL_ON_NORMAL — 0x0A9: a `*…*` label on a key that is neither a frame key
 * (`sp` 1 or 2) nor blank/spacer. Keyman draws such a label from its string table, not literally.
 */
export function findSpecialLabelOnNormalKeys(layout: TouchLayoutIR): readonly TouchKeyFinding[] {
  const findings: TouchKeyFinding[] = [];

  walkTouchKeysDeep(layout, (ctx) => {
    const { text, sp } = ctx.key;
    if (text === undefined || !SPECIAL_LABEL_PATTERN.test(text)) return;
    if (sp === 1 || sp === 2 || isSpacerKeyClass(sp)) return;

    const address = anchorAddress(ctx, ctx.path);
    findings.push({
      code: "TOUCH_KEY_SPECIAL_LABEL_ON_NORMAL",
      severity: "warning",
      address,
      fields: { ...placeFields(ctx), text, sp, ...subKeyField(ctx.path) },
      fixes: [
        { kind: "clearSpecialLabel", address, text },
        { kind: "markAsFrameKey", address },
      ],
    });
  });
  return findings;
}

// TOUCH_KEY_HALF_DONE_SUPPRESSION — FR-029c / FR-029e (moved from engine, T101). The compound
// suppress action (join contract §3, FR-029b) applied to one half only:
// - "stillLive": `sp` is 9/10 but the id is no reserved sentinel and still has a `.kmn`
//   binding of any role.
// - "invisibleDead": `sp` is a producing class but the id is already a reserved sentinel.
// The negative case is the point (FR-029e): a well-formed suppression, non-interactive `sp`
// with a sentinel id, triggers neither branch; it is the idiom the join contract's §5.1
// dead-key exemptions exist for.
// "invisibleDead" rests on an absence of rules, so it downgrades to "hint" under opaque
// fragments as the dead-key finding does; "stillLive" found a binding, which fragments cannot
// invalidate, and stays a warning. Main keys only: suppression cannot target a sub-key.
export function findHalfDoneSuppressions(
  layout: TouchLayoutIR,
  ruleIndex: TouchKeyRuleIndex,
): readonly TouchKeyFinding[] {
  const findings: TouchKeyFinding[] = [];

  walkTouchKeys(layout, (ctx) => {
    const { id, sp } = ctx.key;
    const sentinel = isSentinelId(id);
    const stillLive = isSpacerKeyClass(sp);
    const halfDone = stillLive
      ? !sentinel && hasAnyBinding(ruleIndex, id)
      : sentinel && isProducingKeyClass(sp);
    if (!halfDone) return;
    // 9 (blank) pairs with `T_BLANK`, 10 (spacer) with `T_SPACER`, as `proposeSuppressFields`
    // encodes. `T_NUL` has no `sp` pairing in the minting policy (key-id-policy.md §2's "Gap or
    // blank" row names only `T_SPACER`/`T_BLANK`), so it takes the more conservative 9.
    const spClass = (stillLive ? sp === 9 : id !== "T_SPACER") ? 9 : 10;
    const sentinelId = !stillLive ? id : spClass === 9 ? "T_BLANK" : "T_SPACER";
    const address = anchorAddress(ctx);
    findings.push({
      code: "TOUCH_KEY_HALF_DONE_SUPPRESSION",
      severity: !stillLive && ruleIndex.opaqueFragmentCount > 0 ? "hint" : "warning",
      address,
      fields: { kind: stillLive ? "stillLive" : "invisibleDead", keyId: id, sp },
      fixes: [{ kind: "completeSuppression", address, spClass, sentinelId }],
    });
  });
  return findings;
}

// TOUCH_KEY_LAYER_SWITCH_ACTIVE_MISMATCH — FR-029d (moved from engine, T102). A main key with a
// `nextlayer` whose `sp` disagrees with research.md R3b's rule: 2 (active) on the layer it
// switches to, 1 (frame/inactive) everywhere else. A suppressed (blank/spacer) switch key is a
// deliberate choice and exempt.
export function findLayerSwitchActiveMismatches(layout: TouchLayoutIR): readonly TouchKeyFinding[] {
  const findings: TouchKeyFinding[] = [];

  walkTouchKeys(layout, (ctx) => {
    const { id, sp, nextlayer } = ctx.key;
    const layerId = ctx.layer.id;
    const expectedSp = nextlayer === layerId ? 2 : 1;
    if (!nextlayer || isSpacerKeyClass(sp) || sp === expectedSp) return;

    const address = anchorAddress(ctx);
    findings.push({
      code: "TOUCH_KEY_LAYER_SWITCH_ACTIVE_MISMATCH",
      severity: "warning",
      address,
      fields: { keyId: id, layerId, nextlayer, currentSp: sp, expectedSp },
      fixes: [{ kind: "setSp", address, sp: expectedSp }],
    });
  });
  return findings;
}

// TOUCH_KEY_ROW_CROWDED — spec 065 FR-014; Layer C sibling: check 18.3. The maximum and the
// interactive-key predicate come from `row-metrics.ts`, the one table research D6 asked for
// (before spec 065 the phone-10 / tablet-13 pair was written out twice), so unruled platforms
// (`desktop`) produce nothing. Scope "layer": no single cell is at fault. The address anchors
// to the row's first key, with its occurrence because the studio's `trimRow` handler navigates
// by it. A warning nothing gates on: FR-014 requires that going over the maximum be reported,
// never prevented.
export function findCrowdedTouchRows(layout: TouchLayoutIR): readonly TouchKeyFinding[] {
  const findings: TouchKeyFinding[] = [];

  walkTouchKeys(layout, (ctx) => {
    if (ctx.keyIndex !== 0) return;
    const { platform, layer, row, rowIndex } = ctx;
    const { interactiveKeyCount, platformMaxKeys, overMaximumBy } = computeRowMetrics(
      row.keys,
      platform.id,
    );
    if (overMaximumBy === undefined) return;

    const address = anchorAddress(ctx);
    findings.push({
      code: "TOUCH_KEY_ROW_CROWDED",
      severity: "warning",
      address,
      scope: "layer",
      fields: {
        platform: platform.id,
        layerId: layer.id,
        rowIndex,
        interactiveKeyCount,
        platformMaxKeys,
      },
      fixes: [{ kind: "trimRow", address, rowIndex, overBy: overMaximumBy }],
    });
  });
  return findings;
}

// Every layout/rule-derived diagnostic, in a fixed code order so rendering is stable. Excludes
// `TOUCH_KEY_MIXED_SUPPRESS_REMOVE`, which engine composes in. Pure and synchronous (FR-042),
// so a caller can memoize it inside the existing 300 ms cycle.
export function computeTouchKeyDiagnostics(
  inputs: TouchKeyDiagnosticInputs,
): readonly TouchKeyFinding[] {
  const { layout, ruleIndex } = inputs;
  return [
    findDeadTouchKeys(inputs),
    findMissingTouchLayers(layout),
    findUnidentifiedTouchKeys(layout),
    findMissingRequiredTouchKeys(layout),
    findSpecialLabelOnNormalKeys(layout),
    findDuplicateTouchKeyIds(layout),
    findTouchRuleOrphans(inputs),
    findLayerSwitchActiveMismatches(layout),
    findHalfDoneSuppressions(layout, ruleIndex),
    findTouchKeyIdCaseMismatches(inputs),
    findCrowdedTouchRows(layout),
  ].flat();
}

/** Layer- and rule-scoped findings are grouped too, under an address no cell looks up. */
export function groupTouchKeyFindingsByAddress(
  findings: readonly TouchKeyFinding[],
): ReadonlyMap<string, readonly TouchKeyFinding[]> {
  const byAddress = new Map<string, TouchKeyFinding[]>();
  for (const finding of findings) {
    const group = byAddress.get(finding.address);
    if (group) group.push(finding);
    else byAddress.set(finding.address, [finding]);
  }
  return byAddress;
}
