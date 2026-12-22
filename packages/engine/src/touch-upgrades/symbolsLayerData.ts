// The symbols layer of the owner's Template Cleanup scripts (`symbols.json`,
// MattGyverLee/KeymanValidation): a `symbol` layer of digits, punctuation and
// currency signs whose `*abc*` key returns to `default`. Embedded as data so
// the touch upgrade can add it to a layout that has none (spec 111 T059c).
// Plain JSON-compatible data: `addTouchSymbolsLayerRaw` deep-copies it per use.

type Key = Record<string, unknown>;
const key = (id: string, text: string, extra: Key = {}): Key => ({ id, text, ...extra });
/** Longpress keys as [text, id] pairs; each returns to `default`. */
const longpress = (...pairs: Array<[text: string, id: string]>): Key[] =>
  pairs.map(([text, id]) => ({ text, id, nextlayer: "default" }));

export const SYMBOLS_LAYER: { id: string; row: Array<{ id: number | string; key: Array<Record<string, unknown>> }> } = {
  id: "symbol",
  row: [
    {
      id: 1,
      key: [
        key("T_0031", "1"),
        key("T_0032", "2"),
        key("T_0033", "3"),
        key("T_0034", "4"),
        key("T_0035", "5"),
        key("T_0036", "6"),
        key("T_0037", "7"),
        key("T_0038", "8"),
        key("T_0039", "9"),
        key("T_0030", "0"),
        key("K_BKSP", "*BkSp*", { sp: 1 }),
      ],
    },
    {
      id: 2,
      key: [
        key("U_002A", "*"),
        key("U_0023", "#"),
        key("U_0025", "%"),
        key("U_005F", "_", { nextlayer: "default" }),
        key("U_0026", "&", { nextlayer: "default" }),
        key("U_002D", "-"),
        key("U_002B", "+"),
        key("U_0028", "(", { sk: longpress(["[", "U_005B"], ["{", "U_007B"]) }),
        key("U_0029", ")", { sk: longpress(["]", "U_005D"], ["}", "U_007D"]) }),
        key("U_003C", "<"),
        key("U_003E", ">"),
      ],
    },
    {
      id: 3,
      key: [
        key("U_0040", "@", { nextlayer: "default" }),
        key("U_0022", "\"", { nextlayer: "default", sk: longpress(["“", "U_201C"], ["”", "U_201D"]) }),
        key("U_0027", "'", { nextlayer: "default", sk: longpress(["‘", "U_2018"], ["’", "U_2019"]) }),
        key("T_003A", ":", { layer: "default" }),
        key("T_003B", ";", { layer: "default" }),
        key("T_0021", "!", { nextlayer: "default", layer: "default", sk: longpress(["¡", "U_00A1"]) }),
        key("T_003F", "?", { nextlayer: "default", layer: "default", sk: longpress(["¿", "U_00BF"]) }),
        key("U_00AB", "«", { nextlayer: "default", sk: longpress(["‹", "U_2039"]) }),
        key("U_00BB", "»", { nextlayer: "default", sk: longpress(["›", "U_203A"]) }),
        key("U_003D", "="),
        key("U_007C", "|", { nextlayer: "default" }),
      ],
    },
    {
      id: 4,
      key: [
        key("U_007E", "~"),
        key("U_00A9", "©", { nextlayer: "default", sk: longpress(["®", "U_00AE"], ["™", "U_2122"]) }),
        key("U_002F", "/", { nextlayer: "default" }),
        key("U_005C", "\\", { nextlayer: "default" }),
        key("T_002C", ",", { layer: "default" }),
        key("U_0024", "$"),
        key("U_20AC", "€"),
        key("U_00A3", "£"),
        key("U_00A5", "¥"),
        key("T_FCFA", "FCFA", { width: 205, fontsize: ".6em" }),
      ],
    },
    {
      id: 5,
      key: [
        key("K_LOWER", "*abc*", { sp: 2, nextlayer: "default" }),
        key("K_LOPT", "*Menu*", { width: 100, sp: 1 }),
        key("K_SPACE", "", { width: 625, sp: 0, layer: "default" }),
        key("T_002E", ".", { width: 150, layer: "default" }),
        key("K_ENTER", "*Enter*", { width: 155, sp: 1 }),
      ],
    },
  ],
};
