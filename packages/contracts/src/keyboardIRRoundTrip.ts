import type { KeyboardIR, IRRule, StoreItem, ContextElement, OutputElement } from "./keyboard-ir";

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

const sortedBy = <T>(items: T[], key: (item: T) => string) =>
  [...items].sort((x, y) => key(x).localeCompare(key(y)));

const sameWhenSet = (x: unknown, y: unknown) => (x ?? undefined) === (y ?? undefined);

// Runs `each` on every positional pair, or only `mismatch` when the lengths differ.
function pairwise<T>(a: T[], b: T[], mismatch: () => void, each: (x: T, y: T, i: number) => void): void {
  if (a.length !== b.length) mismatch();
  else a.forEach((x, i) => each(x, b[i]!, i));
}

// Two elements are the same when their keys match; vkey modifier order is not significant.
function elementKey(el: Element): string {
  switch (el.kind) {
    case "char":
      return `char:${el.value}`;
    case "vkey":
      return "modifiers" in el ? `vkey:${el.name}|${[...el.modifiers].sort().join("+")}` : `vkey:${el.name}`;
    case "deadkey":
      return `dk:${el.id}`;
    case "any":
      return "storeRef" in el ? `any:${el.storeRef}` : "any";
    case "notany":
      return `notany:${el.storeRef}`;
    case "context":
      return `ctx:${el.offset}`;
    case "index":
      return `index:${el.storeRef}:${el.offset}`;
    case "baselayout":
      return `baselayout:${el.value}`;
    case "beep":
      return "beep";
    case "outs":
      return `outs:${el.storeRef}`;
    case "useGroup":
      return `useGroup:${el.groupName}`;
    case "raw":
      return `raw:${el.text}`;
    default:
      return JSON.stringify(el);
  }
}

function compareElements(a: Element[], b: Element[], path: string, noun: string, report: Report): void {
  pairwise(
    a,
    b,
    () => report(path, a, b, `${noun} count differs`),
    (x, y, i) => {
      if (elementKey(x) !== elementKey(y)) report(`${path}[${i}]`, x, y, `${noun} differs`);
    },
  );
}

function compareRule(a: IRRule, b: IRRule, path: string, report: Report): void {
  compareElements(a.context, b.context, `${path}.context`, "context element", report);
  compareElements(a.output, b.output, `${path}.output`, "output element", report);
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

  const scalar = (field: "keyboardId" | "name" | "copyright" | "version", reason: string) => {
    if (a.header[field] !== b.header[field]) report(`header.${field}`, a.header[field], b.header[field], reason);
  };
  const list = (field: "bcp47" | "targets" | "storeDirectives", reason: string, ordered = false) => {
    const normalise = (values: string[]) => (ordered ? values : [...values].sort());
    const x = normalise(a.header[field]);
    const y = normalise(b.header[field]);
    if (x.join("\0") !== y.join("\0")) report(`header.${field}`, x, y, reason);
  };
  scalar("keyboardId", "keyboard ID differs");
  scalar("name", "display name differs");
  list("bcp47", "BCP47 language tag set differs");
  scalar("copyright", "copyright string differs");
  scalar("version", "version string differs");
  list("targets", "target platform set differs");
  list("storeDirectives", "file-level store directives differ (order is significant)", true);

  const storesA = sortedBy(a.stores, (s) => s.name);
  const storesB = sortedBy(b.stores, (s) => s.name);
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
      compareElements(x.items, y.items, `${path}.items`, "store item", report);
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

  const rawA = sortedBy(a.raw, (r) => r.sourceText);
  const rawB = sortedBy(b.raw, (r) => r.sourceText);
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
    const json = (value: typeof x) => JSON.stringify({ ...value, nodeIds: undefined });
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

  const patternsA = sortedBy(a.recognizedPatterns, (p) => p.id);
  const patternsB = sortedBy(b.recognizedPatterns, (p) => p.id);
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
