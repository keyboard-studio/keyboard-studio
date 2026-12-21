// Semantic equivalence oracle for KeyboardIR: after import → mutate → emit → re-import the IRs
// should be semantically identical. Ignored: nodeIds, rule trailing comments, IRComment nodes,
// `origin`, and the ownership markers `ownedByPattern` / `ownedByBehaviour` (spec 076 FR-002,
// decided in T006: the behaviour compiler assigns it after import and the codec neither parses
// nor emits it). Byte-identical round-trip is explicitly OUT OF SCOPE (spec §16).
//
// @see spec.md §5a, §14 (Decision D7, D8), §16

import type {
  KeyboardIR,
  IRHeader,
  IRStore,
  IRGroup,
  IRRule,
  StoreItem,
  ContextElement,
  OutputElement,
  RawKmnFragment,
} from "./keyboard-ir.js";
import type { Pattern } from "./pattern.js";
import { ruleLhsKind } from "./rule-shape.js";

export interface SemanticDifference {
  /** JSON-path-style location, e.g. `groups[0](name="main").rules[3].context[1]`. */
  path: string;
  a: unknown;
  b: unknown;
  /** Human-readable explanation of why this is a semantic difference. */
  reason: string;
}

export interface SemanticEquivalenceResult {
  equivalent: boolean;
  differences: ReadonlyArray<SemanticDifference>;
}

type Report = (path: string, a: unknown, b: unknown, reason: string) => void;

/** Compares two IRs without short-circuiting: every detected difference is listed. */
export function assertSemanticEquivalence(
  a: KeyboardIR,
  b: KeyboardIR,
): SemanticEquivalenceResult {
  const differences: SemanticDifference[] = [];
  const report: Report = (path, left, right, reason) => {
    differences.push({ path, a: left, b: right, reason });
  };
  compareHeader(a.header, b.header, report);
  compareStores(a.stores, b.stores, report);
  compareGroups(a.groups, b.groups, report);
  compareRaw(a.raw, b.raw, report);
  compareIgnoringNodeIds(a.touchLayout, b.touchLayout, "touchLayout", report, [
    "one IR has a touch layout and the other does not",
    "touch layout platforms/layers/keys differ (nodeIds excluded)",
  ]);
  compareIgnoringNodeIds(a.visualKeyboard, b.visualKeyboard, "visualKeyboard", report, [
    "one IR has a visual keyboard and the other does not",
    "visual keyboard layers/keys differ (nodeIds excluded)",
  ]);
  compareRecognizedPatterns(a.recognizedPatterns, b.recognizedPatterns, report);
  return { equivalent: differences.length === 0, differences };
}

function sortedBy<T>(list: readonly T[], key: (entry: T) => string): T[] {
  return [...list].sort((x, y) => key(x).localeCompare(key(y)));
}

function compareHeader(a: IRHeader, b: IRHeader, report: Report): void {
  const scalar = (field: string, left: unknown, right: unknown, reason: string): void => {
    if (left !== right) report(`header.${field}`, left, right, reason);
  };
  const strings = (field: string, left: string[], right: string[], reason: string): void => {
    if (left.join("\x00") !== right.join("\x00")) report(`header.${field}`, left, right, reason);
  };
  scalar("keyboardId", a.keyboardId, b.keyboardId, "keyboard ID differs");
  scalar("name", a.name, b.name, "display name differs");
  strings("bcp47", [...a.bcp47].sort(), [...b.bcp47].sort(), "BCP47 language tag set differs");
  scalar("copyright", a.copyright, b.copyright, "copyright string differs");
  scalar("version", a.version, b.version, "version string differs");
  strings("targets", [...a.targets].sort(), [...b.targets].sort(), "target platform set differs");
  // KMN processes store directives in declaration order.
  strings(
    "storeDirectives",
    a.storeDirectives,
    b.storeDirectives,
    "file-level store directives differ (order is significant)",
  );
  // entryPoints: the FR-004 begin entry-point set. A keyboard with more than one entry group
  // must round-trip without the emitter rebuilding a single entry.
  const entryA = a.entryPoints;
  const entryB = b.entryPoints;
  scalar("entryPoints.main", entryA?.main, entryB?.main, "begin entry group differs");
  scalar(
    "entryPoints.newContext",
    entryA?.newContext ?? false,
    entryB?.newContext ?? false,
    "NewContext entry-point presence differs",
  );
  scalar(
    "entryPoints.postKeystroke",
    entryA?.postKeystroke ?? false,
    entryB?.postKeystroke ?? false,
    "PostKeystroke entry-point presence differs",
  );
}

// Keys of the element kinds that read alike in stores, contexts and outputs. Names are verbatim:
// fidelity keying must NOT case-fold — dk(Semicolon) vs dk(semicolon) is a difference this
// oracle exists to catch (#2238 ruling D2).
function sharedKey(el: StoreItem | ContextElement | OutputElement): string | undefined {
  switch (el.kind) {
    case "char":
      return `char:${el.value}`;
    case "deadkey":
      return `dk:${el.id}`;
    case "namedDeadkey":
      return `dkn:${el.name}`;
    case "raw":
      return `raw:${el.text}`;
    case "outs":
      return `outs:${el.storeRef}`;
    case "context":
      return `ctx:${el.offset}`;
    case "index":
      return `index:${el.storeRef}:${el.offset}`;
    default:
      return undefined;
  }
}

function storeItemKey(item: StoreItem): string {
  const shared = sharedKey(item);
  if (shared !== undefined) return shared;
  if (item.kind === "vkey") return `vkey:${item.name}`;
  return item.kind === "any" ? "any" : JSON.stringify(item);
}

function contextKey(el: ContextElement): string {
  const shared = sharedKey(el);
  if (shared !== undefined) return shared;
  switch (el.kind) {
    case "vkey":
      // Modifier order is not significant.
      return `vkey:${el.name}|${[...el.modifiers].sort().join("+")}`;
    case "any":
    case "notany":
      return `${el.kind}:${el.storeRef}`;
    case "baselayout":
    case "platform":
      return `${el.kind}:${el.value}`;
    case "if":
      return `if:${el.store}=${el.value}`;
    default:
      return JSON.stringify(el);
  }
}

function outputKey(el: OutputElement): string {
  const shared = sharedKey(el);
  if (shared !== undefined) return shared;
  switch (el.kind) {
    case "beep":
    case "nul":
    case "return":
      return el.kind;
    case "useGroup":
      return `useGroup:${el.groupName}`;
    case "layer":
      return `layer:${el.value}`;
    case "set":
      return `set:${el.storeRef}=[${el.value.map(outputKey).join(",")}]`;
    case "save":
    case "reset":
    case "call":
      return `${el.kind}:${el.storeRef}`;
    default:
      return JSON.stringify(el);
  }
}

// Ordered comparison by key; a length mismatch is one difference and ends the comparison.
function compareElements<T>(
  a: readonly T[],
  b: readonly T[],
  path: string,
  noun: string,
  key: (el: T) => string,
  report: Report,
): void {
  if (a.length !== b.length) {
    report(path, a, b, `${noun} count differs`);
    return;
  }
  a.forEach((el, i) => {
    const other = b[i] as T;
    if (key(el) !== key(other)) report(`${path}[${i}]`, el, other, `${noun} differs`);
  });
}

function compareStores(a: IRStore[], b: IRStore[], report: Report): void {
  // Stores are looked up by name, so declaration order carries no meaning.
  const left = sortedBy(a, (store) => store.name);
  const right = sortedBy(b, (store) => store.name);
  if (left.length !== right.length) {
    report("stores", left.map((s) => s.name), right.map((s) => s.name), "store count differs");
    return;
  }
  left.forEach((store, i) => {
    const other = right[i] as IRStore;
    const path = `stores[name=${JSON.stringify(store.name)}]`;
    if (store.name !== other.name) {
      report(path, store.name, other.name, "store name differs after sorting");
      return;
    }
    const system = store.isSystem ?? false;
    const otherSystem = other.isSystem ?? false;
    if (system !== otherSystem) report(`${path}.isSystem`, system, otherSystem, "system-store flag differs");
    compareTargetSelector(store, other, path, report);
    compareElements(store.items, other.items, `${path}.items`, "store item", storeItemKey, report);
  });
}

function compareTargetSelector(
  a: { targetSelector?: unknown },
  b: { targetSelector?: unknown },
  path: string,
  report: Report,
): void {
  if ((a.targetSelector ?? undefined) !== (b.targetSelector ?? undefined)) {
    report(`${path}.targetSelector`, a.targetSelector, b.targetSelector, "target-selector differs");
  }
}

function compareRule(a: IRRule, b: IRRule, path: string, report: Report): void {
  compareElements(a.context, b.context, `${path}.context`, "context element", contextKey, report);
  compareElements(a.output, b.output, `${path}.output`, "output element", outputKey, report);
  const matchKind = (rule: IRRule): "match" | "nomatch" | undefined => {
    const kind = ruleLhsKind(rule);
    return kind === "input" ? undefined : kind;
  };
  if (matchKind(a) !== matchKind(b)) {
    report(`${path}.matchKind`, matchKind(a), matchKind(b), "match/nomatch kind differs");
  }
  compareTargetSelector(a, b, path, report);
  // trailingComment, ownedByPattern and ownedByBehaviour are intentionally NOT compared
  // (ownedByBehaviour: spec 076 FR-002, decided in T006).
}

// Group order and rule order are both significant (KMN applies the first matching rule).
function compareGroups(a: IRGroup[], b: IRGroup[], report: Report): void {
  if (a.length !== b.length) {
    report("groups", a.map((g) => g.name), b.map((g) => g.name), "group count differs");
    return;
  }
  a.forEach((group, i) => {
    const other = b[i] as IRGroup;
    const path = `groups[${i}](name=${JSON.stringify(group.name)})`;
    if (group.name !== other.name) report(`${path}.name`, group.name, other.name, "group name differs");
    if ((group.usingKeys ?? false) !== (other.usingKeys ?? false)) {
      report(
        `${path}.usingKeys`,
        group.usingKeys,
        other.usingKeys,
        "usingKeys flag differs (affects whether context conditions fire)",
      );
    }
    if ((group.readonly ?? false) !== (other.readonly ?? false)) {
      report(`${path}.readonly`, group.readonly, other.readonly, "readonly flag differs");
    }
    const rules: IRRule[] = group.rules ?? [];
    const otherRules: IRRule[] = other.rules ?? [];
    if (rules.length !== otherRules.length) {
      report(`${path}.rules`, rules.length, otherRules.length, "rule count differs");
      return;
    }
    rules.forEach((rule, r) => compareRule(rule, otherRules[r] as IRRule, `${path}.rules[${r}]`, report));
  });
}

// Per spec §14 D8 raw fragments are preserved verbatim, so text equality is the right check.
function compareRaw(a: RawKmnFragment[], b: RawKmnFragment[], report: Report): void {
  const left = sortedBy(a, (fragment) => fragment.sourceText);
  const right = sortedBy(b, (fragment) => fragment.sourceText);
  if (left.length !== right.length) {
    report("raw", left.length, right.length, "raw fragment count differs");
    return;
  }
  left.forEach((fragment, i) => {
    const other = right[i] as RawKmnFragment;
    if (fragment.sourceText !== other.sourceText) {
      report(`raw[${i}].sourceText`, fragment.sourceText, other.sourceText, "raw fragment source text differs");
    }
    if (fragment.reason !== other.reason) {
      report(`raw[${i}].reason`, fragment.reason, other.reason, "raw fragment opaque-feature reason differs");
    }
  });
}

// Deep comparison of the JSON form with the top-level `nodeIds` left out.
function compareIgnoringNodeIds<T extends { nodeIds?: unknown }>(
  a: T | undefined,
  b: T | undefined,
  path: string,
  report: Report,
  [presenceReason, differReason]: readonly [string, string],
): void {
  if (a === undefined && b === undefined) return;
  if (a === undefined || b === undefined) {
    report(path, a, b, presenceReason);
    return;
  }
  const json = (value: T): string => JSON.stringify({ ...value, nodeIds: undefined });
  if (json(a) !== json(b)) report(path, a, b, differReason);
}

function compareRecognizedPatterns(a: Pattern[], b: Pattern[], report: Report): void {
  const left = sortedBy(a, (pattern) => pattern.id).map((pattern) => pattern.id);
  const right = sortedBy(b, (pattern) => pattern.id).map((pattern) => pattern.id);
  if (left.length !== right.length) {
    report("recognizedPatterns", left, right, "recognized pattern count differs");
    return;
  }
  left.forEach((id, i) => {
    if (id !== right[i]) report(`recognizedPatterns[${i}].id`, id, right[i], "recognized pattern id differs");
  });
}
