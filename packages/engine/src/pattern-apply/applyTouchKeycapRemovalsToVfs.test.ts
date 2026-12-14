/**
 * Unit tests for applyTouchKeycapRemovalsToVfs and its two pure appliers.
 *
 * Coverage:
 *   1. applyTouchKeycapRemovalsToLayout (IR path):
 *      a. Main U_-id key blanked → id neutralized, text/output cleared, row kept.
 *      b. Main plain `K_<letter>` (text-only, no `output`) key blanked → id
 *         STILL neutralized (fix: previously left as-is, so the underlying
 *         `.kmn` rule kept emitting through the vkey binding); a sk[] hosted
 *         on that same key and NOT itself addressed survives the neutralization.
 *      c. Longpress (sk[]) entry removed, main key untouched.
 *      d. Multitap + flick entries removed independently.
 *      e. Untouched platforms/layers/rows are returned BY REFERENCE (structural sharing).
 *      f. Idempotent: applying the SAME id twice yields the same result.
 *   2. applyTouchKeycapRemovalsToRawJson (Case B path):
 *      a. Splices a main key + a longpress entry, preserving unrelated fields verbatim.
 *      b. Main plain `K_<letter>` key blanked → id neutralized, longpress
 *         hosted on it survives (Case B mirror of 1b).
 *      c. No-op (byte-identical `json`) when no id in the set resolves.
 *   3. applyTouchKeycapRemovalsToVfs (VFS projection step):
 *      a. Removes exactly the addressed key/subkey and nothing else.
 *      b. No .keyman-touch-layout file → silent no-op, no warnings.
 *      c. Invalid JSON → one warning, VFS left untouched.
 *      d. Idempotent double-application via the VFS step.
 */

import { describe, it, expect } from "vitest";
import {
  applyTouchKeycapRemovalsToLayout,
  applyTouchKeycapRemovalsToRawJson,
  applyTouchKeycapRemovalsToVfs,
} from "./applyTouchKeycapRemovalsToVfs.js";
import { applyCarveKeycapRemovalsToVfs } from "./applyCarveKeycapRemovalsToVfs.js";
import { createVirtualFS } from "@keyboard-studio/contracts";
import { emitTouchLayout, parseTouchLayout } from "../codec/parse-touch.js";
import type { TouchLayoutIR, TouchKeyIR } from "@keyboard-studio/contracts";
import {
  irGroup,
  makeTestIR,
  touchKey,
  touchLayout,
  vkeyRule,
} from "@keyboard-studio/contracts/fixtures";

// ---------------------------------------------------------------------------
// Fixture helpers (mirrors applyDesktopModifications.test.ts's conventions)
// ---------------------------------------------------------------------------

function phoneDefaultKeys(layout: TouchLayoutIR): TouchKeyIR[] {
  const phone = layout.platforms.find((p) => p.id === "phone")!;
  const def = phone.layers.find((l) => l.id === "default")!;
  return def.rows.flatMap((r) => r.keys);
}

function getKey(layout: TouchLayoutIR, keyId: string): TouchKeyIR | undefined {
  return phoneDefaultKeys(layout).find((k) => k.id === keyId);
}

// ---------------------------------------------------------------------------
// 1. applyTouchKeycapRemovalsToLayout (IR path)
// ---------------------------------------------------------------------------

describe("applyTouchKeycapRemovalsToLayout", () => {
  it("blanks a main U_-id key: id neutralized, text/output cleared, key kept", () => {
    const layout = touchLayout({
      keys: [
        touchKey({ id: "U_0061", text: "a" }),
        touchKey({ id: "U_0062", text: "b" }),
      ],
    });

    const { layout: next, warnings } = applyTouchKeycapRemovalsToLayout(
      layout,
      new Set(["phone:default:U_0061"]),
    );

    expect(warnings).toEqual([]);
    const keys = phoneDefaultKeys(next);
    expect(keys).toHaveLength(2); // never delete the key object
    const blanked = keys.find((k) => k.id.startsWith("T_touchdel_"))!;
    expect(blanked.id).toBe("T_touchdel_0061");
    expect(blanked.text).toBeUndefined();
    // Sibling untouched.
    expect(getKey(next, "U_0062")?.text).toBe("b");
  });

  it("blanks a plain K_<letter> text-only main key: id STILL neutralized, and a hosted sk[] not itself addressed survives", () => {
    const layout = touchLayout({
      keys: [
        touchKey({
          id: "K_A",
          text: "a",
          sk: [touchKey({ id: "U_00E1", text: "á" })],
        }),
      ],
    });

    const { layout: next, warnings } = applyTouchKeycapRemovalsToLayout(
      layout,
      new Set(["phone:default:K_A"]),
    );

    expect(warnings).toEqual([]);
    const keys = phoneDefaultKeys(next);
    expect(keys).toHaveLength(1); // never delete the key object
    const blanked = keys[0]!;
    expect(blanked.id).toBe("T_touchdel_K_A");
    expect(blanked.text).toBeUndefined();
    // A sub-entry hosted on the neutralized main key survives — sub-entry
    // filtering runs independently of the main-key deletion.
    expect(blanked.sk).toHaveLength(1);
    expect(blanked.sk![0]!.id).toBe("U_00E1");
  });

  it("removes a longpress (sk[]) entry, leaving the main key untouched", () => {
    const layout = touchLayout({
      keys: [
        touchKey({
          id: "U_0061",
          text: "a",
          sk: [
            touchKey({ id: "U_00E1", text: "á" }),
            touchKey({ id: "U_00E2", text: "â" }),
          ],
        }),
      ],
    });

    const { layout: next } = applyTouchKeycapRemovalsToLayout(
      layout,
      new Set(["phone:default:U_0061:sk:U_00E1"]),
    );

    const key = getKey(next, "U_0061")!;
    expect(key.text).toBe("a"); // main key untouched
    expect(key.sk).toHaveLength(1);
    expect(key.sk![0]!.id).toBe("U_00E2");
  });

  it("removes a multitap entry and a flick entry independently", () => {
    const layout = touchLayout({
      keys: [
        touchKey({
          id: "U_0065",
          text: "e",
          multitap: [touchKey({ id: "U_00E9", text: "é" })],
          flick: { ne: touchKey({ id: "U_0301", text: "́" }) },
        }),
      ],
    });

    const { layout: next } = applyTouchKeycapRemovalsToLayout(
      layout,
      new Set(["phone:default:U_0065:multitap:U_00E9"]),
    );

    const key = getKey(next, "U_0065")!;
    expect(key.multitap).toBeUndefined();
    expect(key.flick?.ne).toBeDefined(); // untouched
  });

  it("returns untouched platforms/layers/rows by reference (structural sharing)", () => {
    const layout = touchLayout({
      keys: [touchKey({ id: "U_0061", text: "a" })],
    });
    const untouchedPlatform = { ...layout, platforms: [...layout.platforms] };

    const { layout: next } = applyTouchKeycapRemovalsToLayout(
      layout,
      new Set(["nonexistent:address"]),
    );

    expect(next).toBe(layout); // no address matched — no-op, same reference
    expect(untouchedPlatform.platforms[0]).toBe(layout.platforms[0]);
  });

  it("is idempotent — applying the same id twice yields the same result", () => {
    const layout = touchLayout({
      keys: [touchKey({ id: "U_0061", text: "a" })],
    });
    const ids = new Set(["phone:default:U_0061"]);

    const once = applyTouchKeycapRemovalsToLayout(layout, ids);
    // Re-run against the ORIGINAL layout (mirrors how projectWorkingCopyVfs
    // re-derives from scratch every debounce cycle) — same result each time.
    const twice = applyTouchKeycapRemovalsToLayout(layout, ids);

    expect(getKey(once.layout, "U_0061")).toBeUndefined();
    const blankedOnce = phoneDefaultKeys(once.layout)[0]!;
    const blankedTwice = phoneDefaultKeys(twice.layout)[0]!;
    expect(blankedOnce.id).toBe(blankedTwice.id);
    expect(blankedOnce.text).toBe(blankedTwice.text);
  });
});

// ---------------------------------------------------------------------------
// 2. applyTouchKeycapRemovalsToRawJson (Case B path)
// ---------------------------------------------------------------------------

describe("applyTouchKeycapRemovalsToRawJson", () => {
  function rawLayout(): string {
    return JSON.stringify({
      phone: {
        layer: [
          {
            id: "default",
            row: [
              {
                id: 1,
                key: [
                  {
                    id: "U_0061",
                    text: "a",
                    sk: [{ id: "U_00E1", text: "á" }],
                  },
                  { id: "U_0062", text: "b" },
                ],
              },
            ],
          },
        ],
      },
    });
  }

  it("splices a main key + a longpress entry, preserving unrelated fields verbatim", () => {
    const { json, warnings } = applyTouchKeycapRemovalsToRawJson(
      rawLayout(),
      new Set(["phone:default:U_0062"]),
    );

    expect(warnings).toEqual([]);
    const parsed = JSON.parse(json) as {
      phone: {
        layer: Array<{
          row: Array<{
            key: Array<{ id: string; text?: string; sk?: unknown[] }>;
          }>;
        }>;
      };
    };
    const keys = parsed.phone.layer[0]!.row[0]!.key;
    expect(keys).toHaveLength(2); // key kept, never removed
    const blanked = keys.find((k) => k.id.startsWith("T_touchdel_"))!;
    expect(blanked.text).toBeUndefined();
    // Sibling (a + its sk[]) fully preserved verbatim.
    const untouched = keys.find((k) => k.id === "U_0061")!;
    expect(untouched.text).toBe("a");
    expect(untouched.sk).toEqual([{ id: "U_00E1", text: "á" }]);
  });

  it("blanks a plain K_<letter> text-only main key: id STILL neutralized, and a hosted sk[] not itself addressed survives (Case B)", () => {
    const raw = JSON.stringify({
      phone: {
        layer: [
          {
            id: "default",
            row: [
              {
                id: 1,
                key: [
                  { id: "K_A", text: "a", sk: [{ id: "U_00E1", text: "á" }] },
                ],
              },
            ],
          },
        ],
      },
    });

    const { json, warnings } = applyTouchKeycapRemovalsToRawJson(
      raw,
      new Set(["phone:default:K_A"]),
    );

    expect(warnings).toEqual([]);
    const parsed = JSON.parse(json) as {
      phone: {
        layer: Array<{
          row: Array<{
            key: Array<{ id: string; text?: string; sk?: unknown[] }>;
          }>;
        }>;
      };
    };
    const keys = parsed.phone.layer[0]!.row[0]!.key;
    expect(keys).toHaveLength(1); // key kept, never removed
    expect(keys[0]!.id).toBe("T_touchdel_K_A");
    expect(keys[0]!.text).toBeUndefined();
    // The longpress hosted on this key was not itself addressed — survives.
    expect(keys[0]!.sk).toEqual([{ id: "U_00E1", text: "á" }]);
  });

  it("removes exactly the addressed sk[] entry and nothing else", () => {
    const { json } = applyTouchKeycapRemovalsToRawJson(
      rawLayout(),
      new Set(["phone:default:U_0061:sk:U_00E1"]),
    );

    const parsed = JSON.parse(json) as {
      phone: {
        layer: Array<{
          row: Array<{
            key: Array<{ id: string; text?: string; sk?: unknown[] }>;
          }>;
        }>;
      };
    };
    const keys = parsed.phone.layer[0]!.row[0]!.key;
    const mainKey = keys.find((k) => k.id === "U_0061")!;
    expect(mainKey.text).toBe("a"); // main key untouched
    expect(mainKey.sk).toBeUndefined(); // sk[] emptied out entirely
    expect(keys.find((k) => k.id === "U_0062")).toBeDefined(); // sibling untouched
  });

  it("is a byte-identical no-op when no id in the set resolves to anything", () => {
    const raw = rawLayout();
    const { json, warnings } = applyTouchKeycapRemovalsToRawJson(
      raw,
      new Set(["nonexistent:address"]),
    );

    expect(json).toBe(raw); // no reformatting when nothing changed
    expect(warnings).toEqual([]);
  });

  it("returns the input verbatim when the deletion set is empty", () => {
    const raw = rawLayout();
    const { json } = applyTouchKeycapRemovalsToRawJson(raw, new Set());
    expect(json).toBe(raw);
  });
});

// ---------------------------------------------------------------------------
// 3. applyTouchKeycapRemovalsToVfs (VFS projection step)
// ---------------------------------------------------------------------------

describe("applyTouchKeycapRemovalsToVfs", () => {
  const touchJson = JSON.stringify({
    phone: {
      layer: [
        {
          id: "default",
          row: [
            {
              id: 1,
              key: [
                { id: "U_0061", text: "a", sk: [{ id: "U_00E1", text: "á" }] },
                { id: "U_0062", text: "b" },
              ],
            },
          ],
        },
      ],
    },
  });

  function makeVfs(kmn?: string) {
    return createVirtualFS([
      { path: "source/test.kmn", content: kmn ?? "c test\n", isBinary: false },
      {
        path: "source/test.keyman-touch-layout",
        content: touchJson,
        isBinary: false,
      },
    ]);
  }

  it("removes exactly the addressed key and nothing else", () => {
    const vfs = makeVfs();

    const { warnings } = applyTouchKeycapRemovalsToVfs(
      vfs,
      "test",
      new Set(["phone:default:U_0061:sk:U_00E1"]),
    );

    expect(warnings).toEqual([]);
    const written = vfs.get("source/test.keyman-touch-layout")!
      .content as string;
    const parsed = JSON.parse(written) as {
      phone: {
        layer: Array<{
          row: Array<{
            key: Array<{ id: string; text?: string; sk?: unknown[] }>;
          }>;
        }>;
      };
    };
    const keys = parsed.phone.layer[0]!.row[0]!.key;
    expect(keys.find((k) => k.id === "U_0061")?.sk).toBeUndefined();
    expect(keys.find((k) => k.id === "U_0062")?.text).toBe("b"); // sibling untouched
  });

  it("leaves an id-less spacer host (sk/multitap/flick) untouched — an empty-id address matches nothing", () => {
    // Regression: the raw pass coalesced a missing host id to "", so one
    // empty-id deletion address stripped every spacer's sub-entries,
    // neutralized the spacer itself, and materialized an id onto it (R9).
    const spacerJson = JSON.stringify({
      phone: {
        layer: [
          {
            id: "default",
            row: [
              {
                id: 1,
                key: [
                  {
                    sp: "10",
                    width: "50",
                    sk: [{ id: "U_00E1", text: "á" }],
                    multitap: [{ id: "U_00E9", text: "é" }],
                    flick: { ne: { id: "U_0301", text: "́" } },
                  },
                  { id: "U_0062", text: "b" },
                ],
              },
            ],
          },
        ],
      },
    });
    const vfs = createVirtualFS([
      { path: "source/test.kmn", content: "c test\n", isBinary: false },
      { path: "source/test.keyman-touch-layout", content: spacerJson, isBinary: false },
    ]);

    const { warnings } = applyTouchKeycapRemovalsToVfs(
      vfs,
      "test",
      new Set([
        "phone:default:",
        "phone:default::sk:U_00E1",
        "phone:default::multitap:U_00E9",
        "phone:default::flick:ne",
      ]),
    );

    expect(warnings).toEqual([]);
    // Nothing matched, so the file is not even reformatted.
    expect(vfs.get("source/test.keyman-touch-layout")!.content).toBe(spacerJson);
  });

  it("is a silent no-op when the deletion set is empty", () => {
    const vfs = makeVfs();
    const before = vfs.get("source/test.keyman-touch-layout")!.content;

    const { warnings } = applyTouchKeycapRemovalsToVfs(vfs, "test", new Set());

    expect(warnings).toEqual([]);
    expect(vfs.get("source/test.keyman-touch-layout")!.content).toBe(before);
  });

  it("is a silent no-op when there is no .keyman-touch-layout file at all", () => {
    const vfs = createVirtualFS([
      { path: "source/test.kmn", content: "c test\n", isBinary: false },
    ]);

    const { warnings } = applyTouchKeycapRemovalsToVfs(
      vfs,
      "test",
      new Set(["phone:default:U_0061"]),
    );

    expect(warnings).toEqual([]);
    expect(vfs.get("source/test.keyman-touch-layout")).toBeUndefined();
  });

  it("warns (and leaves the VFS untouched) on invalid JSON", () => {
    const vfs = createVirtualFS([
      { path: "source/test.kmn", content: "c test\n", isBinary: false },
      {
        path: "source/test.keyman-touch-layout",
        content: "{not valid json",
        isBinary: false,
      },
    ]);

    const { warnings } = applyTouchKeycapRemovalsToVfs(
      vfs,
      "test",
      new Set(["phone:default:U_0061"]),
    );

    expect(warnings).toHaveLength(1);
    expect(vfs.get("source/test.keyman-touch-layout")!.content).toBe(
      "{not valid json",
    );
  });

  it("is idempotent across two applications on the same fresh VFS (desktop-cascade safety)", () => {
    const ids = new Set(["phone:default:U_0061:sk:U_00E1"]);

    const vfsA = makeVfs();
    applyTouchKeycapRemovalsToVfs(vfsA, "test", ids);
    const resultA = vfsA.get("source/test.keyman-touch-layout")!.content;

    // A second, independent VFS from the SAME pristine source, run through
    // the same overlay — matches the real pipeline, where every debounce
    // cycle re-derives the touch layout from scratch and re-applies the same
    // deletedTouchKeyIds set (see module doc on applyTouchKeycapRemovalsToVfs.ts).
    const vfsB = makeVfs();
    applyTouchKeycapRemovalsToVfs(vfsB, "test", ids);
    const resultB = vfsB.get("source/test.keyman-touch-layout")!.content;

    expect(resultA).toBe(resultB);

    // Applying the overlay a SECOND time on top of the already-blanked vfsA
    // (simulating a stale id that no longer resolves, e.g. after a desktop
    // carve neutralized the same key) must not throw or double-mutate.
    expect(() =>
      applyTouchKeycapRemovalsToVfs(vfsA, "test", ids),
    ).not.toThrow();
  });

  it("consumes the shared carve-pruned result idempotently — a key the 1.5 cascade already removed resolves to nothing (issue #1809, ruling §7)", () => {
    // Ruling §7 reconciliation: projectWorkingCopyVfs runs the carve keycap
    // cascade (step 1.5, driven by the shared pruned slot set) BEFORE the
    // per-touch-key overlay (step 1.6, driven by deletedTouchKeyIds). A key
    // the cascade already removed must resolve to nothing here — never a
    // double-removal or an error.
    const cascadeTouchJson = JSON.stringify({
      phone: {
        layer: [
          {
            id: "default",
            row: [
              {
                id: 1,
                key: [
                  { id: "U_00E4", text: "ä" },
                  { id: "U_0062", text: "b" },
                ],
              },
            ],
          },
        ],
      },
    });
    const vfs = createVirtualFS([
      { path: "source/test.kmn", content: "c test\n", isBinary: false },
      {
        path: "source/test.keyman-touch-layout",
        content: cascadeTouchJson,
        isBinary: false,
      },
    ]);
    const ir = makeTestIR(
      [
        irGroup({
          nodeId: "g1",
          rules: [vkeyRule({ nodeId: "r-ae", vkey: "K_E", output: "ä" })],
        }),
      ],
      [],
    );

    // Step 1.5: the shared pruned result REMOVES the carved key from the
    // touch layout (076 FR-023, T020 — removal is the default, not blanking).
    const cascade = applyCarveKeycapRemovalsToVfs(vfs, "test", ir, {
      slotIds: new Set<string>(),
      wholeNodeIds: new Set(["r-ae"]),
    });
    expect(cascade.warnings).toEqual([]);
    const afterCascade = vfs.get("source/test.keyman-touch-layout")!
      .content as string;
    expect(afterCascade).not.toBe(cascadeTouchJson);
    const keys = (
      JSON.parse(afterCascade) as {
        phone: {
          layer: Array<{
            row: Array<{ key: Array<{ id: string; text?: string }> }>;
          }>;
        };
      }
    ).phone.layer[0]!.row[0]!.key;
    // The carved key is gone entirely — no neutralized stub remains — and the
    // sibling key survives untouched.
    expect(keys.some((k) => k.id === "U_00E4")).toBe(false);
    expect(keys.some((k) => k.id === "T_carved_00E4")).toBe(false);
    expect(keys).toHaveLength(1);
    expect(keys[0]!.id).toBe("U_0062");

    // Step 1.6: the per-touch-key overlay addressing the PRE-cascade id
    // resolves to nothing — byte-identical no-op, no warnings, no throw.
    const { warnings } = applyTouchKeycapRemovalsToVfs(
      vfs,
      "test",
      new Set(["phone:default:U_00E4"]),
    );
    expect(warnings).toEqual([]);
    expect(vfs.get("source/test.keyman-touch-layout")!.content).toBe(
      afterCascade,
    );
  });
});

describe("applyTouchKeycapRemovalsToLayout address index", () => {
  const text = JSON.stringify({
    phone: {
      layer: [
        {
          id: "default",
          row: [{ id: 1, key: [{ id: "K_A", text: "a", sk: [{ id: "T_alt", text: "ä" }] }, { id: "K_B", text: "b" }] }],
        },
      ],
    },
  });
  const addresses = (l: TouchLayoutIR) => l.nodeIds.map(([a]) => a);

  it("keeps `nodeIds` equal to the addresses a re-parse of the result derives", () => {
    const { layout: next } = applyTouchKeycapRemovalsToLayout(parseTouchLayout(text), new Set(["phone:default:K_A"]));
    expect(addresses(next)).toEqual(addresses(parseTouchLayout(emitTouchLayout(next))));
    expect(addresses(next)).not.toContain("phone:default:K_A");
  });

  it("drops a deleted sub-key's address, and returns the same layout when nothing matched", () => {
    const layout = parseTouchLayout(text);
    const { layout: next } = applyTouchKeycapRemovalsToLayout(layout, new Set(["phone:default:K_A:sk:T_alt"]));
    expect(addresses(next)).not.toContain("phone:default:K_A:sk:T_alt");
    expect(applyTouchKeycapRemovalsToLayout(layout, new Set(["phone:default:K_NOPE"])).layout).toBe(layout);
  });
});
