import { describe, expect, it } from "vitest";
import { markAttachmentsFromWorklist } from "./markAttachments.ts";

const CARON = "\u030C";
const ACUTE = "\u0301";
const CIRCUMFLEX = "\u0302";

describe("markAttachmentsFromWorklist", () => {
  it("keeps bare bases, drops precomposed units, minus the blocked pairs per mark", () => {
    const result = markAttachmentsFromWorklist({
      ownLetterUnits: ["a", "e", "k", "é"],
      markUnits: [
        { mark: CARON, inputOrder: "postfix" },
        { mark: ACUTE, inputOrder: "postfix" },
      ],
      blockedCombinations: [
        { base: "k", mark: CARON },
        { base: "e", mark: ACUTE },
      ],
    });
    expect(result).toEqual({ [CARON]: ["a", "e"], [ACUTE]: ["a", "k"] });
  });

  it("adds the precomposed prefix of an attested stack to the stacking mark's bases (#2335)", () => {
    const result = markAttachmentsFromWorklist(
      {
        ownLetterUnits: ["e", "E", "a"],
        markUnits: [
          { mark: CIRCUMFLEX, inputOrder: "postfix" },
          { mark: ACUTE, inputOrder: "postfix" },
        ],
        blockedCombinations: [],
      },
      [{ base: "e", marks: [CIRCUMFLEX, ACUTE] }],
    );
    // Acute follows e-circumflex (and its capital counterpart) on screen
    // under ready-made, so both prefixes are acute bases; circumflex, the
    // first mark of the stack, gains no prefix.
    expect(result[ACUTE]).toEqual(["e", "E", "a", "\u00EA", "\u00CA"]);
    expect(result[CIRCUMFLEX]).toEqual(["e", "E", "a"]);
  });

  it("a blocked pair in the stack run withholds the stacking prefix", () => {
    const result = markAttachmentsFromWorklist(
      {
        ownLetterUnits: ["e", "a"],
        markUnits: [
          { mark: CIRCUMFLEX, inputOrder: "postfix" },
          { mark: ACUTE, inputOrder: "postfix" },
        ],
        blockedCombinations: [{ base: "e", mark: CIRCUMFLEX }],
      },
      [{ base: "e", marks: [CIRCUMFLEX, ACUTE] }],
    );
    expect(result[ACUTE]).toEqual(["e", "a"]);
  });

  it("is empty when there are no mark units", () => {
    expect(
      markAttachmentsFromWorklist({ ownLetterUnits: ["a"], markUnits: [], blockedCombinations: [] }),
    ).toEqual({});
  });
});
