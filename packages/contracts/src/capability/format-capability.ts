// Format-capability table for the IR hub (spec 116 FR-027 to FR-029b): one row per typed IR
// construct, saying whether reading a format can produce it (import) and whether writing a format
// carries it (export). Planning data only (FR-029): only KMN has an importer and an exporter in
// this repo, plus the LDML exporter (spec 108); the other cells are researched claims with a reference.
import type {
  ContextElement,
  IRGroup,
  IRHeader,
  IRRule,
  IRStore,
  OutputElement,
  RawKmnFragment,
  StoreItem,
} from "../keyboard-ir";

// Prefixed names: contracts already exports an `ImportStatus` (the import report's).
export type CapabilityFormat = "kmn" | "cldr-legacy" | "ldml" | "klc" | "xkb" | "keylayout";
export type CapabilityImportStatus =
  | "produced"
  | "partly-produced"
  | "never-produced"
  | "reported-not-mapped"
  | "n/a";
export type CapabilityExportStatus = "mapped" | "approximated" | "not-carried" | "n/a";

export interface CapabilityCell<S> {
  status: S;
  note: string;
  ref?: string;
}

export interface CapabilityRow {
  /** An IR kind path, e.g. "OutputElement.layer", "IRRule.targetSelector". */
  construct: string;
  import: Partial<Record<CapabilityFormat, CapabilityCell<CapabilityImportStatus>>>;
  export: Partial<Record<CapabilityFormat, CapabilityCell<CapabilityExportStatus>>>;
}

/** A source-format construct with no IR home today (FR-029a). */
export interface UnhomedConstruct {
  format: CapabilityFormat;
  construct: string;
  disposition: "tier-a-candidate" | "tier-b-candidate" | "reported-at-import";
  note: string;
}

const FOREIGN_FORMATS = ["cldr-legacy", "ldml", "klc", "xkb", "keylayout"] as const;

export const CAPABILITY_FORMATS: readonly CapabilityFormat[] = ["kmn", ...FOREIGN_FORMATS];

/** The FR-029b importer policy, quoted on the `RawKmnFragment` row. */
export const NON_KMN_FRAGMENT_POLICY =
  "Importer policy (FR-029b): a non-KMN importer never creates a RawKmnFragment, because sourceText is KMN by contract. An unmapped source construct is recorded in the ImportReport instead.";

// IR kind paths, bound to the contract at compile time: a new union member or node field fails
// `satisfies` until it is listed here, and a listed path with no row fails format-capability.test.ts.
// A field maps to true when a format can hold it, and to false for identity, source position,
// ownership or analysis sketches that no format reads or writes.

const STORE_ITEM_KINDS = {
  char: true, vkey: true, deadkey: true, namedDeadkey: true, any: true, outs: true, raw: true,
} as const satisfies Record<StoreItem["kind"], true>;

const CONTEXT_ELEMENT_KINDS = {
  char: true, vkey: true, deadkey: true, namedDeadkey: true, any: true, notany: true,
  context: true, index: true, baselayout: true, if: true, platform: true, raw: true,
} as const satisfies Record<ContextElement["kind"], true>;

const OUTPUT_ELEMENT_KINDS = {
  char: true, deadkey: true, namedDeadkey: true, beep: true, nul: true, context: true,
  index: true, outs: true, useGroup: true, layer: true, set: true, save: true, reset: true,
  call: true, return: true, raw: true,
} as const satisfies Record<OutputElement["kind"], true>;

// eslint-disable-next-line no-restricted-syntax -- a map keyed by IRRule's fields, not a rule
const IR_RULE_FIELDS = {
  nodeId: false, context: true, output: true, trailingComment: true, ownedByPattern: false,
  ownedByBehaviour: false, matchKind: true, targetSelector: true, sourceLine: false,
  consumedSourceLines: false, rulesStepAdded: false, authorEdit: false,
} as const satisfies Record<keyof IRRule, boolean>;

const IR_STORE_FIELDS = {
  nodeId: false, name: true, items: true, isSystem: true, ownedByBehaviour: false,
  targetSelector: true, sourceLine: false, consumedSourceLines: false, trailingComment: true,
  rulesStepAdded: false,
} as const satisfies Record<keyof IRStore, boolean>;

const IR_GROUP_FIELDS = {
  nodeId: false, name: true, usingKeys: true, rules: true, readonly: true, sourceLine: false,
} as const satisfies Record<keyof IRGroup, boolean>;

const IR_HEADER_FIELDS = {
  keyboardId: true, name: true, bcp47: true, copyright: true, version: true, targets: true,
  storeDirectives: true, encoding: true, entryPoints: true,
} as const satisfies Record<keyof IRHeader, boolean>;

// The fragment is one row: its fields are its KMN text and analysis sketches.
const RAW_FRAGMENT_FIELDS = {
  nodeId: false, origin: false, sourceText: false, reason: false, storeSketch: false,
  sourceLine: false, groupNodeId: false, consumedSourceLines: false, producedOutput: false,
} as const satisfies Record<keyof RawKmnFragment, boolean>;

function paths(prefix: string, members: Record<string, boolean>): string[] {
  return Object.keys(members)
    .filter((member) => members[member])
    .map((member) => `${prefix}.${member}`);
}

export const IR_KIND_PATHS: readonly string[] = [
  ...paths("StoreItem", STORE_ITEM_KINDS),
  ...paths("ContextElement", CONTEXT_ELEMENT_KINDS),
  ...paths("OutputElement", OUTPUT_ELEMENT_KINDS),
  ...paths("IRRule", IR_RULE_FIELDS),
  ...paths("IRStore", IR_STORE_FIELDS),
  ...paths("IRGroup", IR_GROUP_FIELDS),
  ...paths("IRHeader", IR_HEADER_FIELDS),
  ...(Object.keys(RAW_FRAGMENT_FIELDS).length > 0 ? ["RawKmnFragment"] : []),
];

const EMIT = "packages/engine/src/codec/emit.ts";
const CLDR_IMPORTER = "packages/engine/src/cldr-import/toIr.ts (legacy CLDR importer, in review)";
const KLC_DOC = "MSKLC 1.4 help, KLC file format (LAYOUT, DEADKEY, LIGATURE, KEYNAME sections)";
const XKB_DOC = "https://xkbcommon.org/doc/current/keymap-text-format-v1.html";
const KEYLAYOUT_DOC = "https://developer.apple.com/library/archive/technotes/tn2056/_index.html";

// The reference a cell without one of its own gets. LDML export cells cite a row of
// specs/108-ldml-export/contracts/ldml-mapping.md explicitly, so LDML has no export default.
const EXPORT_REF: Partial<Record<CapabilityFormat, string>> = {
  klc: KLC_DOC, xkb: XKB_DOC, keylayout: KEYLAYOUT_DOC,
};
const IMPORT_REF: Partial<Record<CapabilityFormat, string>> = {
  ...EXPORT_REF,
  kmn: "packages/engine/src/codec/lower.ts",
  "cldr-legacy": "https://www.unicode.org/reports/tr35/tr35-69/tr35-keyboards.html",
  ldml: "https://www.unicode.org/reports/tr35/tr35-keyboards.html",
};

type Imp = CapabilityCell<CapabilityImportStatus>;
type Exp = CapabilityCell<CapabilityExportStatus>;

function cellOf<S extends string>(status: S) {
  return (note: string, ref?: string): CapabilityCell<S> =>
    ref === undefined ? { status, note } : { status, note, ref };
}
const made = cellOf<CapabilityImportStatus>("produced");
const partly = cellOf<CapabilityImportStatus>("partly-produced");
const absent = cellOf<CapabilityImportStatus>("never-produced");
const mapped = cellOf<CapabilityExportStatus>("mapped");
const approx = cellOf<CapabilityExportStatus>("approximated");
const lost = cellOf<CapabilityExportStatus>("not-carried");
const cldr = (note: string): Imp => made(note, CLDR_IMPORTER);

function withDefaultRef<S extends string>(
  cell: CapabilityCell<S>,
  ref: string | undefined,
): CapabilityCell<S> {
  return cell.ref === undefined && ref !== undefined && cell.status !== "n/a"
    ? { ...cell, ref }
    : { ...cell };
}

/**
 * `imports` lists the cells of cldr-legacy, ldml, klc, xkb and keylayout, `exports` those of ldml,
 * klc, xkb and keylayout; the last cell of a shorter list stands for every remaining format.
 */
type RowSpec = [
  imports: readonly Imp[],
  exports: readonly Exp[],
  kmn?: { emit?: string; emitNote?: string; import?: Imp },
];

// `emit` names the emitter function that writes the constructs back to KMN.
function rows(emit: string, specs: Record<string, RowSpec>): CapabilityRow[] {
  return Object.entries(specs).map(([construct, [imports, exports, kmn = {}]]) => {
    const row: CapabilityRow = {
      construct,
      import: { kmn: withDefaultRef(kmn.import ?? made("the reader types it"), IMPORT_REF.kmn) },
      export: {
        kmn: mapped(kmn.emitNote ?? "the emitter writes it", `${EMIT}#${kmn.emit ?? emit}`),
        "cldr-legacy": { status: "n/a", note: "legacy CLDR is an input format only" },
      },
    };
    FOREIGN_FORMATS.forEach((format, i) => {
      const imported = imports[Math.min(i, imports.length - 1)];
      if (imported) row.import[format] = withDefaultRef(imported, IMPORT_REF[format]);
      // Index -1 for cldr-legacy, which is an input format only.
      const exported = exports[Math.min(i, exports.length) - 1];
      if (exported) row.export[format] = withDefaultRef(exported, EXPORT_REF[format]);
    });
    return row;
  });
}

const RAW_NOTE =
  "raw elements hold KMN text; a non-KMN importer reports the source construct instead (FR-029b)";
const OPTION_NOTE = "no option stores or runtime state in this format";
const NO_KMN_TEXT = lost("KMN text has no counterpart");
const NOT_A_FRAGMENT: Imp = { status: "n/a", note: NON_KMN_FRAGMENT_POLICY };

const DEADKEY_ITEM_EXPORT = [
  mapped("a marker in the set", "3.3"),
  approx("expanded per item; only a dead key followed by one base character carries"),
  approx("expanded per item; dead_* keysyms only"),
  approx("expanded per item into states"),
];
const DEADKEY_CONTEXT_EXPORT = [
  mapped("a marker in from", "3.4"),
  approx("a DEADKEY entry: one dead key, one base character, one result"),
  approx("a dead_* keysym plus a Compose entry outside the symbols file"),
  mapped("an action <when state=…>"),
];
const DEADKEY_OUTPUT_EXPORT = [
  mapped("marker \\m{id}", "3.3"),
  mapped("a LAYOUT character marked @"),
  approx("only the predefined dead_* keysyms"),
  mapped("an action that sets a state"),
];
const OPTION_STORE: RowSpec = [[absent(OPTION_NOTE)], [lost("no runtime state", "3.18"), lost(OPTION_NOTE)]];
const ROUTINE: RowSpec = [
  [absent("no external routines")],
  [lost("no external routines", "1.12"), lost("no external routines")],
];
const TARGET_SELECTOR: RowSpec = [
  [absent("one target per file")],
  [approx("resolved per form", "1.13"), lost("resolved for the desktop target")],
];

export const FORMAT_CAPABILITY_TABLE: readonly CapabilityRow[] = [
  ...rows("emitStoreItems", {
    "StoreItem.char": [
      [
        cldr("system stores (&NAME, &VERSION, &TARGETS, &COPYRIGHT)"),
        made("<variables> <set> and <string> members"),
        made("system stores from KBD, DESCRIPTION, COPYRIGHT and VERSION"),
        made("system store from the symbols block name"),
        made("system store from the keyboard name attribute"),
      ],
      [mapped("a <set> member", "3.6"), mapped("inlined where the store is used")],
    ],
    "StoreItem.vkey": [
      [
        absent("keys are rule keystrokes, never store items"),
        absent("sets hold strings, not keys"),
        absent("keys are positions, never store items"),
      ],
      [
        mapped("one <key> per store item in keystroke position", "2.25"),
        mapped("expanded to one LAYOUT entry per key"),
        mapped("expanded to one key entry per key"),
        mapped("expanded to one keyMap entry per key"),
      ],
    ],
    "StoreItem.deadkey": [
      [
        absent("dead keys are named (dk(cldr_<hex>)), see namedDeadkey"),
        absent("markers are named, see namedDeadkey"),
        absent("no store classes"),
      ],
      DEADKEY_ITEM_EXPORT,
    ],
    "StoreItem.namedDeadkey": [
      [
        absent("the importer puts dead keys in rules, not stores"),
        partly("a \\m{marker} inside a <set>"),
        absent("no store classes"),
      ],
      DEADKEY_ITEM_EXPORT,
    ],
    "StoreItem.any": [
      [absent("no counterpart")],
      [lost("a bare any in a store body has no LDML counterpart"), lost("no counterpart")],
    ],
    "StoreItem.outs": [
      [
        absent("no store composition"),
        partly("a $[set] reference inside another set; an importer may inline instead"),
        absent("no store composition"),
      ],
      [mapped("inlined", "3.14"), mapped("inlined")],
    ],
    "StoreItem.raw": [
      [absent(RAW_NOTE)],
      [approx("expanded when the text is a key literal, else reported", "3.26"), NO_KMN_TEXT],
      { import: made("store text the reader cannot type, kept verbatim") },
    ],
  }),

  ...rows("fmtContextElement", {
    "ContextElement.char": [
      [
        cldr("the inner characters of a multi-character transform from"),
        made("transform from text"),
        absent("no text context; a dead-key follower is a key"),
      ],
      [
        mapped("literal in from", "3.1"),
        lost("only a dead key precedes a keystroke"),
        lost("Compose sequences are keystrokes, not existing text"),
        lost("states precede a keystroke; there is no text context"),
      ],
    ],
    "ContextElement.vkey": [
      [
        cldr("each <map> iso position, with modifiers from keyMap@modifiers"),
        made("each <key> placed by scan code in a hardware form"),
        made("each LAYOUT row per shift state (0 to 7)"),
        made("each key per level (Shift, Level3, Level3+Shift)"),
        made("each keyMap code per keyMapSelect modifier set"),
      ],
      [
        mapped("a <key> in the form's layer rows", "2.1"),
        approx("Shift, Ctrl and AltGr states only; side-specific and lock modifiers collapse"),
        approx("four levels per group without extra key types"),
        mapped("keyMapSelect covers side-specific and caps modifiers"),
      ],
    ],
    "ContextElement.deadkey": [
      [
        absent("dead keys are named, see namedDeadkey"),
        absent("markers are named, see namedDeadkey"),
        made("DEADKEY sections, id = the dead character's hex code point"),
        partly("dead_* keysyms; the composition lives in the Compose table, outside symbols"),
        absent("states are named, see namedDeadkey"),
      ],
      DEADKEY_CONTEXT_EXPORT,
    ],
    "ContextElement.namedDeadkey": [
      [
        cldr("the dead-key character of a simple transform, as dk(cldr_<hex>)"),
        made("a \\m{marker} in transform from"),
        absent("dead keys are numbered, see deadkey"),
        absent("dead keys are keysyms, see deadkey"),
        made("an action <when state=…>"),
      ],
      DEADKEY_CONTEXT_EXPORT,
    ],
    "ContextElement.any": [
      [absent("no sets"), made("$[set] in from"), absent("no sets")],
      [
        mapped("$[set] in from", "3.6"),
        lost("expandable only over a key store in keystroke position"),
      ],
    ],
    "ContextElement.notany": [
      [absent("no sets"), partly("[^…] over single code points"), absent("no sets")],
      [approx("[^…] for NFD single-code-point items only", "3.10"), lost("no negated classes")],
    ],
    "ContextElement.context": [
      [
        absent("no back-references"),
        absent("back-references occur in to, not from"),
        absent("no back-references"),
      ],
      [
        lost("no mapping row; context(n) on the left side has no from counterpart"),
        lost("no back-references"),
      ],
    ],
    "ContextElement.index": [
      [
        absent("no sets"),
        absent("set mapping lives in to; from holds the any()"),
        absent("no sets"),
      ],
      [mapped("set mapping as capture group 1, else expansion", "3.7"), lost("no sets")],
    ],
    "ContextElement.baselayout": [
      [absent("one layout per file")],
      [
        approx("evaluated against the export's one base keyboard", "3.20"),
        lost("evaluated away; one layout per file"),
      ],
    ],
    "ContextElement.if": [
      [absent(OPTION_NOTE)],
      [approx("evaluated against the option's default", "3.17"), lost(OPTION_NOTE)],
    ],
    "ContextElement.platform": [
      [
        absent("platform is the file, not a rule condition"),
        absent("forms are layouts, not rule conditions"),
        absent("one platform per file"),
      ],
      [
        approx("evaluated per form; differing views are reported", "3.19"),
        lost("evaluated for the desktop view"),
      ],
    ],
    "ContextElement.raw": [
      [
        partly(
          "only the + separator before the struck key in dead-key rules; it carries no source construct",
          CLDR_IMPORTER,
        ),
        absent(RAW_NOTE),
      ],
      [approx("classified by its text where a row covers it, else reported", "6.2"), NO_KMN_TEXT],
      { import: made("context text the reader cannot type, kept verbatim") },
    ],
  }),

  ...rows("fmtOutputElement", {
    "OutputElement.char": [
      [
        cldr("<map to> and transform to"),
        made("key output and transform to"),
        made("LAYOUT characters and LIGATURE sequences"),
        made("keysyms with a Unicode value"),
        made("key output and action output"),
      ],
      [
        mapped("literal in to", "3.1"),
        mapped("one character in LAYOUT, more in LIGATURE"),
        mapped("one keysym per level; a multi-character output needs Compose"),
        mapped("output attribute"),
      ],
    ],
    "OutputElement.deadkey": [
      [
        absent("dead keys are named, see namedDeadkey"),
        absent("markers are named, see namedDeadkey"),
        made("a LAYOUT character marked @"),
        partly("a dead_* keysym"),
        absent("states are named, see namedDeadkey"),
      ],
      DEADKEY_OUTPUT_EXPORT,
    ],
    "OutputElement.namedDeadkey": [
      [
        cldr("a <map> whose to starts a simple transform"),
        made("a \\m{marker} in key output or to"),
        absent("dead keys are numbered, see deadkey"),
        absent("dead keys are keysyms, see deadkey"),
        made("an action <when state=none next=…>"),
      ],
      DEADKEY_OUTPUT_EXPORT,
    ],
    "OutputElement.beep": [
      [absent("no audible feedback")],
      [approx("as nul; only the sound is lost", "3.16"), lost("no audible feedback")],
    ],
    "OutputElement.nul": [
      [
        absent("an unmapped key falls through, it is not suppressed"),
        made("<key gap> and a transform with an empty to"),
        absent("an empty slot means no rule, not suppression"),
      ],
      [
        mapped("<key gap> or a transform with an empty to", "3.15a"),
        approx("-1 in a context-free slot; nul after context has no home"),
        approx("NoSymbol in a context-free slot; nul after context has no home"),
        approx('output="" in a context-free slot; nul after context has no home'),
      ],
    ],
    "OutputElement.context": [
      [
        absent("no back-references"),
        made("$n capture references in to"),
        absent("no back-references"),
      ],
      [mapped("capture group plus $n", "3.12"), lost("no back-references")],
    ],
    "OutputElement.index": [
      [absent("no sets"), made("$[1:set] set mapping in to"), absent("no sets")],
      [
        mapped("$[1:set], else expansion", "3.7"),
        lost("expandable only over a key store in keystroke position"),
      ],
    ],
    "OutputElement.outs": [
      [
        absent("no variables"),
        partly("${string} variables in to; an importer may inline instead"),
        absent("no variables"),
      ],
      [mapped("inlined", "3.14"), mapped("inlined")],
    ],
    "OutputElement.useGroup": [
      [
        absent("one group"),
        made("each later <transformGroup> becomes a group reached by use()"),
        absent("one key map"),
      ],
      [
        approx("a call-graph edge; partial chains are reported", "1.8"),
        approx("a keystroke group reached by use() merges into the one key map"),
      ],
    ],
    "OutputElement.layer": [
      [
        absent("touch layer switches are layout data, not rules"),
        partly("a touch key's layerId, when the importer writes touch rules"),
        absent("no touch layers"),
      ],
      [
        lost("touch layer switching maps through keys instead (row 5.4)", "3.21"),
        lost("no touch layers"),
      ],
    ],
    "OutputElement.set": OPTION_STORE,
    "OutputElement.save": OPTION_STORE,
    "OutputElement.reset": OPTION_STORE,
    "OutputElement.call": ROUTINE,
    "OutputElement.return": ROUTINE,
    "OutputElement.raw": [
      [absent(RAW_NOTE)],
      [approx("classified by its text where a row covers it, else reported", "6.2"), NO_KMN_TEXT],
      { import: made("output text the reader cannot type, kept verbatim") },
    ],
  }),

  ...rows("emitRule", {
    "IRRule.context": [
      [
        cldr("keystroke rules and dead-key rules"),
        made("key positions and transform from"),
        made("one keystroke per LAYOUT slot and DEADKEY entry"),
        made("one keystroke per key level"),
        made("one keystroke per keyMap entry, plus action states"),
      ],
      [
        approx("element by element, see the ContextElement rows", "2.1"),
        approx("element by element, see the ContextElement rows"),
      ],
    ],
    "IRRule.output": [
      [
        cldr("map and transform output"),
        made("key output and transform to"),
        made("LAYOUT, LIGATURE and DEADKEY results"),
        made("keysyms per level"),
        made("key and action output"),
      ],
      [
        approx("element by element, see the OutputElement rows", "3.1"),
        approx("element by element, see the OutputElement rows"),
      ],
    ],
    "IRRule.trailingComment": [
      [
        absent("source comments are not kept per rule"),
        absent("XML comments are discarded by the parser"),
        absent("comments are not tied to one rule"),
      ],
      [
        lost("Keyman's LDML parser discards XML comments; no mapping row"),
        approx("a // comment on the LAYOUT line"),
        approx("a // comment on the key line"),
        approx("an XML comment; placement differs"),
      ],
    ],
    "IRRule.matchKind": [
      [absent("no match/nomatch hooks")],
      [
        approx("match > use(g) becomes a call-graph edge; literal output is reported", "1.8"),
        lost("no match/nomatch hooks"),
      ],
    ],
    "IRRule.targetSelector": TARGET_SELECTOR,
  }),

  ...rows("emitStore", {
    "IRStore.name": [
      [
        cldr("system store names only"),
        made("<variables> ids"),
        partly("system store names only"),
      ],
      [mapped("a <set> or <string> id", "3.6"), lost("stores are inlined; their names go")],
    ],
    "IRStore.items": [
      [
        cldr("system store values"),
        made("<variables> members"),
        partly("system store values only"),
      ],
      [
        approx("item by item, see the StoreItem rows", "3.6"),
        approx("item by item, see the StoreItem rows"),
      ],
    ],
    "IRStore.isSystem": [
      [
        cldr("from the keyboard's names and the importer's options"),
        made("from <info> and <version>"),
        made("from KBD, DESCRIPTION, COPYRIGHT, VERSION"),
        made("from the symbols block name"),
        made("from the keyboard element's attributes"),
      ],
      [
        approx("metadata rows; some go to the package only", "4.1"),
        approx("KBD, DESCRIPTION, COPYRIGHT, VERSION; the rest go"),
        approx("the block name only"),
        approx("name and id only"),
      ],
    ],
    "IRStore.targetSelector": TARGET_SELECTOR,
    "IRStore.trailingComment": [
      [
        absent("source comments are not kept per store"),
        absent("XML comments are discarded by the parser"),
        absent("no stores to annotate"),
      ],
      [
        lost("Keyman's LDML parser discards XML comments; no mapping row"),
        lost("stores are inlined"),
      ],
    ],
  }),

  ...rows("emitGroupBodyFaithful", {
    "IRGroup.name": [
      [
        cldr("a synthesised name (main)"),
        made("a synthesised name per key map and <transformGroup>"),
        made("a synthesised name"),
      ],
      [
        lost("transform groups are unnamed; a structural comment names them"),
        lost("one unnamed key map"),
      ],
    ],
    "IRGroup.usingKeys": [
      [
        cldr("the one keystroke group"),
        made("the key map is a keystroke group; transform groups are context-only"),
        made("the one keystroke group"),
      ],
      [
        mapped("the key map or a <transformGroup>", "1.5"),
        approx("the keystroke group only; context-only groups have no home"),
      ],
    ],
    "IRGroup.rules": [
      [
        cldr("keystroke rules, then dead-key rules"),
        made("keys and transforms"),
        made("LAYOUT and DEADKEY entries"),
        made("key entries"),
        made("keyMap entries and actions"),
      ],
      [
        approx("rule by rule, see the IRRule rows", "1.5"),
        approx("rule by rule, see the IRRule rows"),
      ],
    ],
    "IRGroup.readonly": [
      [absent("no read-only groups")],
      [lost("no keystroke trigger", "1.10"), lost("no read-only groups")],
    ],
  }),

  ...rows("emitStore", {
    "IRHeader.keyboardId": [
      [
        cldr("the importer's id option"),
        made("from the file name"),
        made("from KBD"),
        made("from the symbols block name"),
        made("from the file name"),
      ],
      [
        mapped("the file name source/<id>.xml and the package id; no numbered row (section 7)"),
        approx("KBD, at most eight characters"),
        approx("the symbols file and block name"),
        approx("the bundle and file name"),
      ],
      { emit: "emit", emitNote: "the file name keyboards/<id>/source/<id>.kmn" },
    ],
    "IRHeader.name": [
      [
        cldr("<names> display name"),
        made("<info name>"),
        made("DESCRIPTION"),
        made("name[Group1]"),
        made("keyboard name attribute"),
      ],
      [
        mapped("<info name>", "4.1"),
        mapped("DESCRIPTION"),
        mapped("name[Group1]"),
        mapped("keyboard name attribute"),
      ],
      { emitNote: "written as the &NAME system store" },
    ],
    "IRHeader.bcp47": [
      [
        cldr("the importer's bcp47 option, from the file's locale"),
        made("keyboard3/@locale and <locales>"),
        made("LOCALENAME"),
        absent("languages live in evdev.xml, outside the symbols file"),
        absent("languages live in the bundle's Info.plist"),
      ],
      [
        mapped("keyboard3/@locale and <locales>", "4.4"),
        approx("LOCALENAME and LOCALEID hold one locale"),
        lost("languages live in evdev.xml, outside the symbols file"),
        lost("languages live in the bundle's Info.plist"),
      ],
      {
        emit: "emit",
        emitNote: "carried by the package's .kps <Languages>, not the .kmn",
        import: absent("the reader leaves bcp47 empty; tags come from the .kps"),
      },
    ],
    "IRHeader.copyright": [
      [
        cldr("a synthesised &COPYRIGHT"),
        absent("<info> has no copyright"),
        made("COPYRIGHT"),
        absent("only a file comment"),
        absent("no copyright field"),
      ],
      [
        lost("header comment and package files only", "4.9"),
        mapped("COPYRIGHT"),
        lost("only a file comment"),
        lost("no copyright field"),
      ],
      { emitNote: "written as the &COPYRIGHT system store" },
    ],
    "IRHeader.version": [
      [
        cldr("a synthesised 1.0"),
        made("<version number>"),
        made("VERSION"),
        absent("no version field"),
      ],
      [
        mapped("<version number>, normalised to major.minor.patch", "4.3"),
        mapped("VERSION"),
        lost("no version field"),
      ],
      { emitNote: "written as the &KEYBOARDVERSION system store" },
    ],
    "IRHeader.targets": [
      [
        cldr("any"),
        partly("from the forms present (hardware, touch)"),
        partly("synthesised: windows"),
        partly("synthesised: linux"),
        partly("synthesised: macosx"),
      ],
      [
        approx("decides which forms are exported", "4.6"),
        lost("one desktop platform per format"),
      ],
      { emitNote: "written as the &TARGETS system store" },
    ],
    "IRHeader.storeDirectives": [
      [absent("no KMN directives")],
      [lost("KMN store bodies; no mapping row"), lost("KMN store bodies")],
      {
        emit: "emit",
        import: absent("the reader keeps directives as IRStore entries; this field stays empty"),
      },
    ],
    "IRHeader.encoding": [
      [absent("left absent; the emitter writes Unicode")],
      [
        approx("Unicode carries; ANSI-only is refused", "1.2"),
        approx("Unicode carries; ANSI has no home"),
      ],
      { emit: "emit", emitNote: "begin Unicode or begin ANSI" },
    ],
    "IRHeader.entryPoints": [
      [absent("left absent; the emitter picks the first keystroke group")],
      [
        approx("main maps; NewContext and PostKeystroke have no trigger", "1.1"),
        approx("main only"),
      ],
      { emit: "emit", emitNote: "the begin directives" },
    ],
  }),

  ...rows("emitGroupBodyFaithful", {
    RawKmnFragment: [
      [NOT_A_FRAGMENT],
      [lost("reported with its reason", "6.1"), NO_KMN_TEXT],
      {
        emitNote: "sourceText written verbatim at its source position",
        import: made("KMN the reader cannot type, kept verbatim"),
      },
    ],
  }),
];

function unhomed(
  format: CapabilityFormat,
  disposition: UnhomedConstruct["disposition"],
  construct: string,
  note: string,
): UnhomedConstruct {
  return { format, construct, disposition, note };
}

// Source constructs with no IR home today (FR-029a).
export const UNHOMED_CONSTRUCTS: readonly UnhomedConstruct[] = [
  unhomed(
    "ldml",
    "tier-b-candidate",
    "LDML <reorder>",
    "Reorders by character property; KMN emulates them with context rules. A typed home would let an LDML round trip keep them.",
  ),
  unhomed(
    "ldml",
    "tier-a-candidate",
    "LDML marker outside a dead-key role (\\m{…} matched in a later transform group)",
    "Most markers map to namedDeadkey. A marker read across transform groups has no KMN equivalent beyond group chaining.",
  ),
  unhomed(
    "ldml",
    "reported-at-import",
    "LDML <transform> groups beyond what KMN maps (backspace transforms with regex classes, set mapping not in group 1)",
    "Expanded where finite; the rest is reported in the ImportReport.",
  ),
  unhomed(
    "ldml",
    "reported-at-import",
    "LDML <displays>, <flicks> and touch form widths",
    "Touch presentation belongs to TouchLayoutIR and KvksIR, outside this table's IR scope.",
  ),
  unhomed(
    "keylayout",
    "tier-b-candidate",
    ".keylayout <actions> states (chained, multi-level dead-key states)",
    "A single state maps to namedDeadkey. A state machine with nested states needs a typed state model to round trip.",
  ),
  unhomed(
    "keylayout",
    "tier-a-candidate",
    ".keylayout <terminators>",
    "The output when a state ends without a match. KMN spells it as a per-deadkey nomatch rule; a typed home keeps it explicit.",
  ),
  unhomed(
    "xkb",
    "reported-at-import",
    "XKB levels beyond 4 (key types with Level5 and higher)",
    "KMN modifier sets cannot name Level5; reported, not mapped.",
  ),
  unhomed(
    "xkb",
    "reported-at-import",
    "XKB groups (several layouts in one keymap)",
    "One keyboard per IR; an importer takes Group1 and reports the rest.",
  ),
  unhomed(
    "klc",
    "tier-a-candidate",
    "MSKLC SGCAPS (Cap = SGCap: a separate caps-lock row)",
    "Expressible as CAPS/NCAPS rules today, but losing the row shape makes the KLC export guess it back.",
  ),
  unhomed(
    "klc",
    "reported-at-import",
    "MSKLC LIGATURE sequences longer than four characters",
    "Ligatures up to four characters map to char output; MSKLC itself caps them there, so longer ones are malformed input.",
  ),
];
