// Carve notices must surface through onWarnings (KMCMP 5251101 cycle-3):
// emptying a constituent of an unused composite strips the dangling
// outs() item and records a notice in the engine pipeline; the studio
// seam previously destructured only warnings, so the removal was silent.

import { describe, it, expect } from "vitest";
import {
  charStore,
  irGroup,
  makeTestIR,
  vkeyRule,
} from "@keyboard-studio/contracts/fixtures";
import { applyCarveMutate } from "./editorMutate.ts";

describe("applyCarveMutate onWarnings", () => {
  it("routes the dangling-outs() strip notice to onWarnings", () => {
    const ir = makeTestIR({
      stores: [
        charStore({ name: "vowelK", chars: ["a", "e"] }),
        charStore({ name: "vowelAK", chars: ["ä", "Ä"] }),
        charStore({
          name: "allvowelK",
          items: [
            { kind: "outs", storeRef: "vowelK" },
            { kind: "outs", storeRef: "vowelAK" },
          ],
        }),
      ],
      groups: [
        irGroup({ rules: [vkeyRule({ nodeId: "rule#a", vkey: "K_A", output: "a" })] }),
      ],
    });

    const surfaced: string[] = [];
    const carved = applyCarveMutate(
      ir,
      new Set(),
      new Set(["store#vowelAK#0", "store#vowelAK#1"]),
      new Set(),
      { onWarnings: (w) => surfaced.push(...w) },
    );

    expect(carved.stores.some((s) => s.name === "vowelAK")).toBe(false);
    expect(
      carved.stores.find((s) => s.name === "allvowelK")?.items,
    ).toEqual([{ kind: "outs", storeRef: "vowelK" }]);
    expect(surfaced.some((n) => n.includes("outs(vowelAK)"))).toBe(true);
  });

  it("does not surface the routine coordinated paired-store drop as a warning", () => {
    const ir = makeTestIR({
      stores: [
        charStore({ name: "dkfX", chars: ["a", "b", "c"] }),
        charStore({ name: "dktX", chars: ["À", "ε", "x"] }),
      ],
      groups: [
        irGroup({
          rules: [
            {
              nodeId: "rule#dk",
              context: [
                { kind: "deadkey", id: 0x003b },
                { kind: "any", storeRef: "dkfX" },
              ],
              output: [{ kind: "index", storeRef: "dktX", offset: 2 }],
            },
          ],
        }),
      ],
    });

    const surfaced: string[] = [];
    applyCarveMutate(ir, new Set(), new Set(["store#dktX#1"]), new Set(), {
      onWarnings: (w) => surfaced.push(...w),
    });

    expect(surfaced).toEqual([]);
  });
});
