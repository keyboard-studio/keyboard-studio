// Touch key-id minting (issue #2335): a character with no precomposed form
// must keep every code point in its U_ id — the old encoder kept only the
// first, so ɛ + combining acute minted the bare-ɛ id and the mark vanished.
import { describe, expect, it } from "vitest";
import { charToUnicodeKeyId, unicodeKeyIdToChar } from "./touch-ids.js";

const ACUTE = "́";

describe("charToUnicodeKeyId (#2335)", () => {
  it("encodes every code point of a combination with no precomposed form", () => {
    expect(charToUnicodeKeyId("ɛ" + ACUTE)).toBe("U_025B_0301");
  });

  it("is unchanged for single characters and precomposed equivalents", () => {
    expect(charToUnicodeKeyId("a")).toBe("U_0061");
    expect(charToUnicodeKeyId("à")).toBe("U_00E0");
    // NFD input mints the precomposed id, as before.
    expect(charToUnicodeKeyId("a" + ACUTE)).toBe("U_00E1");
    expect(charToUnicodeKeyId("á")).toBe("U_00E1");
  });

  it("round-trips through the decoder", () => {
    for (const s of ["a", "à", "ɛ" + ACUTE, "ế"]) {
      expect(unicodeKeyIdToChar(charToUnicodeKeyId(s))).toBe(s.normalize("NFC"));
    }
  });

  it("keeps the empty-input fallback", () => {
    expect(charToUnicodeKeyId("")).toBe("U_FFFD");
  });
});
