// deadkeys — Phase 1 read-only queries for spec 083 (deadkey lifecycle authoring, issue #1849).
// A deadkey entity is not an IR node: it is a cluster of rules + stores reconstructed by shape,
// without mutating the IR and without any schema migration (spec §5a). Numeric ids are the
// primary key. Named `dk(name)` deadkeys are typed IR elements since #2238 (the 076 FR-004
// codec closure) and are listed with `id: null`; persisted pre-#2238 working copies still carry
// them as `named-deadkey` RawKmnFragments, recovered by the fragment scrape so both
// representations inventory identically. Phase 2/3 treat null-id entries as delete/retarget-only.
// Pure, browser-safe, no I/O. The validator checks that guard lifecycle mutations live in
// `../validator.ts` (`validateDeadkeyLifecycle`); they consume the scanners here.
//
// @see specs/083-deadkey-lifecycle/spec.md
// @see specs/083-deadkey-lifecycle/plan.md (Phase 1)
//
// Name metadata carrier — DECISION (Phase 1, spec 083)
// The author-chosen name is stored as round-tripping metadata and NEVER written as `dk(name)`
// before the codec can round-trip it (076 FR-004). Carriers considered:
// (to be mechanically migrated to a real `dk(name)` id after 076 FR-004).
// 1. Structured comment token on the trigger rule's `trailingComment` —
//    `c @deadkey:<hexid> name=<name>`. CHOSEN: it travels on the rule's own source line, is
//    deleted/moved with the rule and coexists with user comment text. It is emitted inline
//    (`+ [K_QUOTE] > dk(0001) c @deadkey:0001 name=acute`), re-parsed back into
//    `trailingComment` by the codec's stripTrailingComment, and never disturbs neighbouring rules.
// 2. Manifest / IR metadata field. REJECTED: there is no metadata slot on KeyboardIR today, and
//    adding one is an IR schema change, which §5a forbids in Phase 1 ("no IR schema migration;
//    do not change existing interfaces").
// 3. A freestanding/anchored IRComment node. REJECTED: a leading comment re-anchors to the
//    *following* rule on re-parse, so deleting the trigger rule would silently re-attribute the
//    name to the next rule; and trailing-anchor IRComments are not emitted by the codec at all
//    (emit.ts only emits `leading` and `freestanding` anchors), so they do not survive a
//    parse→emit→parse round trip.
// A hand-edit that changes the rule's dk id without updating the token invalidates it: a token
// whose hex does not match the rule's dk id is treated as absent, never misattributed.
// The bare `@deadkey:<hexid>` marker is the studio's authorship marker; clearing the name keeps it.

import type {
  ContextElement,
  IRRule,
  KeyboardIR,
  OutputElement,
  StoreItem,
} from "../keyboard-ir.js";
import { ruleContextElements } from "../rule-shape.js";
import { US_BASE_LAYOUT } from "./usBaseLayout.js";

/**
 * Origin of a listed deadkey (spec 083, User Story 2 — the inventory lists every deadkey,
 * "including deadkeys the studio did not create").
 * - `"studio"`: the trigger rule carries the `@deadkey:<hexid>` authorship marker.
 * - `"s02-legacy"`: the id equals the code point of the trigger char (US layout only).
 * - `"imported"`: anything else — base-keyboard and third-party deadkeys, including non-US-layout
 *   keyboards whose trigger char the US-layout lookup cannot resolve (documented limitation; see
 *   {@link US_BASE_LAYOUT}).
 * A studio-minted deadkey with no name is indistinguishable from an imported one until Phase 2
 * writes the authorship marker; that ambiguity is inherent to the marker design, not a
 * detection failure.
 */
export type DeadkeyOrigin = "studio" | "s02-legacy" | "imported";

/**
 * One deadkey entity reconstructed from the IR's rule/store cluster (spec 083, User Story 2);
 * incomplete clusters list with nulls — never silently dropped. A deadkey whose trigger rule
 * exists but whose fan-out rule is missing (or vice versa) still appears; Phase 2/3 treat such
 * entries as manageable for delete/retarget but not for pair editing.
 */
export interface DeadkeyInfo {
  /**
   * Numeric id, or `null` for named/opaque `dk(name)` deadkeys the codec keeps as raw
   * (pre-076 FR-004); those carry `name`.
   */
  id: number | null;
  /**
   * First-seen source spelling of a named deadkey (e.g. `"acute"` for `dk(acute)`), from the typed
   * `namedDeadkey` elements or, on pre-#2238 copies, the `named-deadkey` fragments. This is the
   * SOURCE identity (a base-author decision, preserved verbatim); never an `authorName`.
   */
  name?: string;
  /**
   * Trigger vkey name (e.g. `"K_COLON"`) or the literal char when the trigger rule uses a
   * string-literal context (corpus-attested, e.g. sil_euro_latin's `"'"` trigger); `null`
   * without a trigger rule.
   */
  triggerKey: string | null;
  /**
   * Modifiers on the trigger's vkey (e.g. `["RALT"]` for `[RALT K_QUOTE]`); absent on the default
   * layer. `triggerKey` stays the bare vkey name, so `[K_QUOTE]` and `[RALT K_QUOTE]` differ here.
   */
  triggerModifiers?: string[];
  /**
   * The `display=` attribute of the trigger rule's token, else the output of an escape rule
   * (`dk(id) + [trigger] > 'c'`) on the trigger key itself.
   */
  displayChar?: string;
  /**
   * Fan-out `any(...)` store name, taken as-is — never matched against a `dk_<hex>_*` pattern,
   * because corpus keyboards use other names (e.g. sil_euro_latin's `acuteK`/`acuteO`); `null`
   * without a fan-out rule.
   */
  baseStore: string | null;
  /** Fan-out `index(...)` store name; `null` without a fan-out rule. */
  outputStore: string | null;
  /** Char-item count of the shorter fan-out store; 0 when either is missing. */
  pairCount: number;
  origin: DeadkeyOrigin;
  /** Name from the `@deadkey:<hexid> name=<name>` token on the trigger rule. */
  authorName?: string;
}

// `+ [K] > X`: a lone vkey or char-literal context and exactly one output element.
function triggerShape(rule: IRRule): { output: OutputElement; triggerKey: string; modifiers: string[] } | null {
  const context = ruleContextElements(rule);
  const key = context.length === 1 ? context[0] : undefined;
  const output = rule.output.length === 1 ? rule.output[0] : undefined;
  if (output === undefined) return null;
  if (key?.kind === "vkey") return { output, triggerKey: key.name, modifiers: [...key.modifiers] };
  if (key?.kind === "char") return { output, triggerKey: key.value, modifiers: [] };
  return null;
}

// `X + any(bases) > index(output, N)`; the index offset is not constrained.
function fanoutShape(rule: IRRule): { state: ContextElement; baseStore: string; outputStore: string } | null {
  const context = ruleContextElements(rule);
  const [state, bases] = context;
  const target = rule.output[0];
  if (context.length !== 2 || rule.output.length !== 1) return null;
  if (state === undefined || bases?.kind !== "any" || target?.kind !== "index") return null;
  return { state, baseStore: bases.storeRef, outputStore: target.storeRef };
}

// Named deadkeys — identity helpers (#2238, the ONE shared definition)

// The fold is ASCII A–Z only, because that is what kmcmplib does — settled by compilation
// against the real compiler (km-lead ruling on #2238): `dk(semicolon)` and `dk(Semicolon)` are
// one deadkey, while `dk(café)` and `dk(CAFÉ)` stay TWO.
/** Case-insensitive identity key for a named deadkey; the only case fold for deadkey names. */
export function deadkeyNameKey(name: string): string {
  return name.replace(/[A-Z]+/g, (upper) => upper.toLowerCase());
}

export function isNamedDeadkeyElement(
  el: StoreItem | ContextElement | OutputElement,
): el is { kind: "namedDeadkey"; name: string } {
  return el.kind === "namedDeadkey";
}

/**
 * True for a `dk(...)` inner identifier that is non-empty and not pure hex (all-hex tokens such as
 * `dk(dead)`, `dk(cafe)` are numeric deadkeys — the hex boundary does not move). Shared with the
 * codec. The legal name grammar is wider than the corpus (kmcmplib admits digit-leading names,
 * hyphens, non-ASCII letters); do NOT narrow it to a corpus-shaped regex.
 */
export function isNamedDeadkeyName(inner: string): boolean {
  return !/^[0-9A-Fa-f]*$/.test(inner.trim());
}

// The codec's opaque reason for `dk(name)` (engine `NAMED_DEADKEY`). No longer produced since
// #2238, but persisted working copies may carry it.
const NAMED_DEADKEY_REASON = "named-deadkey";

// `+ [K_A] > dk(acute)`: groups are the bracket content, a quoted literal, and the name.
const RAW_NAMED_TRIGGER_RE =
  /^\s*\+?\s*(?:\[([^\]]+)\]|'([^']*)'|"([^"]*)")\s*>\s*dk\(\s*([^)]*?)\s*\)/i;

// `dk(acute) + any(acuteK) > index(acuteO, 2)`.
const RAW_NAMED_FANOUT_RE =
  /^\s*dk\(\s*([^)]*?)\s*\)\s*\+\s*any\(\s*([^)]+?)\s*\)\s*>\s*index\(\s*([^)]+?)\s*,\s*\d+\s*\)/i;

interface NamedEntry {
  name: string;
  triggerKey: string | null;
  baseStore: string | null;
  outputStore: string | null;
}

/** Named deadkeys by identity key. */
type NamedEntries = Map<string, NamedEntry>;

// An entry keeps its first-seen spelling and the first value seen for each cluster part.
function noteNamed(entries: NamedEntries, name: string, parts: Partial<NamedEntry> = {}): void {
  const key = deadkeyNameKey(name);
  const entry: NamedEntry = entries.get(key) ?? { name, triggerKey: null, baseStore: null, outputStore: null };
  entries.set(key, entry);
  entry.triggerKey ??= parts.triggerKey ?? null;
  entry.baseStore ??= parts.baseStore ?? null;
  entry.outputStore ??= parts.outputStore ?? null;
}

function rawNamedFragments(ir: KeyboardIR): string[] {
  return ir.raw.filter((fragment) => fragment.reason === NAMED_DEADKEY_REASON).map((fragment) => fragment.sourceText);
}

// Fragment form, found only on persisted pre-#2238 copies.
function scanNamedRawEntries(ir: KeyboardIR, entries: NamedEntries): void {
  for (const source of rawNamedFragments(ir)) {
    const trigger = RAW_NAMED_TRIGGER_RE.exec(source);
    const fanout = trigger ? null : RAW_NAMED_FANOUT_RE.exec(source);
    const name = (trigger?.[4] ?? fanout?.[1] ?? "").trim();
    if (!isNamedDeadkeyName(name)) continue;
    if (trigger) {
      const [, bracket, single, double] = trigger;
      // A bracket with modifiers (`[SHIFT K_A]`) resolves to the vkey name.
      const triggerKey = bracket !== undefined ? (bracket.trim().split(/\s+/).pop() ?? "") : (single ?? double ?? "");
      noteNamed(entries, name, { triggerKey });
    } else if (fanout) {
      noteNamed(entries, name, {
        baseStore: (fanout[2] ?? "").trim(),
        outputStore: (fanout[3] ?? "").trim(),
      });
    }
  }
}

// Typed form (#2238): cluster shapes plus every bare name reference, rules first, then stores.
function scanNamedTypedEntries(ir: KeyboardIR, entries: NamedEntries): void {
  for (const group of ir.groups) {
    for (const rule of group.rules) {
      const trigger = triggerShape(rule);
      const produced = trigger?.output;
      if (trigger && produced?.kind === "namedDeadkey") {
        noteNamed(entries, produced.name, { triggerKey: trigger.triggerKey });
      }
      const fanout = fanoutShape(rule);
      const state = fanout?.state;
      if (fanout && state?.kind === "namedDeadkey") noteNamed(entries, state.name, fanout);
      for (const el of [...ruleContextElements(rule), ...rule.output]) {
        if (isNamedDeadkeyElement(el)) noteNamed(entries, el.name);
      }
    }
  }
  for (const store of ir.stores) {
    for (const item of store.items) if (isNamedDeadkeyElement(item)) noteNamed(entries, item.name);
  }
}

/**
 * Store names claimed by named-deadkey fan-out rules in either representation (typed rules
 * since #2238, `named-deadkey` fragments before), so the lifecycle validator counts them live.
 * Before #2238 the fan-out rules never reached the typed rule list, so a store shaped
 * `dk_<allhex>_bases|output` (e.g. `dk_cafe_bases` for an all-hex name slug) would have looked
 * orphaned to the numeric-only liveness scan in `validateDeadkeyLifecycle`.
 */
export function namedDeadkeyRawStoreNames(ir: KeyboardIR): Set<string> {
  const names = new Set<string>();
  for (const group of ir.groups) {
    for (const rule of group.rules) {
      const fanout = fanoutShape(rule);
      if (fanout?.state.kind === "namedDeadkey") names.add(fanout.baseStore).add(fanout.outputStore);
    }
  }
  for (const source of rawNamedFragments(ir)) {
    const fanout = RAW_NAMED_FANOUT_RE.exec(source);
    for (const store of fanout?.slice(2, 4) ?? []) {
      if (store.trim() !== "") names.add(store.trim());
    }
  }
  return names;
}

// Best-effort and US-layout-only: true when `id` is the code point of the trigger char. A deadkey
// minted on a non-US base layout will not match and classifies as `"imported"` (display
// limitation only; grandfathering never depends on origin).
function isLegacyCodepointId(id: number, triggerKey: string | null): boolean {
  if (triggerKey === null) return false;
  const ch = triggerKey.length === 1 ? triggerKey : US_BASE_LAYOUT.get(triggerKey);
  return ch !== undefined && Array.from(ch).length === 1 && ch.codePointAt(0) === id;
}

// Name characters allowed pre-FR-004 — conservative on purpose: the token is whitespace-delimited inside a `c` comment and
// the name must one day be a valid `dk(name)` identifier. FR-004's codec closure applies the
// full KMN identifier rules at migration time.
const NAME_RE = /^[A-Za-z0-9_]{1,64}$/;

// `@deadkey:<hex>` with optional ` name=<name>` and ` display=<hex>[.<hex>...]` attributes.
const NAME_TOKEN_RE =
  /@deadkey:([0-9A-Fa-f]+)(?:\s+name=([A-Za-z0-9_]+))?(?:\s+display=([0-9A-Fa-f]+(?:\.[0-9A-Fa-f]+)*))?/;

const hex4 = (value: number): string => value.toString(16).padStart(4, "0");

// The id of the rule's deadkey output when it has exactly one.
function triggerRuleDeadkeyId(rule: IRRule, caller?: string): number | null {
  const ids = rule.output.flatMap((el) => (el.kind === "deadkey" ? [el.id] : []));
  if (ids.length === 1) return ids[0] as number;
  if (caller === undefined) return null;
  throw new Error(`${caller}: rule has no single deadkey output — not a trigger rule`);
}

// The rule's token attributes when its hex names the rule's own deadkey id; stale tokens read as absent.
function ownToken(rule: IRRule): { name: string | undefined; display: string | undefined } | undefined {
  const id = triggerRuleDeadkeyId(rule);
  const match = NAME_TOKEN_RE.exec(rule.trailingComment ?? "");
  if (id === null || match === null || parseInt(match[1] as string, 16) !== id) return undefined;
  return { name: match[2], display: match[3] };
}

// Replaces the rule's token in place, or appends it after any user comment text.
function writeToken(rule: IRRule, id: number, name: string | undefined, display: string | undefined): void {
  const comment = rule.trailingComment ?? "";
  let token = `@deadkey:${hex4(id)}`;
  if (name !== undefined) token += ` name=${name}`;
  if (display !== undefined) token += ` display=${display}`;
  if (NAME_TOKEN_RE.test(comment)) rule.trailingComment = comment.replace(NAME_TOKEN_RE, token);
  else rule.trailingComment = comment.trim() === "" ? token : `${comment.trimEnd()} ${token}`;
}

/** The author-chosen name on a trigger rule's `@deadkey` token, if any. */
export function getDeadkeyName(rule: IRRule): string | undefined {
  return ownToken(rule)?.name;
}

/**
 * Sets the name on the trigger rule's `@deadkey` token; `undefined` removes `name=` but keeps
 * the authorship marker (clearing the name does not de-author the deadkey). Surrounding user
 * comment text is preserved; an existing token is replaced in place (self-healing when a stale
 * token's hex no longer matches). Throws for a non-trigger rule (a programmer error, not user
 * input) or a name outside 1-64 `[A-Za-z0-9_]`.
 */
export function setDeadkeyName(
  rule: IRRule,
  name: string | undefined,
): void {
  const id = triggerRuleDeadkeyId(rule, "setDeadkeyName") as number;
  // A name that cannot survive the comment token format must fail loudly here, not corrupt the .kmn.
  if (name !== undefined && !NAME_RE.test(name)) {
    throw new Error(
      `setDeadkeyName: invalid name "${name}" — use 1-64 ASCII letters, digits, or underscore`,
    );
  }
  // The display attribute rides on the same token and survives a rename, even on a stale token.
  writeToken(rule, id, name, NAME_TOKEN_RE.exec(rule.trailingComment ?? "")?.[3]);
}

/** The display character(s) stored on a trigger rule's `@deadkey` token, if any. */
export function getDeadkeyDisplay(rule: IRRule): string | undefined {
  return ownToken(rule)
    ?.display?.split(".")
    .map((hex) => String.fromCodePoint(parseInt(hex, 16)))
    .join("");
}

/**
 * Sets (or clears, with `undefined`) the display character(s) on the trigger rule's token,
 * stored as dot-joined lowercase hex code points. Throws for `""` or a non-trigger rule.
 */
export function setDeadkeyDisplay(
  rule: IRRule,
  display: string | undefined,
): void {
  const id = triggerRuleDeadkeyId(rule, "setDeadkeyDisplay") as number;
  if (display === "") throw new Error("setDeadkeyDisplay: display must be a non-empty string");
  const encoded =
    display && Array.from(display, (ch) => hex4(ch.codePointAt(0) as number)).join(".");
  writeToken(rule, id, ownToken(rule)?.name, encoded);
}

// Escape rule `dk(id) + [trigger] > 'c'` on the trigger key itself.
function escapeRuleDisplay(
  ir: KeyboardIR,
  id: number,
  triggerKey: string,
  modifiers: readonly string[],
): string | undefined {
  for (const group of ir.groups) {
    for (const rule of group.rules) {
      const context = ruleContextElements(rule);
      const [state, key] = context;
      const output = rule.output[0];
      if (
        context.length === 2 &&
        rule.output.length === 1 &&
        state?.kind === "deadkey" &&
        state.id === id &&
        key?.kind === "vkey" &&
        key.name === triggerKey &&
        key.modifiers.join(" ") === modifiers.join(" ") &&
        output?.kind === "char"
      ) {
        return output.value;
      }
    }
  }
  return undefined;
}

/**
 * Where a numeric `dk(id)` occurs: `"rule-output"` is a definition, `"rule-context"` and
 * `"store-item"` are references.
 */
export type DeadkeyRefPosition = "rule-output" | "rule-context" | "store-item";

export interface DeadkeyRef {
  id: number;
  position: DeadkeyRefPosition;
  /** nodeId of the containing rule, or the store name for store-item refs. */
  container: string;
}

/** Every numeric deadkey occurrence: per rule its context then its output, then store items. */
export function scanDeadkeyRefs(ir: KeyboardIR): DeadkeyRef[] {
  const refs: DeadkeyRef[] = [];
  const scan = (
    elements: readonly (StoreItem | ContextElement | OutputElement)[],
    position: DeadkeyRefPosition,
    container: string,
  ): void => {
    for (const el of elements) if (el.kind === "deadkey") refs.push({ id: el.id, position, container });
  };
  for (const group of ir.groups) {
    for (const rule of group.rules) {
      scan(ruleContextElements(rule), "rule-context", rule.nodeId);
      scan(rule.output, "rule-output", rule.nodeId);
    }
  }
  for (const store of ir.stores) scan(store.items, "store-item", store.name);
  return refs;
}

/**
 * Every deadkey in the IR: numeric ids ascending (duplicates collapse to one entry), then
 * named deadkeys sorted by identity key with `id: null` and origin `"imported"`. For each
 * numeric id the first trigger rule and the first fan-out rule found describe the cluster.
 * Duplicate numeric ids (the baked-in `"dead0"`-style corruption) collapse here; the validator
 * flags them as an error. An escape rule `dk(id) + [K] > char` is detected only to supply
 * `displayChar`; it carries no inventory field of its own.
 */
export function listDeadkeys(ir: KeyboardIR): DeadkeyInfo[] {
  // Partial IRs built for inspection may omit the top-level collections.
  ir = { ...ir, groups: ir.groups ?? [], stores: ir.stores ?? [], raw: ir.raw ?? [] };
  const triggers = new Map<number, { rule: IRRule; triggerKey: string; modifiers: string[] }>();
  const fanouts = new Map<number, { baseStore: string; outputStore: string }>();
  for (const group of ir.groups) {
    for (const rule of group.rules) {
      const trigger = triggerShape(rule);
      const produced = trigger?.output;
      const fanout = fanoutShape(rule);
      const state = fanout?.state;
      if (trigger && produced?.kind === "deadkey") {
        if (!triggers.has(produced.id)) triggers.set(produced.id, { ...trigger, rule });
      } else if (fanout && state?.kind === "deadkey") {
        if (!fanouts.has(state.id)) fanouts.set(state.id, fanout);
      }
    }
  }

  const stores = new Map(ir.stores.map((store) => [store.name, store]));
  const pairCount = (...names: (string | null)[]): number =>
    Math.min(
      ...names.map((name) => (stores.get(name ?? "")?.items ?? []).filter((item) => item.kind === "char").length),
    );

  const ids = new Set(scanDeadkeyRefs(ir).map((ref) => ref.id));
  const result: DeadkeyInfo[] = [];
  for (const id of [...ids].sort((a, b) => a - b)) {
    const trigger = triggers.get(id);
    const fanout = fanouts.get(id);
    const triggerKey = trigger?.triggerKey ?? null;
    const displayChar =
      trigger &&
      (getDeadkeyDisplay(trigger.rule) ??
        escapeRuleDisplay(ir, id, trigger.triggerKey, trigger.modifiers));
    const authorName = trigger && getDeadkeyName(trigger.rule);
    // Key order is part of the serialized shape: optional fields sit where the type declares them.
    result.push({
      id,
      triggerKey,
      ...(trigger && trigger.modifiers.length > 0 ? { triggerModifiers: trigger.modifiers } : {}),
      ...(displayChar !== undefined ? { displayChar } : {}),
      baseStore: fanout?.baseStore ?? null,
      outputStore: fanout?.outputStore ?? null,
      pairCount: fanout ? pairCount(fanout.baseStore, fanout.outputStore) : 0,
      origin:
        trigger && ownToken(trigger.rule)
          ? "studio"
          : isLegacyCodepointId(id, triggerKey)
            ? "s02-legacy"
            : "imported",
      ...(authorName !== undefined ? { authorName } : {}),
    });
  }

  // Typed entries win over fragment entries of the same name (a dual-reason fragment's rule can
  // be typed while the fragment survives). There is no numeric id to anchor a name token to, so
  // authorName never applies here (spec 083's name/authorName separation stays structural).
  const fromFragments: NamedEntries = new Map();
  const typed: NamedEntries = new Map();
  scanNamedRawEntries(ir, fromFragments);
  scanNamedTypedEntries(ir, typed);
  const named = [...new Map([...fromFragments, ...typed])].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  for (const [, entry] of named) {
    result.push({
      id: null,
      ...entry,
      pairCount: pairCount(entry.baseStore, entry.outputStore),
      origin: "imported",
    });
  }
  return result;
}

// Ceiling of the codepoint-derived id range the legacy S-02 path could mint. Trigger characters
// are printable BMP punctuation/letters, so ids at or below this are plausibly (or actually)
// codepoint-derived.
const LEGACY_ID_CEILING = 0x2fff;

/**
 * The next unused numeric deadkey id: one above the largest id anywhere in the IR (rule
 * contexts, outputs and store items) and always above the legacy codepoint range. Pure.
 * Scanning every existing id is what makes grandfathering load-bearing: a codepoint-derived
 * legacy id (e.g. `0x003b` = 59, `0x005e` = 94) that exists is never re-minted, and starting
 * above the ceiling means a studio id can never collide with one, even on a keyboard that gains
 * legacy deadkeys later.
 */
export function allocateDeadkeyId(ir: KeyboardIR): number {
  return scanDeadkeyRefs(ir).reduce((max, ref) => Math.max(max, ref.id), LEGACY_ID_CEILING) + 1;
}
