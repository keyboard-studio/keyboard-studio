import type { KeyboardIR, IRHeader, IRRule, StoreItem, ContextElement, OutputElement } from "./keyboard-ir";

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
type ElementKeys = Record<string, (el: LooseElement) => string>;

function sortedPair<T>(a: T[], b: T[], key: (item: T) => string): [T[], T[]] {
  const byKey = (x: T, y: T) => key(x).localeCompare(key(y));
  return [[...a].sort(byKey), [...b].sort(byKey)];
}

const sameWhenSet = (x: unknown, y: unknown) => (x ?? undefined) === (y ?? undefined);

// Runs `each` on every positional pair, or only `mismatch` when the lengths differ.
function pairwise<T>(a: T[], b: T[], mismatch: () => void, each: (x: T, y: T, i: number) => void): void {
  if (a.length !== b.length) mismatch();
  else for (let i = 0; i < a.length; i++) each(a[i]!, b[i]!, i);
}

const normModifiers = (mods: string[]) => [...mods].sort().join("+");
const indexKey = (el: LooseElement) => `index:${el.storeRef}:${el.offset}`;

// Two elements of one family are the same when their keys match. A kind the family lacks keys by its JSON.
const COMMON_KEYS: ElementKeys = {
  char: (el) => `char:${el.value}`,
  deadkey: (el) => `dk:${el.id}`,
  raw: (el) => `raw:${el.text}`,
};
const STORE_ITEM_KEYS: ElementKeys = {
  ...COMMON_KEYS,
  vkey: (el) => `vkey:${el.name}`,
  any: () => "any",
};
const CONTEXT_KEYS: ElementKeys = {
  ...COMMON_KEYS,
  // Modifier order is not significant.
  vkey: (el) => `vkey:${el.name}|${normModifiers(el.modifiers as string[])}`,
  any: (el) => `any:${el.storeRef}`,
  notany: (el) => `notany:${el.storeRef}`,
  context: (el) => `ctx:${el.offset}`,
  index: indexKey,
  baselayout: (el) => `baselayout:${el.value}`,
};
const OUTPUT_KEYS: ElementKeys = {
  ...COMMON_KEYS,
  beep: () => "beep",
  index: indexKey,
  outs: (el) => `outs:${el.storeRef}`,
  useGroup: (el) => `useGroup:${el.groupName}`,
};

function compareElements(
  a: Element[],
  b: Element[],
  path: string,
  noun: string,
  keys: ElementKeys,
  report: Report,
): void {
  const keyOf = (el: Element) => (Object.hasOwn(keys, el.kind) ? keys[el.kind]!(el) : JSON.stringify(el));
  pairwise(
    a,
    b,
    () => report(path, a, b, `${noun} count differs`),
    (x, y, i) => {
      if (keyOf(x) !== keyOf(y)) report(`${path}[${i}]`, x, y, `${noun} differs`);
    },
  );
}

function compareHeader(a: IRHeader, b: IRHeader, report: Report): void {
  const scalar = (field: "keyboardId" | "name" | "copyright" | "version", reason: string) => {
    if (a[field] !== b[field]) report(`header.${field}`, a[field], b[field], reason);
  };
  const list = (field: string, x: string[], y: string[], reason: string) => {
    if (x.join("\0") !== y.join("\0")) report(`header.${field}`, x, y, reason);
  };
  scalar("keyboardId", "keyboard ID differs");
  scalar("name", "display name differs");
  list("bcp47", [...a.bcp47].sort(), [...b.bcp47].sort(), "BCP47 language tag set differs");
  scalar("copyright", "copyright string differs");
  scalar("version", "version string differs");
  list("targets", [...a.targets].sort(), [...b.targets].sort(), "target platform set differs");
  list(
    "storeDirectives",
    a.storeDirectives,
    b.storeDirectives,
    "file-level store directives differ (order is significant)",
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

// Compares keyboard behaviour only and collects every difference. Ignored: origin, nodeIds, comments,
// trailing comments, ownedByPattern, and the order of stores, raw fragments, bcp47 tags and targets.
export function assertSemanticEquivalence(a: KeyboardIR, b: KeyboardIR): SemanticEquivalenceResult {
  const differences: SemanticDifference[] = [];
  const report: Report = (path, x, y, reason) => {
    differences.push({ path, a: x, b: y, reason });
  };

  compareHeader(a.header, b.header, report);

  const [storesA, storesB] = sortedPair(a.stores, b.stores, (s) => s.name);
  pairwise(
    storesA,
    storesB,
    () => report("stores", storesA.map((s) => s.name), storesB.map((s) => s.name), "store count differs"),
    (x, y) => {
      const path = `stores[name=${JSON.stringify(x.name)}]`;
      if (x.name !== y.name) {
        report(path, x.name, y.name, "store name differs after sorting");
        return;
      }
      const systemX = x.isSystem ?? false;
      const systemY = y.isSystem ?? false;
      if (systemX !== systemY) report(`${path}.isSystem`, systemX, systemY, "system-store flag differs");
      if (!sameWhenSet(x.targetSelector, y.targetSelector)) {
        report(`${path}.targetSelector`, x.targetSelector, y.targetSelector, "target-selector differs");
      }
      compareElements(x.items, y.items, `${path}.items`, "store item", STORE_ITEM_KEYS, report);
    },
  );

  pairwise(
    a.groups,
    b.groups,
    () => report("groups", a.groups.map((g) => g.name), b.groups.map((g) => g.name), "group count differs"),
    (x, y, i) => {
      const path = `groups[${i}](name=${JSON.stringify(x.name)})`;
      if (x.name !== y.name) report(`${path}.name`, x.name, y.name, "group name differs");
      if ((x.usingKeys ?? false) !== (y.usingKeys ?? false)) {
        report(
          `${path}.usingKeys`,
          x.usingKeys,
          y.usingKeys,
          "usingKeys flag differs (affects whether context conditions fire)",
        );
      }
      if ((x.readonly ?? false) !== (y.readonly ?? false)) {
        report(`${path}.readonly`, x.readonly, y.readonly, "readonly flag differs");
      }
      const rulesX = x.rules ?? [];
      const rulesY = y.rules ?? [];
      pairwise(
        rulesX,
        rulesY,
        () => report(`${path}.rules`, rulesX.length, rulesY.length, "rule count differs"),
        (ruleX, ruleY, j) => compareRule(ruleX, ruleY, `${path}.rules[${j}]`, report),
      );
    },
  );

  const [rawA, rawB] = sortedPair(a.raw, b.raw, (r) => r.sourceText);
  pairwise(
    rawA,
    rawB,
    () => report("raw", rawA.length, rawB.length, "raw fragment count differs"),
    (x, y, i) => {
      if (x.sourceText !== y.sourceText) {
        report(`raw[${i}].sourceText`, x.sourceText, y.sourceText, "raw fragment source text differs");
      }
      if (x.reason !== y.reason) {
        report(`raw[${i}].reason`, x.reason, y.reason, "raw fragment opaque-feature reason differs");
      }
    },
  );

  const structural = (field: "touchLayout" | "visualKeyboard", missing: string, differs: string) => {
    const x = a[field];
    const y = b[field];
    if (x === undefined && y === undefined) return;
    const json = (value: typeof x) => JSON.stringify(JSON.parse(JSON.stringify({ ...value, nodeIds: undefined })));
    if (x === undefined || y === undefined) report(field, x, y, missing);
    else if (json(x) !== json(y)) report(field, x, y, differs);
  };
  structural(
    "touchLayout",
    "one IR has a touch layout and the other does not",
    "touch layout platforms/layers/keys differ (nodeIds excluded)",
  );
  structural(
    "visualKeyboard",
    "one IR has a visual keyboard and the other does not",
    "visual keyboard layers/keys differ (nodeIds excluded)",
  );

  const [patternsA, patternsB] = sortedPair(a.recognizedPatterns, b.recognizedPatterns, (p) => p.id);
  pairwise(
    patternsA,
    patternsB,
    () =>
      report(
        "recognizedPatterns",
        patternsA.map((p) => p.id),
        patternsB.map((p) => p.id),
        "recognized pattern count differs",
      ),
    (x, y, i) => {
      if (x.id !== y.id) report(`recognizedPatterns[${i}].id`, x.id, y.id, "recognized pattern id differs");
    },
  );

  return { equivalent: differences.length === 0, differences };
}
