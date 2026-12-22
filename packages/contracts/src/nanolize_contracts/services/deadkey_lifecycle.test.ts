// validateDeadkeyLifecycle (validator.ts): the deadkey regression guards run
// over a KeyboardIR after a deadkey is defined, renamed, deleted or moved.
// It reports dangling dk(id) references, numeric ids minted by more than one
// rule, and orphaned dk_<hex>_bases / dk_<hex>_output stores.
import { describe, expect, it } from "vitest";
import { validateDeadkeyLifecycle } from "../../validator.js";
import { makeRule } from "../../rule-shape.js";
import type {
  IRGroup,
  IRRule,
  IRStore,
  KeyboardIR,
  RawKmnFragment,
  StoreItem,
} from "../../keyboard-ir.js";
import type { LintFinding } from "../../lintFinding.js";

// ---------------------------------------------------------------------------
// A small keyboard, built the way the codec's parser shapes it
// ---------------------------------------------------------------------------

const USING_KEYS = { usingKeys: true };

function group(name: string, rules: IRRule[]): IRGroup {
  return { nodeId: `group#${name}`, name, usingKeys: true, rules, readonly: false };
}

/** A keyboard with one group, "main", that holds the given rules. */
function keyboard(rules: IRRule[], stores: IRStore[] = [], raw: RawKmnFragment[] = []): KeyboardIR {
  return keyboardOf([group("main", rules)], stores, raw);
}

function keyboardOf(
  groups: IRGroup[],
  stores: IRStore[] = [],
  raw: RawKmnFragment[] = [],
): KeyboardIR {
  return {
    origin: "imported",
    header: {
      keyboardId: "test",
      name: "Test",
      bcp47: [],
      copyright: "",
      version: "1.0",
      targets: [],
      storeDirectives: [],
    },
    stores,
    groups,
    comments: [],
    raw,
    recognizedPatterns: [],
  };
}

/** `+ [KEY] > dk(id)` */
function trigger(nodeId: string, key: string, id: number): IRRule {
  return makeRule(
    {
      nodeId,
      keystroke: { kind: "vkey", name: key, modifiers: [] },
      output: [{ kind: "deadkey", id }],
    },
    USING_KEYS,
  );
}

/** `dk(id) + any(bases) > index(output, 2)` */
function fanout(nodeId: string, id: number, bases: string, output: string): IRRule {
  return makeRule(
    {
      nodeId,
      preContext: [{ kind: "deadkey", id }],
      keystroke: { kind: "any", storeRef: bases },
      output: [{ kind: "index", storeRef: output, offset: 2 }],
    },
    USING_KEYS,
  );
}

/** `dk(id) + [KEY] > 'char'` */
function escapeRule(nodeId: string, id: number, key: string, char: string): IRRule {
  return makeRule(
    {
      nodeId,
      preContext: [{ kind: "deadkey", id }],
      keystroke: { kind: "vkey", name: key, modifiers: [] },
      output: [{ kind: "char", value: char }],
    },
    USING_KEYS,
  );
}

function store(name: string, items: StoreItem[]): IRStore {
  return { nodeId: `store#${name}`, name, items, isSystem: false };
}

function charStore(name: string, chars: string): IRStore {
  return store(
    name,
    [...chars].map((value): StoreItem => ({ kind: "char", value })),
  );
}

/** A whole deadkey: trigger, fan-out, escape and both fan-out stores. */
function cleanCluster(): KeyboardIR {
  return keyboard(
    [
      trigger("r1", "K_QUOTE", 1),
      fanout("r2", 1, "dk_0001_bases", "dk_0001_output"),
      escapeRule("r3", 1, "K_QUOTE", "'"),
    ],
    [charStore("dk_0001_bases", "aeiou"), charStore("dk_0001_output", "áéíóú")],
  );
}

// ---------------------------------------------------------------------------
// The findings the validator writes
// ---------------------------------------------------------------------------

function dangling(hex: string): LintFinding {
  return {
    code: "KM_ERROR_DANGLING_DEADKEY_REFERENCE",
    severity: "error",
    layer: "A",
    message:
      `dk(${hex}) is referenced but never produced: no rule outputs dk(${hex}), ` +
      "so the reference can never resolve at runtime.",
    hint: `Add a trigger rule '+ [KEY] > dk(${hex})' for this id, or remove the dangling reference.`,
  };
}

function duplicate(hex: string, count: number): LintFinding {
  return {
    code: "KM_WARN_DUPLICATE_DEADKEY_ID",
    severity: "warning",
    layer: "A",
    message:
      `dk(${hex}) is produced by ${count} rules; every trigger arms the same deadkey state, ` +
      "and the inventory lists this as one deadkey. This is legal KMN — but if these were " +
      "meant to be different deadkeys, they share a state.",
    hint:
      "If every trigger should arm the same deadkey, no action is needed. If they were meant " +
      "to be different deadkeys, re-assign a fresh id to one (spec 083 rename) and give it " +
      "its own fan-out stores.",
  };
}

function orphaned(storeName: string, hex: string): LintFinding {
  return {
    code: "KM_ERROR_ORPHANED_DEADKEY_STORE",
    severity: "error",
    layer: "A",
    message:
      `Store '${storeName}' looks like a deadkey fan-out store, but no rule references ` +
      `dk(${hex}); it is orphaned dead weight.`,
    hint: `Delete '${storeName}' (spec 083 delete removes the whole entity), or reattach it to a live deadkey.`,
  };
}

// ---------------------------------------------------------------------------

describe("validateDeadkeyLifecycle — clean keyboards", () => {
  it("returns an empty list for a keyboard with no rules and no stores", () => {
    expect(validateDeadkeyLifecycle(keyboard([]))).toEqual([]);
  });

  it("returns an empty list for a keyboard that has no group at all", () => {
    expect(validateDeadkeyLifecycle(keyboardOf([]))).toEqual([]);
    // Stores are still read when there is no group.
    expect(validateDeadkeyLifecycle(keyboardOf([], [charStore("dk_0001_bases", "a")]))).toEqual([
      orphaned("dk_0001_bases", "0001"),
    ]);
  });

  it("returns an empty list for a keyboard without deadkeys", () => {
    const plain = makeRule(
      {
        nodeId: "r1",
        keystroke: { kind: "vkey", name: "K_A", modifiers: ["SHIFT"] },
        output: [{ kind: "char", value: "A" }],
      },
      USING_KEYS,
    );

    expect(validateDeadkeyLifecycle(keyboard([plain], [charStore("vowels", "aeiou")]))).toEqual([]);
  });

  it("returns an empty list for a whole deadkey cluster", () => {
    expect(validateDeadkeyLifecycle(cleanCluster())).toEqual([]);
  });

  it("returns an empty list for a trigger that nothing consumes yet", () => {
    expect(validateDeadkeyLifecycle(keyboard([trigger("r1", "K_QUOTE", 1)]))).toEqual([]);
  });
});

describe("validateDeadkeyLifecycle — dangling references", () => {
  it("reports a deadkey consumed in a rule context that no rule produces", () => {
    const ir = keyboard(
      [fanout("r1", 9, "b", "o")],
      [charStore("b", "a"), charStore("o", "á")],
    );

    expect(validateDeadkeyLifecycle(ir)).toEqual([dangling("0009")]);
  });

  it("reports a deadkey listed in a store that no rule produces", () => {
    const ir = keyboard([], [store("weird", [{ kind: "deadkey", id: 11 }])]);

    expect(validateDeadkeyLifecycle(ir)).toEqual([dangling("000b")]);
  });

  it("accepts a store reference to a deadkey that a rule produces", () => {
    const ir = keyboard(
      [trigger("r1", "K_QUOTE", 11)],
      [store("weird", [{ kind: "char", value: "x" }, { kind: "deadkey", id: 11 }])],
    );

    expect(validateDeadkeyLifecycle(ir)).toEqual([]);
  });

  it("reports an id once however often it is referenced", () => {
    const ir = keyboard(
      [fanout("r1", 9, "b", "o"), escapeRule("r2", 9, "K_QUOTE", "'")],
      [
        charStore("b", "a"),
        charStore("o", "á"),
        store("again", [{ kind: "deadkey", id: 9 }, { kind: "deadkey", id: 9 }]),
      ],
    );

    expect(validateDeadkeyLifecycle(ir)).toEqual([dangling("0009")]);
  });

  it("reports several dangling ids in ascending order of id", () => {
    const ir = keyboard(
      [escapeRule("r1", 0x10, "K_A", "a"), escapeRule("r2", 2, "K_B", "b")],
      [store("refs", [{ kind: "deadkey", id: 0x100 }, { kind: "deadkey", id: 1 }])],
    );

    expect(validateDeadkeyLifecycle(ir)).toEqual([
      dangling("0001"),
      dangling("0002"),
      dangling("0010"),
      dangling("0100"),
    ]);
  });

  it("only reports the id that is missing its producer", () => {
    const ir = keyboard([
      trigger("r1", "K_QUOTE", 1),
      escapeRule("r2", 1, "K_QUOTE", "'"),
      escapeRule("r3", 2, "K_QUOTE", "'"),
    ]);

    expect(validateDeadkeyLifecycle(ir)).toEqual([dangling("0002")]);
  });

  it("writes the id as lower-case hex of at least four digits", () => {
    const zero = keyboard([escapeRule("r1", 0, "K_A", "a")]);
    const letters = keyboard([escapeRule("r1", 0xbeef, "K_A", "a")]);
    const fourDigitsMax = keyboard([escapeRule("r1", 0xffff, "K_A", "a")]);
    const fiveDigits = keyboard([escapeRule("r1", 0x1f600, "K_A", "a")]);

    expect(validateDeadkeyLifecycle(zero)).toEqual([dangling("0000")]);
    expect(validateDeadkeyLifecycle(letters)).toEqual([dangling("beef")]);
    expect(validateDeadkeyLifecycle(fourDigitsMax)).toEqual([dangling("ffff")]);
    expect(validateDeadkeyLifecycle(fiveDigits)).toEqual([dangling("1f600")]);
  });
});

describe("validateDeadkeyLifecycle — duplicate ids", () => {
  it("warns when two rules produce the same deadkey id", () => {
    const ir = keyboard([trigger("r1", "K_A", 0xbeef), trigger("r2", "K_B", 0xbeef)]);

    expect(validateDeadkeyLifecycle(ir)).toEqual([duplicate("beef", 2)]);
  });

  it("does not warn for one producing rule per id", () => {
    const ir = keyboard([trigger("r1", "K_A", 1), trigger("r2", "K_B", 2)]);

    expect(validateDeadkeyLifecycle(ir)).toEqual([]);
  });

  it("counts every producing rule in the one warning", () => {
    const ir = keyboard([
      trigger("r1", "K_A", 7),
      trigger("r2", "K_B", 7),
      trigger("r3", "K_C", 7),
    ]);

    expect(validateDeadkeyLifecycle(ir)).toEqual([duplicate("0007", 3)]);
  });

  it("counts producing rules across groups", () => {
    const ir = keyboardOf([
      group("main", [trigger("r1", "K_A", 7)]),
      group("second", [trigger("r2", "K_B", 7)]),
    ]);

    expect(validateDeadkeyLifecycle(ir)).toEqual([duplicate("0007", 2)]);
  });

  it("warns for each duplicated id in ascending order of id", () => {
    const ir = keyboard([
      trigger("r1", "K_A", 0x20),
      trigger("r2", "K_B", 3),
      trigger("r3", "K_C", 0x20),
      trigger("r4", "K_D", 3),
      trigger("r5", "K_E", 5),
    ]);

    expect(validateDeadkeyLifecycle(ir)).toEqual([duplicate("0003", 2), duplicate("0020", 2)]);
  });

  it("gives a duplicate the severity warning, not error", () => {
    const ir = keyboard([trigger("r1", "K_A", 1), trigger("r2", "K_B", 1)]);

    const findings = validateDeadkeyLifecycle(ir);

    expect(findings).toHaveLength(1);
    expect(findings.map((f) => f.severity)).toEqual(["warning"]);
    expect(findings.map((f) => f.layer)).toEqual(["A"]);
  });
});

describe("validateDeadkeyLifecycle — orphaned fan-out stores", () => {
  it("reports both fan-out stores of a deadkey no rule references, in store order", () => {
    const ir = keyboard(
      [],
      [charStore("dk_00ff_bases", "a"), charStore("dk_00ff_output", "á")],
    );

    expect(validateDeadkeyLifecycle(ir)).toEqual([
      orphaned("dk_00ff_bases", "00ff"),
      orphaned("dk_00ff_output", "00ff"),
    ]);
  });

  it("follows the order of the stores, not of their ids", () => {
    const ir = keyboard(
      [],
      [charStore("dk_0020_output", "á"), charStore("dk_0003_bases", "a")],
    );

    expect(validateDeadkeyLifecycle(ir)).toEqual([
      orphaned("dk_0020_output", "0020"),
      orphaned("dk_0003_bases", "0003"),
    ]);
  });

  it("reads the id from the store name as hex, in either case and any width", () => {
    const ir = keyboard(
      [],
      [
        charStore("dk_00FF_bases", "a"),
        charStore("dk_ff_output", "á"),
        charStore("dk_1F600_bases", "a"),
      ],
    );

    expect(validateDeadkeyLifecycle(ir)).toEqual([
      orphaned("dk_00FF_bases", "00ff"),
      orphaned("dk_ff_output", "00ff"),
      orphaned("dk_1F600_bases", "1f600"),
    ]);
  });

  it("accepts fan-out stores whose deadkey a rule produces", () => {
    const ir = keyboard(
      [trigger("r1", "K_QUOTE", 0xff)],
      [charStore("dk_00ff_bases", "a"), charStore("dk_00ff_output", "á")],
    );

    expect(validateDeadkeyLifecycle(ir)).toEqual([]);
  });

  it("accepts a fan-out store whose id is written in another width than the rule's", () => {
    const ir = keyboard([trigger("r1", "K_QUOTE", 0xff)], [charStore("dk_FF_bases", "a")]);

    expect(validateDeadkeyLifecycle(ir)).toEqual([]);
  });

  it("counts a deadkey consumed in a rule context as a reference to its stores", () => {
    const ir = keyboard(
      [fanout("r1", 0xff, "dk_00ff_bases", "dk_00ff_output")],
      [charStore("dk_00ff_bases", "a"), charStore("dk_00ff_output", "á")],
    );

    // The stores are live; the deadkey itself has no producer.
    expect(validateDeadkeyLifecycle(ir)).toEqual([dangling("00ff")]);
  });

  it("does not count a reference from a store item as a rule reference", () => {
    const ir = keyboard(
      [],
      [charStore("dk_00ff_bases", "a"), store("refs", [{ kind: "deadkey", id: 0xff }])],
    );

    expect(validateDeadkeyLifecycle(ir)).toEqual([
      dangling("00ff"),
      orphaned("dk_00ff_bases", "00ff"),
    ]);
  });

  it("reports only the stores of the deadkey that is gone", () => {
    const ir = keyboard(
      [
        trigger("r1", "K_QUOTE", 1),
        fanout("r2", 1, "dk_0001_bases", "dk_0001_output"),
        escapeRule("r3", 1, "K_QUOTE", "'"),
      ],
      [
        charStore("dk_0001_bases", "aeiou"),
        charStore("dk_0001_output", "áéíóú"),
        charStore("dk_0002_bases", "a"),
        charStore("dk_0002_output", "á"),
      ],
    );

    expect(validateDeadkeyLifecycle(ir)).toEqual([
      orphaned("dk_0002_bases", "0002"),
      orphaned("dk_0002_output", "0002"),
    ]);
  });

  it.each([
    { name: "dk_notes" },
    { name: "dk_00ff_extra" },
    { name: "dk_00ff_bases2" },
    { name: "xdk_00ff_bases" },
    { name: "dk_00ff" },
    { name: "dk__bases" },
    { name: "dk_00gg_bases" },
    { name: "DK_00ff_bases" },
    { name: "dk_00ff_BASES" },
    { name: "acuteK" },
  ])("ignores the store name $name, which is not shaped like a fan-out store", ({ name }) => {
    const named = keyboard([], [charStore(name, "abc")]);
    // The same keyboard with a fan-out store: the validator does look at stores.
    const withFanoutStore = keyboard(
      [],
      [charStore(name, "abc"), charStore("dk_00ff_bases", "a")],
    );

    expect(validateDeadkeyLifecycle(named)).toEqual([]);
    expect(validateDeadkeyLifecycle(withFanoutStore)).toEqual([orphaned("dk_00ff_bases", "00ff")]);
  });
});

describe("validateDeadkeyLifecycle — stores claimed by a named deadkey", () => {
  const hexSlugStores = (): IRStore[] => [
    charStore("dk_cafe_bases", "a"),
    charStore("dk_cafe_output", "á"),
  ];

  it("reports hex-named stores that no rule claims", () => {
    expect(validateDeadkeyLifecycle(keyboard([], hexSlugStores()))).toEqual([
      orphaned("dk_cafe_bases", "cafe"),
      orphaned("dk_cafe_output", "cafe"),
    ]);
  });

  it("accepts stores claimed by a typed named-deadkey fan-out rule", () => {
    const namedFanout = makeRule(
      {
        nodeId: "r1",
        preContext: [{ kind: "namedDeadkey", name: "café" }],
        keystroke: { kind: "any", storeRef: "dk_cafe_bases" },
        output: [{ kind: "index", storeRef: "dk_cafe_output", offset: 2 }],
      },
      USING_KEYS,
    );

    expect(validateDeadkeyLifecycle(keyboard([namedFanout], hexSlugStores()))).toEqual([]);
  });

  it("accepts only the stores the named fan-out rule names", () => {
    const namedFanout = makeRule(
      {
        nodeId: "r1",
        preContext: [{ kind: "namedDeadkey", name: "café" }],
        keystroke: { kind: "any", storeRef: "dk_cafe_bases" },
        output: [{ kind: "index", storeRef: "accented", offset: 2 }],
      },
      USING_KEYS,
    );
    const stores = [...hexSlugStores(), charStore("accented", "á")];

    expect(validateDeadkeyLifecycle(keyboard([namedFanout], stores))).toEqual([
      orphaned("dk_cafe_output", "cafe"),
    ]);
  });

  it("accepts stores claimed by a named-deadkey fragment kept as raw source", () => {
    const fragment: RawKmnFragment = {
      nodeId: "raw:1",
      origin: "imported",
      reason: "named-deadkey",
      sourceText: "dk(café) + any(dk_cafe_bases) > index(dk_cafe_output, 2)",
    };

    expect(validateDeadkeyLifecycle(keyboard([], hexSlugStores(), [fragment]))).toEqual([]);
  });

  it("does not accept the claim of a raw fragment kept for another reason", () => {
    const fragment: RawKmnFragment = {
      nodeId: "raw:1",
      origin: "imported",
      reason: "unsupported-statement",
      sourceText: "dk(café) + any(dk_cafe_bases) > index(dk_cafe_output, 2)",
    };

    expect(validateDeadkeyLifecycle(keyboard([], hexSlugStores(), [fragment]))).toEqual([
      orphaned("dk_cafe_bases", "cafe"),
      orphaned("dk_cafe_output", "cafe"),
    ]);
  });

  it("does not accept a named-deadkey fragment that is no fan-out rule", () => {
    const fragment: RawKmnFragment = {
      nodeId: "raw:1",
      origin: "imported",
      reason: "named-deadkey",
      sourceText: "+ [K_QUOTE] > dk(café)",
    };

    expect(validateDeadkeyLifecycle(keyboard([], hexSlugStores(), [fragment]))).toEqual([
      orphaned("dk_cafe_bases", "cafe"),
      orphaned("dk_cafe_output", "cafe"),
    ]);
  });
});

describe("validateDeadkeyLifecycle — several kinds at once", () => {
  function troubled(): KeyboardIR {
    return keyboard(
      [
        // dk(0005) is produced twice.
        trigger("r1", "K_A", 5),
        trigger("r2", "K_B", 5),
        // dk(0002) is consumed but never produced.
        escapeRule("r3", 2, "K_C", "c"),
      ],
      [
        // dk(0009) has stores but no rule.
        charStore("dk_0009_bases", "a"),
        charStore("dk_0005_bases", "a"),
        charStore("dk_0002_output", "á"),
      ],
    );
  }

  it("lists dangling references first, then duplicates, then orphaned stores", () => {
    expect(validateDeadkeyLifecycle(troubled())).toEqual([
      dangling("0002"),
      duplicate("0005", 2),
      orphaned("dk_0009_bases", "0009"),
    ]);
  });

  it("does not change the keyboard it reads and answers the same again", () => {
    const ir = troubled();

    const first = validateDeadkeyLifecycle(ir);
    const second = validateDeadkeyLifecycle(ir);

    // Still the keyboard as it was built.
    expect(ir).toEqual(troubled());
    expect(first).toHaveLength(3);
    expect(second).toEqual(first);
  });

  it("answers with a new list on every call", () => {
    const ir = troubled();

    const first = validateDeadkeyLifecycle(ir);
    first.splice(0);

    expect(validateDeadkeyLifecycle(ir)).toHaveLength(3);
  });

  it("is clean for the same keyboard once it is repaired", () => {
    const repaired = keyboard(
      [
        // One producer for dk(0005), and a producer for dk(0002).
        trigger("r1", "K_A", 5),
        trigger("r4", "K_C", 2),
        escapeRule("r3", 2, "K_C", "c"),
      ],
      [charStore("dk_0005_bases", "a"), charStore("dk_0002_output", "á")],
    );

    expect(validateDeadkeyLifecycle(troubled())).toHaveLength(3);
    expect(validateDeadkeyLifecycle(repaired)).toEqual([]);
  });
});
