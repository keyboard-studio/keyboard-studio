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

export interface SemanticDifference {
  path: string;
  a: unknown;
  b: unknown;
  reason: string;
}

export interface SemanticEquivalenceResult {
  equivalent: boolean;
  differences: ReadonlyArray<SemanticDifference>;
}

type Report = (path: string, a: unknown, b: unknown, reason: string) => void;
type Element = StoreItem | ContextElement | OutputElement;
type LooseElement = Record<string, unknown>;
type KeyOf = (el: LooseElement) => string;
type ElementKeys = Map<unknown, KeyOf>;

// Parameter and comparator names below are the ones the engine quotes in its TypeErrors for malformed IRs.
function sortBoth<T>(a: T[], b: T[], compare: (x: T, y: T) => number): [T[], T[]] {
  return [[...a].sort(compare), [...b].sort(compare)];
}

const sameWhenSet = (x: unknown, y: unknown) => (x ?? undefined) === (y ?? undefined);

// Runs `each` on every positional pair, or only `mismatch` when the lengths differ.
function pairwise<T>(a: T[], b: T[], mismatch: () => void, each: (x: T, y: T, i: number) => void): void {
  if (a.length !== b.length) mismatch();
  else for (let i = 0; i < a.length; i++) each(a[i]!, b[i]!, i);
}

const normModifiers = (mods: string[]) => [...mods].sort().join("+");
const indexKey: KeyOf = (el) => `index:${el.storeRef}:${el.offset}`;

// Two elements of one family are the same when their keys match. A kind the family lacks keys by its JSON.
const COMMON_KEYS: [string, KeyOf][] = [
  ["char", (el) => `char:${el.value}`],
  ["deadkey", (el) => `dk:${el.id}`],
  ["raw", (el) => `raw:${el.text}`],
];
const STORE_ITEM_KEYS: ElementKeys = new Map<unknown, KeyOf>([
  ...COMMON_KEYS,
  ["vkey", (el) => `vkey:${el.name}`],
  ["any", () => "any"],
]);
const CONTEXT_KEYS: ElementKeys = new Map<unknown, KeyOf>([
  ...COMMON_KEYS,
  // Modifier order is not significant.
  ["vkey", (el) => `vkey:${el.name}|${normModifiers(el.modifiers as string[])}`],
  ["any", (el) => `any:${el.storeRef}`],
  ["notany", (el) => `notany:${el.storeRef}`],
  ["context", (el) => `ctx:${el.offset}`],
  ["index", indexKey],
  ["baselayout", (el) => `baselayout:${el.value}`],
]);
const OUTPUT_KEYS: ElementKeys = new Map<unknown, KeyOf>([
  ...COMMON_KEYS,
  ["beep", () => "beep"],
  ["index", indexKey],
  ["outs", (el) => `outs:${el.storeRef}`],
  ["useGroup", (el) => `useGroup:${el.groupName}`],
]);

function compareElements(
  a: Element[],
  b: Element[],
  path: string,
  noun: string,
  keys: ElementKeys,
  report: Report,
): void {
  const keyOf = (el: Element): string => {
    const key = keys.get(el.kind);
    return key ? key(el) : JSON.stringify(el);
  };
  pairwise(
    a,
    b,
    () => report(path, a, b, `${noun} count differs`),
    (x, y, i) => {
      if (keyOf(x) !== keyOf(y)) report(`${path}[${i}]`, x, y, `${noun} differs`);
    },
  );
}

function compareStringArray(a: string[], b: string[], path: string, reason: string, report: Report): void {
  if (a.join("\0") !== b.join("\0")) report(path, a, b, reason);
}

function compareHeader(a: IRHeader, b: IRHeader, report: Report): void {
  const scalar = (x: unknown, y: unknown, field: string, reason: string) => {
    if (x !== y) report(`header.${field}`, x, y, reason);
  };
  scalar(a.keyboardId, b.keyboardId, "keyboardId", "keyboard ID differs");
  scalar(a.name, b.name, "name", "display name differs");
  compareStringArray([...a.bcp47].sort(), [...b.bcp47].sort(), "header.bcp47", "BCP47 language tag set differs", report);
  scalar(a.copyright, b.copyright, "copyright", "copyright string differs");
  scalar(a.version, b.version, "version", "version string differs");
  compareStringArray([...a.targets].sort(), [...b.targets].sort(), "header.targets", "target platform set differs", report);
  compareStringArray(
    a.storeDirectives,
    b.storeDirectives,
    "header.storeDirectives",
    "file-level store directives differ (order is significant)",
    report,
  );
}

function compareStores(a: IRStore[], b: IRStore[], report: Report): void {
  const [sortedA, sortedB] = sortBoth(a, b, (x, y) => x.name.localeCompare(y.name));
  pairwise(
    sortedA,
    sortedB,
    () => report("stores", sortedA.map((s) => s.name), sortedB.map((s) => s.name), "store count differs"),
    (sa, sb) => {
      const path = `stores[name=${JSON.stringify(sa.name)}]`;
      if (sa.name !== sb.name) {
        report(path, sa.name, sb.name, "store name differs after sorting");
        return;
      }
      const sysA = sa.isSystem ?? false;
      const sysB = sb.isSystem ?? false;
      if (sysA !== sysB) report(`${path}.isSystem`, sysA, sysB, "system-store flag differs");
      if (!sameWhenSet(sa.targetSelector, sb.targetSelector)) {
        report(`${path}.targetSelector`, sa.targetSelector, sb.targetSelector, "target-selector differs");
      }
      compareElements(sa.items, sb.items, `${path}.items`, "store item", STORE_ITEM_KEYS, report);
    },
  );
}

function compareRule(a: IRRule, b: IRRule, path: string, report: Report): void {
  compareElements(a.context, b.context, `${path}.context`, "context element", CONTEXT_KEYS, report);
  compareElements(a.output, b.output, `${path}.output`, "output element", OUTPUT_KEYS, report);
  if (!sameWhenSet(a.matchKind, b.matchKind)) {
    report(`${path}.matchKind`, a.matchKind, b.matchKind, "match/nomatch kind differs");
  }
  if (!sameWhenSet(a.targetSelector, b.targetSelector)) {
    report(`${path}.targetSelector`, a.targetSelector, b.targetSelector, "target-selector differs");
  }
}

function compareGroups(a: IRGroup[], b: IRGroup[], report: Report): void {
  pairwise(
    a,
    b,
    () => report("groups", a.map((g) => g.name), b.map((g) => g.name), "group count differs"),
    (ga, gb, i) => {
      const path = `groups[${i}](name=${JSON.stringify(ga.name)})`;
      if (ga.name !== gb.name) report(`${path}.name`, ga.name, gb.name, "group name differs");
      if ((ga.usingKeys ?? false) !== (gb.usingKeys ?? false)) {
        report(
          `${path}.usingKeys`,
          ga.usingKeys,
          gb.usingKeys,
          "usingKeys flag differs (affects whether context conditions fire)",
        );
      }
      if ((ga.readonly ?? false) !== (gb.readonly ?? false)) {
        report(`${path}.readonly`, ga.readonly, gb.readonly, "readonly flag differs");
      }
      const ra = ga.rules ?? [];
      const rb = gb.rules ?? [];
      pairwise(
        ra,
        rb,
        () => report(`${path}.rules`, ra.length, rb.length, "rule count differs"),
        (ruleA, ruleB, j) => compareRule(ruleA, ruleB, `${path}.rules[${j}]`, report),
      );
    },
  );
}

function compareRaw(a: RawKmnFragment[], b: RawKmnFragment[], report: Report): void {
  const [sortedA, sortedB] = sortBoth(a, b, (x, y) => x.sourceText.localeCompare(y.sourceText));
  pairwise(
    sortedA,
    sortedB,
    () => report("raw", sortedA.length, sortedB.length, "raw fragment count differs"),
    (ra, rb, i) => {
      if (ra.sourceText !== rb.sourceText) {
        report(`raw[${i}].sourceText`, ra.sourceText, rb.sourceText, "raw fragment source text differs");
      }
      if (ra.reason !== rb.reason) {
        report(`raw[${i}].reason`, ra.reason, rb.reason, "raw fragment opaque-feature reason differs");
      }
    },
  );
}

function compareIgnoringNodeIds<T extends { nodeIds?: unknown }>(
  a: T | undefined,
  b: T | undefined,
  path: string,
  missing: string,
  differs: string,
  report: Report,
): void {
  if (a === undefined && b === undefined) return;
  const json = (v: T) => JSON.stringify(JSON.parse(JSON.stringify({ ...v, nodeIds: undefined })));
  if (a === undefined || b === undefined) report(path, a, b, missing);
  else if (json(a) !== json(b)) report(path, a, b, differs);
}

function compareRecognizedPatterns(a: Pattern[], b: Pattern[], report: Report): void {
  const [sortedA, sortedB] = sortBoth(a, b, (x, y) => x.id.localeCompare(y.id));
  pairwise(
    sortedA,
    sortedB,
    () =>
      report(
        "recognizedPatterns",
        sortedA.map((p) => p.id),
        sortedB.map((p) => p.id),
        "recognized pattern count differs",
      ),
    (pa, pb, i) => {
      if (pa.id !== pb.id) report(`recognizedPatterns[${i}].id`, pa.id, pb.id, "recognized pattern id differs");
    },
  );
}

// Compares keyboard behaviour only and collects every difference. Ignored: origin, nodeIds, comments,
// trailing comments, ownedByPattern, and the order of stores, raw fragments, bcp47 tags and targets.
export function assertSemanticEquivalence(a: KeyboardIR, b: KeyboardIR): SemanticEquivalenceResult {
  const differences: SemanticDifference[] = [];
  const report: Report = (path, x, y, reason) => {
    differences.push({ path, a: x, b: y, reason });
  };
  compareHeader(a.header, b.header, report);
  compareStores(a.stores, b.stores, report);
  compareGroups(a.groups, b.groups, report);
  compareRaw(a.raw, b.raw, report);
  compareIgnoringNodeIds(
    a.touchLayout,
    b.touchLayout,
    "touchLayout",
    "one IR has a touch layout and the other does not",
    "touch layout platforms/layers/keys differ (nodeIds excluded)",
    report,
  );
  compareIgnoringNodeIds(
    a.visualKeyboard,
    b.visualKeyboard,
    "visualKeyboard",
    "one IR has a visual keyboard and the other does not",
    "visual keyboard layers/keys differ (nodeIds excluded)",
    report,
  );
  compareRecognizedPatterns(a.recognizedPatterns, b.recognizedPatterns, report);
  return { equivalent: differences.length === 0, differences };
}
