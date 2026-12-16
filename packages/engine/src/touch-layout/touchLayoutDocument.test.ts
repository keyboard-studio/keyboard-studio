import { describe, expect, it } from "vitest";
import { createVirtualFS } from "@keyboard-studio/contracts";
import {
  forEachTouchKey,
  forEachTouchKeyWithSubkeys,
  serializeTouchLayoutDocument,
  setRawSp,
  spliceTouchLayoutText,
  touchLayerKeys,
  touchPlatforms,
  transformTouchLayoutInVfs,
  tryParseTouchLayoutDocument,
} from "./touchLayoutDocument.js";

const LAYOUT = {
  phone: {
    font: "Arial",
    unmodelled: { keep: [1, 2, 3] },
    layer: [
      {
        id: "default",
        row: [
          { id: 1, key: [{ id: "K_A", text: "a", futureField: true }, { id: "K_B", text: "b" }] },
          { id: 2, key: [{ id: "K_C", text: "c" }] },
        ],
      },
      { id: "shift", row: [{ id: 1, key: [{ id: "K_A", text: "A" }] }] },
    ],
  },
  tablet: { layer: [{ id: "default", row: [{ id: 1, key: [{ id: "K_A", text: "a" }] }] }] },
  notAPlatform: "text",
};
const TEXT = serializeTouchLayoutDocument(LAYOUT);

describe("touch layout document", () => {
  it("walks platforms, layers and keys in document order, skipping non-platform members", () => {
    const doc = tryParseTouchLayoutDocument(TEXT)!;
    expect(touchPlatforms(doc).map(([id]) => id)).toEqual(["phone", "tablet"]);
    const seen: string[] = [];
    forEachTouchKey(doc, (key, { platform, layer }) => seen.push(`${platform}:${layer.id}:${key.id}`));
    expect(seen).toEqual([
      "phone:default:K_A",
      "phone:default:K_B",
      "phone:default:K_C",
      "phone:shift:K_A",
      "tablet:default:K_A",
    ]);
    expect(touchLayerKeys({ row: [{ key: "bad" }, { key: [{ id: "K_Z" }] }] }).map((k) => k.id)).toEqual(["K_Z"]);
    expect(touchLayerKeys({})).toEqual([]);
  });

  it("the subkey walker visits keys and sk/flick/multitap subkeys, never layer or row ids", () => {
    const doc = tryParseTouchLayoutDocument(
      serializeTouchLayoutDocument({
        phone: {
          layer: [
            {
              id: "U_00E0", // a layer id that merely looks like a key id
              row: [
                {
                  id: "U_00E1", // likewise a row id
                  key: [
                    {
                      id: "K_A",
                      sk: [{ id: "U_00E0" }],
                      flick: { n: { id: "U_00E1" }, s: "bad" },
                      multitap: [{ id: "U_0065" }],
                    },
                    { text: "spacer" },
                  ],
                },
              ],
            },
          ],
        },
      }),
    )!;
    const seen: Array<string | undefined> = [];
    forEachTouchKeyWithSubkeys(doc, (key) => seen.push(key.id));
    expect(seen).toEqual(["K_A", "U_00E0", "U_00E1", "U_0065", undefined]);
  });

  it("an edit that changes nothing returns the input string untouched", () => {
    const irregular = '{ "phone": {"layer":[ {"id":"default","row":[]} ]} }';
    expect(spliceTouchLayoutText(irregular, () => false)).toEqual({ json: irregular, changed: false });
  });

  it("an edit keeps every member it did not touch, verbatim", () => {
    const { json, changed } = spliceTouchLayoutText(TEXT, (doc) => {
      const key = touchLayerKeys(touchPlatforms(doc)[0]![1].layer[0]!)[1]!;
      key.text = "B";
      return true;
    });
    expect(changed).toBe(true);
    const after = JSON.parse(json) as typeof LAYOUT;
    const expected = JSON.parse(TEXT) as typeof LAYOUT;
    expected.phone.layer[0]!.row[0]!.key[1]!.text = "B";
    expect(after).toEqual(expected);
    expect(after.phone.unmodelled).toEqual({ keep: [1, 2, 3] });
    expect(json).toBe(serializeTouchLayoutDocument(expected));
  });

  it("text that is not a JSON object is left alone", () => {
    for (const bad of ["not json", "null", "42"]) {
      expect(tryParseTouchLayoutDocument(bad)).toBeUndefined();
      expect(spliceTouchLayoutText(bad, () => true)).toEqual({ json: bad, changed: false });
    }
  });

  describe("in a VFS", () => {
    const run = (content: string | undefined, transform: (raw: string) => { json: string; warnings: string[] }) => {
      const vfs = createVirtualFS(
        content === undefined ? [] : [{ path: "source/kb.keyman-touch-layout", content, isBinary: false }],
      );
      const warnings = transformTouchLayoutInVfs(vfs, "kb", transform, (p) => `bad ${p}`);
      return { vfs, warnings };
    };

    it("writes only a changed result", () => {
      const same = run(TEXT, (raw) => ({ json: raw, warnings: ["w"] }));
      expect(same.vfs.get("source/kb.keyman-touch-layout")?.content).toBe(TEXT);
      expect(same.warnings).toEqual(["w"]);
      const changed = run(TEXT, () => ({ json: "{}", warnings: [] }));
      expect(changed.vfs.get("source/kb.keyman-touch-layout")?.content).toBe("{}");
    });

    it("does nothing when there is no touch layout, and reports a transform that throws", () => {
      expect(run(undefined, () => ({ json: "{}", warnings: ["x"] })).warnings).toEqual([]);
      const thrown = run(TEXT, () => {
        throw new Error("boom");
      });
      expect(thrown.warnings).toEqual(["bad source/kb.keyman-touch-layout"]);
      expect(thrown.vfs.get("source/kb.keyman-touch-layout")?.content).toBe(TEXT);
    });
  });

  it("setRawSp keeps the spelling already on the key and writes a number otherwise", () => {
    const k: { sp?: string | number } = { sp: "0" };
    setRawSp(k, 10);
    expect(k.sp).toBe("10");
    const n: { sp?: string | number } = { sp: 0 };
    setRawSp(n, 10);
    expect(n.sp).toBe(10);
    const none: { sp?: string | number } = {};
    setRawSp(none, 10);
    expect(none.sp).toBe(10);
  });
});
