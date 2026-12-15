// characterClass — inventory-driven mark-class derivation for the physical
// gallery's character-class scope (spec §7.7).

import { describe, it, expect } from "vitest";
import { characterClassFor } from "./characterClass.ts";

describe("characterClassFor", () => {
  it("groups inventory characters sharing the same mark on different bases", () => {
    const proposal = characterClassFor("á", ["á", "é", "í", "à", "ŋ"]);
    expect(proposal?.classId).toBe("mark:U+0301");
    expect(proposal?.members).toEqual([
      { char: "á", base: "a" },
      { char: "é", base: "e" },
      { char: "í", base: "i" },
    ]);
  });

  it("only offers characters in the inventory — never Unicode extras", () => {
    const proposal = characterClassFor("á", ["á", "é"]);
    expect(proposal?.members.map((m) => m.char)).toEqual(["á", "é"]);
  });

  it("returns null when no sibling shares the mark", () => {
    expect(characterClassFor("á", ["á", "à", "ŋ"])).toBeNull();
  });

  it("returns null for a character that does not decompose", () => {
    expect(characterClassFor("ŋ", ["ŋ", "á", "é"])).toBeNull();
    expect(characterClassFor("a", ["a", "á", "é"])).toBeNull();
  });

  it("keeps case-distinct bases as distinct members", () => {
    const proposal = characterClassFor("á", ["á", "Á", "é"]);
    expect(proposal?.members.map((m) => m.char)).toEqual(["á", "Á", "é"]);
  });

  it("requires the exact mark sequence, not just a shared first mark", () => {
    // ấ = a + circumflex + acute; é = e + acute. Different sequences.
    expect(characterClassFor("ấ", ["ấ", "é"])).toBeNull();
    const proposal = characterClassFor("ấ", ["ấ", "ế"]);
    expect(proposal?.classId).toBe("mark:U+0302+U+0301");
    expect(proposal?.members.map((m) => m.char)).toEqual(["ấ", "ế"]);
  });
});
