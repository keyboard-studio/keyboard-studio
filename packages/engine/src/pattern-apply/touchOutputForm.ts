// Touch output form (issue #2335): carry the keyboard-wide output form —
// ready-made (NFC) or base-plus-mark (NFD) — to touch keys whose `U_<HEX>`
// id decodes to a character in the wrong form.
//
// A touch layout has no legal "output" member (the conformance pass strips
// it on export), and raising &VERSION to the multi-codepoint-decode floor
// is the author's separate decision — so the policy rides on generated KMN
// rules instead: Keyman gives a matching rule precedence over the U_
// decode fallback, so `+ [U_00E0] > U+0061 U+0300` makes the à longpress
// type base-plus-mark under that policy while the layout id stays put.
//
// Below &VERSION 15 a multi-part U_ id (U_025B_0301) does not merely decode
// unreliably — kmcmplib rejects it in the touch layout outright
// (KM_ERROR_KMCMP_5271554), so no rule keyed on it can save the compile.
// Those ids are renamed in the shipped layout to a deterministic generated
// T_ id with the same hex segments (T_025B_0301) and the generated rule
// keys the T_ id instead. &VERSION is read, never raised.
//
// Pure IR → IR (+ layout JSON), idempotent: previously generated rules are
// recognized by nodeId prefix OR trailing comment (the projection re-parses
// KMN text, where nodeIds are lost but the comment survives) and
// regenerated; a layout already carrying a renamed T_ id that a generated
// rule keys keeps that id and gets its rule regenerated, never duplicated.
// Hand-written rules are never rewritten: a single-part id a hand-written
// rule already keys is skipped and reported (the author's rule wins); a
// multi-part id below 15 is renamed anyway — the layout cannot compile
// otherwise — and the orphaned hand-written rule is reported.

import { decodeUnicodeKeyId, makeRule, ruleContextElements } from "@keyboard-studio/contracts";
import type { KeyboardIR, OutputForm } from "@keyboard-studio/contracts";
import { outputFormString } from "../marks/output-form-policy.js";
import {
  forEachTouchKeyWithSubkeys,
  serializeTouchLayoutDocument,
  tryParseTouchLayoutDocument,
  type RawTouchLayout,
} from "../touch-layout/touchLayoutDocument.js";
import { entryGroupOf, insertBlockBeforeTerminalRules } from "./ir-insert.js";

export const TOUCH_FORM_NODE_ID_PREFIX = "gen-touch-form-";
export const TOUCH_FORM_COMMENT = "generated: touch output form (issue #2335)";

/** Lowest &VERSION whose touch layout may carry multi-part U_ ids. */
export const TOUCH_FORM_MULTI_CP_MIN_VERSION = 15;

export interface TouchOutputFormResult {
  ir: KeyboardIR;
  /**
   * The shipped touch layout JSON: rewritten when a multi-part U_ id was
   * renamed below &VERSION 15, otherwise the input verbatim.
   */
  touchLayoutJson: string;
  /** Generated rules now present in the entry group. */
  ruleCount: number;
  /** Multi-part U_ ids renamed to generated T_ ids in the layout. */
  renamedIds: Array<{ from: string; to: string }>;
  /**
   * Ids that needed a rule but already carry a hand-written one; the
   * author's rule wins and no generated rule shadows it.
   */
  skippedRuledIds: string[];
  /**
   * Multi-part U_ ids a hand-written rule keys below &VERSION 15: renamed
   * anyway (the layout cannot compile otherwise), so that hand-written
   * rule no longer fires from the touch key. Reported, never rewritten.
   */
  orphanedRuledIds: string[];
  /** The layout JSON did not parse; the IR is returned unchanged. */
  layoutParseFailed?: boolean;
  /** No writable using-keys group to host the rules; IR unchanged. */
  noEntryGroup?: boolean;
}

/**
 * Walk the key/subkey ids of a parsed touch layout (the canonical walker:
 * main keys plus sk / flick / multitap subkeys — layer and row ids are
 * never visited, so they are never collected or renamed). `visit` may
 * return a replacement id, written back onto the key in place.
 */
function walkLayoutIds(
  doc: RawTouchLayout,
  visit: (id: string) => string | undefined,
): void {
  forEachTouchKeyWithSubkeys(doc, (key) => {
    if (typeof key.id !== "string") return;
    const replacement = visit(key.id);
    if (replacement !== undefined) key.id = replacement;
  });
}

/**
 * Every distinct `U_` key id in a touch layout, sorted. Returns `null`
 * when the JSON does not parse.
 */
export function collectTouchUnicodeKeyIds(touchLayoutJson: string): string[] | null {
  const parsed = tryParseTouchLayoutDocument(touchLayoutJson);
  if (parsed === undefined) return null;
  const ids = new Set<string>();
  walkLayoutIds(parsed, (id) => {
    if (decodeUnicodeKeyId(id) !== undefined) ids.add(id);
    return undefined;
  });
  return [...ids].sort();
}

function isGeneratedTouchFormRule(rule: { nodeId: string; trailingComment?: string }): boolean {
  return (
    rule.nodeId.startsWith(TOUCH_FORM_NODE_ID_PREFIX) ||
    rule.trailingComment === TOUCH_FORM_COMMENT
  );
}

/** Major version number of an &VERSION-style string/number; NaN when unreadable. */
function majorVersion(version: string | number | undefined): number {
  if (version === undefined) return Number.NaN;
  return Number.parseInt(String(version), 10);
}

// A T_ id this step minted for a multi-part U_ id: same hex segments, plus
// an optional short numeric collision suffix (T_025B_0301_2).
const RENAMED_T_ID_RE = /^T_((?:[0-9A-Fa-f]{4,6}_)+[0-9A-Fa-f]{4,6})(?:_\d{1,3})?$/;

/** The string a renamed T_ id was minted from, or undefined if not one. */
function decodeRenamedTouchId(id: string): string | undefined {
  const match = RENAMED_T_ID_RE.exec(id);
  return match === null ? undefined : decodeUnicodeKeyId(`U_${match[1]}`);
}

/**
 * Apply the output form to a keyboard's touch U_ ids. `keyboardVersion` is
 * the declared &VERSION (defaults to the IR header's); it is only read,
 * never raised. Below 15, multi-part U_ ids are renamed to generated T_
 * ids in the returned layout JSON and ruled under the new id. Returns the
 * input IR unchanged (same reference) and the layout verbatim when no rule
 * is needed and none was previously generated.
 */
export function applyTouchOutputForm(
  ir: KeyboardIR,
  touchLayoutJson: string,
  outputForm: OutputForm,
  keyboardVersion?: string | number,
): TouchOutputFormResult {
  const unchanged = {
    ir,
    touchLayoutJson,
    ruleCount: 0,
    renamedIds: [],
    skippedRuledIds: [],
    orphanedRuledIds: [],
  };
  const parsed = tryParseTouchLayoutDocument(touchLayoutJson);
  if (parsed === undefined) return { ...unchanged, layoutParseFailed: true };

  const layoutIds = new Set<string>();
  walkLayoutIds(parsed, (id) => {
    layoutIds.add(id);
    return undefined;
  });
  const unicodeIds = [...layoutIds]
    .filter((id) => decodeUnicodeKeyId(id) !== undefined)
    .sort();

  const version = majorVersion(keyboardVersion ?? ir.header.version);
  const multiPartCompiles = version >= TOUCH_FORM_MULTI_CP_MIN_VERSION;

  // T_ ids a previous run renamed into this layout, recognized by the
  // generated rule keying them: keep the id, regenerate the rule (a T_ id
  // has no decode fallback, so the rule is its only production — at any
  // version, even if &VERSION has since been raised past 15).
  const generatedKeyIds = new Set<string>();
  let hadGenerated = false;
  for (const group of ir.groups) {
    for (const rule of group.rules) {
      if (!isGeneratedTouchFormRule(rule)) continue;
      hadGenerated = true;
      for (const el of ruleContextElements(rule)) {
        if (el.kind === "vkey") generatedKeyIds.add(el.name);
      }
    }
  }

  interface Needed {
    /** Layout id as found (U_…, or an already-renamed T_…). */
    sourceId: string;
    formed: string;
    /** Rename to a generated T_ id (multi-part U_ below &VERSION 15). */
    rename: boolean;
  }
  const needed: Needed[] = [];
  for (const id of unicodeIds) {
    const decoded = decodeUnicodeKeyId(id)!;
    const formed = outputFormString(decoded, outputForm);
    if (!multiPartCompiles && [...decoded].length > 1) {
      needed.push({ sourceId: id, formed, rename: true });
    } else if (formed !== decoded) {
      needed.push({ sourceId: id, formed, rename: false });
    }
  }
  for (const id of [...layoutIds].sort()) {
    if (!generatedKeyIds.has(id)) continue;
    const decoded = decodeRenamedTouchId(id);
    if (decoded !== undefined) {
      needed.push({ sourceId: id, formed: outputFormString(decoded, outputForm), rename: false });
    }
  }

  if (needed.length === 0 && !hadGenerated) return unchanged;

  // Strip previously generated rules wherever they sit; hand-written rules
  // are untouched. A hand-written rule keys an id when the id is its
  // keystroke vkey, or when it sits in a store some rule keys through
  // (any(store) fan).
  const groups = ir.groups.map((g) => ({
    ...g,
    rules: g.rules.filter((r) => !isGeneratedTouchFormRule(r)),
  }));
  const ruledIds = new Set<string>();
  for (const group of groups) {
    for (const rule of group.rules) {
      for (const el of ruleContextElements(rule)) {
        if (el.kind === "vkey") ruledIds.add(el.name);
      }
    }
  }
  for (const store of ir.stores) {
    for (const item of store.items) {
      if (item.kind === "vkey") ruledIds.add(item.name);
    }
  }

  const entry = entryGroupOf(groups);
  if (entry === undefined) {
    // No rule can be hosted, so no rename either: a renamed T_ key with no
    // producing rule would be dead. Everything ships as found.
    return { ...unchanged, noEntryGroup: true };
  }

  const renamedIds: Array<{ from: string; to: string }> = [];
  const skippedRuledIds: string[] = [];
  const orphanedRuledIds: string[] = [];
  const assignedTargets = new Set<string>();
  const rules = [];
  for (const { sourceId, formed, rename } of needed) {
    let ruleId = sourceId;
    if (rename) {
      // Deterministic target; a pre-existing layout id or hand-ruled id of
      // the same name (a different key) disambiguates with a _2, _3, …
      // suffix rather than colliding.
      const base = `T_${sourceId.slice(2)}`;
      ruleId = base;
      for (
        let n = 2;
        layoutIds.has(ruleId) || ruledIds.has(ruleId) || assignedTargets.has(ruleId);
        n += 1
      ) {
        ruleId = `${base}_${n}`;
      }
      assignedTargets.add(ruleId);
      renamedIds.push({ from: sourceId, to: ruleId });
      if (ruledIds.has(sourceId)) orphanedRuledIds.push(sourceId);
    } else if (ruledIds.has(sourceId)) {
      skippedRuledIds.push(sourceId);
      continue;
    }
    rules.push(
      makeRule(
        {
          nodeId: `${TOUCH_FORM_NODE_ID_PREFIX}${ruleId}`,
          keystroke: { kind: "vkey", name: ruleId, modifiers: [] },
          output: [...formed].map((value) => ({ kind: "char" as const, value })),
          trailingComment: TOUCH_FORM_COMMENT,
        },
        { usingKeys: true },
      ),
    );
  }

  let shippedLayoutJson = touchLayoutJson;
  if (renamedIds.length > 0) {
    const renameMap = new Map(renamedIds.map(({ from, to }) => [from, to]));
    walkLayoutIds(parsed, (id) => renameMap.get(id));
    shippedLayoutJson = serializeTouchLayoutDocument(parsed);
  }

  entry.rules = insertBlockBeforeTerminalRules(entry.rules, rules);
  return {
    ir: { ...ir, groups },
    touchLayoutJson: shippedLayoutJson,
    ruleCount: rules.length,
    renamedIds,
    skippedRuledIds,
    orphanedRuledIds,
  };
}
