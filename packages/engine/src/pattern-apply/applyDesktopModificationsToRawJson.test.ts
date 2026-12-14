/**
 * Unit tests for applyDesktopModificationsToRawJson.
 *
 * Tests are grouped into:
 *   1. Unmodified fields preserved byte-for-byte (per-key layer, displayUnderlying,
 *      font/fontsize, string-form sp/width/pad)
 *   2. Removals — purge every producer form, every platform
 *   3. Removals — canonical (NFC) matching, including an NFD-stored occurrence
 *   4. Removals — primary-key removal yields an inert placeholder, geometry intact
 *   5. Placements — host-present (empty host / non-empty host) and host-absent fallback
 *   6. No "provenance" key anywhere in the output JSON
 *   7. No mutation of the input string
 */

import { describe, it, expect } from "vitest";
import { applyDesktopModificationsToRawJson } from "./applyDesktopModificationsToRawJson.js";
import { BLANK_KEY_ID, BLANK_KEY_SP } from "./touch-mechanism-shared.js";

// ---------------------------------------------------------------------------
// Fixture helpers
// ---------------------------------------------------------------------------

/**
 * A raw fixture carrying fields emitTouchLayout does NOT preserve, so a
 * parse->IR->re-emit implementation would fail these tests (R9's whole point):
 * per-key `layer`, `displayUnderlying`, `font`/`fontsize`, and string-form
 * `sp`/`width`/`pad`.
 */
function makeFixtureJson(): string {
  return JSON.stringify({
    phone: {
      displayUnderlying: true,
      font: "Andika",
      fontsize: "14pt",
      layer: [
        {
          id: "default",
          row: [
            {
              id: 1,
              key: [
                { id: "K_A", text: "a", layer: "default", sp: "0", width: "100", pad: "15" },
                { id: "K_B", text: "b", sp: "1", width: "90", pad: "10" },
              ],
            },
          ],
        },
        { id: "shift", row: [{ id: 1, key: [{ id: "K_A", text: "A" }] }] },
      ],
    },
  });
}

/** Build a minimal raw touch layout JSON string with a phone-only platform. */
function makePhoneOnlyJson(
  defaultKeys: Array<{ id: string; text?: string; output?: string; sk?: unknown[]; multitap?: unknown[]; flick?: Record<string, unknown>; [k: string]: unknown }>,
): string {
  return JSON.stringify({
    phone: {
      layer: [
        { id: "default", row: [{ id: 1, key: defaultKeys }] },
        { id: "shift", row: [{ id: 1, key: [{ id: "K_SHIFT", text: "Shift" }] }] },
      ],
    },
  });
}

/** Build a raw touch layout JSON string with an explicit shift layer keyset
 *  (for case-derived layer targeting tests). */
function makePhoneWithShiftJson(
  defaultKeys: Array<{ id: string; text?: string; output?: string; sk?: unknown[] }>,
  shiftKeys: Array<{ id: string; text?: string; output?: string; sk?: unknown[] }>,
): string {
  return JSON.stringify({
    phone: {
      layer: [
        { id: "default", row: [{ id: 1, key: defaultKeys }] },
        { id: "shift", row: [{ id: 1, key: shiftKeys }] },
      ],
    },
  });
}

/** Build a raw touch layout JSON string with NO shift layer at all (for the
 *  absent-target-layer fallback test). */
function makePhoneNoShiftJson(
  defaultKeys: Array<{ id: string; text?: string; output?: string }>,
): string {
  return JSON.stringify({
    phone: {
      layer: [{ id: "default", row: [{ id: 1, key: defaultKeys }] }],
    },
  });
}

/** Build a minimal raw touch layout JSON string with both tablet and phone platforms. */
function makeTabletPhoneJson(
  tabletDefaultKeys: Array<{ id: string; text?: string; sk?: unknown[] }>,
  phoneDefaultKeys: Array<{ id: string; text?: string }>,
): string {
  return JSON.stringify({
    tablet: { layer: [{ id: "default", row: [{ id: 1, key: tabletDefaultKeys }] }] },
    phone: { layer: [{ id: "default", row: [{ id: 1, key: phoneDefaultKeys }] }] },
  });
}

// ---------------------------------------------------------------------------
// 1. Unmodified fields preserved byte-for-byte
// ---------------------------------------------------------------------------

describe("applyDesktopModificationsToRawJson — byte-preservation of unmodified fields", () => {
  it("preserves per-key layer, displayUnderlying, font/fontsize, and string-form sp/width/pad", () => {
    const json = makeFixtureJson();
    const { json: out, warnings } = applyDesktopModificationsToRawJson(json, {
      removals: [],
      placements: [],
    });
    expect(warnings).toHaveLength(0);

    const parsed = JSON.parse(out) as {
      phone: {
        displayUnderlying: boolean;
        font: string;
        fontsize: string;
        layer: Array<{ id: string; row: Array<{ key: Array<Record<string, unknown>> }> }>;
      };
    };
    expect(parsed.phone.displayUnderlying).toBe(true);
    expect(parsed.phone.font).toBe("Andika");
    expect(parsed.phone.fontsize).toBe("14pt");

    const defLayer = parsed.phone.layer.find((l) => l.id === "default")!;
    const ka = defLayer.row.flatMap((r) => r.key).find((k) => k["id"] === "K_A")!;
    expect(ka["layer"]).toBe("default");
    expect(ka["sp"]).toBe("0");
    expect(ka["width"]).toBe("100");
    expect(ka["pad"]).toBe("15");

    const kb = defLayer.row.flatMap((r) => r.key).find((k) => k["id"] === "K_B")!;
    expect(kb["sp"]).toBe("1");
    expect(kb["width"]).toBe("90");
    expect(kb["pad"]).toBe("10");

    // The shift layer (untouched) is preserved verbatim too.
    const shiftLayer = parsed.phone.layer.find((l) => l.id === "shift")!;
    expect(shiftLayer.row.flatMap((r) => r.key).find((k) => k["id"] === "K_A")!["text"]).toBe("A");
  });

  it("input is byte-identical to output (as parsed structures) when mods is empty", () => {
    const json = makeFixtureJson();
    const { json: out } = applyDesktopModificationsToRawJson(json, { removals: [], placements: [] });
    expect(JSON.parse(out)).toEqual(JSON.parse(json));
  });
});

// ---------------------------------------------------------------------------
// 2. Removals — purge every producer form, every platform
// ---------------------------------------------------------------------------

describe("applyDesktopModificationsToRawJson — removals purge every producer form", () => {
  it("drops a matching sk[] entry", () => {
    const json = makePhoneOnlyJson([{ id: "K_A", text: "z", sk: [{ id: "U_00E1", text: "á" }] }]);
    const { json: out, warnings } = applyDesktopModificationsToRawJson(json, {
      removals: ["á"],
      placements: [],
    });
    expect(warnings).toHaveLength(0);
    const parsed = JSON.parse(out) as { phone: { layer: Array<{ id: string; row: Array<{ key: Array<{ id: string; sk?: unknown[] }> }> }> } };
    const defLayer = parsed.phone.layer.find((l) => l.id === "default")!;
    const ka = defLayer.row.flatMap((r) => r.key).find((k) => k.id === "K_A")!;
    expect(ka.sk ?? []).toHaveLength(0);
  });

  it("drops a matching multitap[] entry", () => {
    const json = makePhoneOnlyJson([{ id: "K_A", text: "z", multitap: [{ id: "U_00E2", text: "â" }] }]);
    const { json: out } = applyDesktopModificationsToRawJson(json, { removals: ["â"], placements: [] });
    const parsed = JSON.parse(out) as { phone: { layer: Array<{ id: string; row: Array<{ key: Array<{ id: string; multitap?: unknown[] }> }> }> } };
    const defLayer = parsed.phone.layer.find((l) => l.id === "default")!;
    const ka = defLayer.row.flatMap((r) => r.key).find((k) => k.id === "K_A")!;
    expect(ka.multitap ?? []).toHaveLength(0);
  });

  it("drops a matching flick{} entry (direction removed)", () => {
    const json = makePhoneOnlyJson([{ id: "K_A", text: "z", flick: { n: { id: "U_00E0", text: "à" } } }]);
    const { json: out } = applyDesktopModificationsToRawJson(json, { removals: ["à"], placements: [] });
    const parsed = JSON.parse(out) as { phone: { layer: Array<{ id: string; row: Array<{ key: Array<{ id: string; flick?: Record<string, unknown> }> }> }> } };
    const defLayer = parsed.phone.layer.find((l) => l.id === "default")!;
    const ka = defLayer.row.flatMap((r) => r.key).find((k) => k.id === "K_A")!;
    expect(ka.flick?.["n"]).toBeUndefined();
  });

  it("purges the char across BOTH the tablet and phone platforms", () => {
    const json = makeTabletPhoneJson(
      [{ id: "K_A", text: "a" }],
      [{ id: "K_A", text: "x", sk: [{ id: "U_0061", text: "a" }] }],
    );
    const { json: out } = applyDesktopModificationsToRawJson(json, { removals: ["a"], placements: [] });
    const parsed = JSON.parse(out) as {
      tablet: { layer: Array<{ id: string; row: Array<{ key: Array<Record<string, unknown>> }> }> };
      phone: { layer: Array<{ id: string; row: Array<{ key: Array<{ id: string; sk?: unknown[] }> }> }> };
    };

    // Tablet K_A's primary production ("a") is carved -> inert placeholder.
    const tabletDef = parsed.tablet.layer.find((l) => l.id === "default")!;
    const tabletKeys = tabletDef.row.flatMap((r) => r.key);
    expect(tabletKeys.find((k) => k["id"] === "K_A")).toBeUndefined();
    expect(tabletKeys.some((k) => k["id"] === BLANK_KEY_ID)).toBe(true);

    // Phone K_A's sk[] entry for "a" is dropped too.
    const phoneDef = parsed.phone.layer.find((l) => l.id === "default")!;
    const phoneKa = phoneDef.row.flatMap((r) => r.key).find((k) => k.id === "K_A")!;
    expect(phoneKa.sk ?? []).toHaveLength(0);
  });

  it("keeps gesture entries for OTHER characters on the same key", () => {
    const json = makePhoneOnlyJson([
      {
        id: "K_A",
        text: "z",
        sk: [
          { id: "U_00E1", text: "á" },
          { id: "U_00E0", text: "à" },
        ],
      },
    ]);
    const { json: out } = applyDesktopModificationsToRawJson(json, { removals: ["á"], placements: [] });
    const parsed = JSON.parse(out) as { phone: { layer: Array<{ id: string; row: Array<{ key: Array<{ id: string; sk?: Array<{ text?: string }> }> }> }> } };
    const defLayer = parsed.phone.layer.find((l) => l.id === "default")!;
    const ka = defLayer.row.flatMap((r) => r.key).find((k) => k.id === "K_A")!;
    expect(ka.sk).toHaveLength(1);
    expect(ka.sk![0]!.text).toBe("à");
  });
});

// ---------------------------------------------------------------------------
// 3. Removals — canonical (NFC) matching
// ---------------------------------------------------------------------------

describe("applyDesktopModificationsToRawJson — canonical NFC matching", () => {
  it("removes an NFD-stored occurrence (base + combining mark) of an NFC removal entry", () => {
    // "á" as NFD: "a" (U+0061) + combining acute (U+0301) — built explicitly
    // so this test's meaning can't drift if the source file's own encoding
    // ever gets renormalized.
    const nfdText = "a" + String.fromCharCode(0x0301);
    const json = makePhoneOnlyJson([{ id: "K_A", text: nfdText }]);
    const { json: out } = applyDesktopModificationsToRawJson(json, {
      removals: ["á"], // precomposed "a with acute"
      placements: [],
    });
    const parsed = JSON.parse(out) as { phone: { layer: Array<{ id: string; row: Array<{ key: Array<Record<string, unknown>> }> }> } };
    const defLayer = parsed.phone.layer.find((l) => l.id === "default")!;
    const allKeys = defLayer.row.flatMap((r) => r.key);
    expect(allKeys.find((k) => k["id"] === "K_A")).toBeUndefined();
    const placeholder = allKeys.find((k) => k["id"] === BLANK_KEY_ID)!;
    expect(placeholder).toBeDefined();
    expect(placeholder["text"]).toBeUndefined();
  });

  it("removes an NFD-stored sk[] entry for an NFC removal", () => {
    const nfdText = "a" + String.fromCharCode(0x0301);
    const json = makePhoneOnlyJson([{ id: "K_B", text: "b", sk: [{ id: "K_SK", text: nfdText }] }]);
    const { json: out } = applyDesktopModificationsToRawJson(json, {
      removals: ["á"],
      placements: [],
    });
    const parsed = JSON.parse(out) as { phone: { layer: Array<{ id: string; row: Array<{ key: Array<{ id: string; sk?: unknown[] }> }> }> } };
    const defLayer = parsed.phone.layer.find((l) => l.id === "default")!;
    const kb = defLayer.row.flatMap((r) => r.key).find((k) => k.id === "K_B")!;
    expect(kb.sk ?? []).toHaveLength(0);
  });

  it("removes a key whose primary production is a multi-codepoint U_ id (base + combining mark)", () => {
    // U_0061_0303 decodes to "a" (U+0061) + combining tilde (U+0303) -> NFC
    // matches the precomposed "a with tilde" (U+00E3) removal entry.
    const precomposedATilde = String.fromCharCode(0x00e3);
    const json = makePhoneOnlyJson([{ id: "U_0061_0303" }]);
    const { json: out } = applyDesktopModificationsToRawJson(json, {
      removals: [precomposedATilde],
      placements: [],
    });
    const parsed = JSON.parse(out) as { phone: { layer: Array<{ id: string; row: Array<{ key: Array<Record<string, unknown>> }> }> } };
    const defLayer = parsed.phone.layer.find((l) => l.id === "default")!;
    const allKeys = defLayer.row.flatMap((r) => r.key);
    expect(allKeys.find((k) => k["id"] === "U_0061_0303")).toBeUndefined();
    const placeholder = allKeys.find((k) => k["id"] === BLANK_KEY_ID)!;
    expect(placeholder).toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// 4. Removals — primary-key removal yields inert placeholder, geometry intact
// ---------------------------------------------------------------------------

describe("applyDesktopModificationsToRawJson — primary-key removal produces an inert placeholder", () => {
  it("never deletes the key object; row geometry/other fields survive verbatim", () => {
    const json = makePhoneOnlyJson([
      { id: "K_A", text: "a", sp: "0", width: "100", pad: "15", nextlayer: "shift" },
      { id: "K_B", text: "b" },
    ]);
    const { json: out, warnings } = applyDesktopModificationsToRawJson(json, {
      removals: ["a"],
      placements: [],
    });
    expect(warnings).toHaveLength(0);

    const parsed = JSON.parse(out) as { phone: { layer: Array<{ id: string; row: Array<{ key: Array<Record<string, unknown>> }> }> } };
    const defLayer = parsed.phone.layer.find((l) => l.id === "default")!;
    const allKeys = defLayer.row.flatMap((r) => r.key);
    // Row still has exactly 2 keys — the key object was never dropped.
    expect(allKeys).toHaveLength(2);

    const placeholder = allKeys.find((k) => k["id"] === BLANK_KEY_ID)!;
    expect(placeholder).toBeDefined();
    expect(placeholder["text"]).toBeUndefined();
    // Geometry survives verbatim, wire strings and all — the R9 reason the key
    // object is kept rather than deleted.
    expect(placeholder["width"]).toBe("100");
    expect(placeholder["pad"]).toBe("15");
    expect(placeholder["nextlayer"]).toBe("shift");
    // `sp` is deliberately overwritten with the non-interactive spacer class —
    // see the IR twin's version of this assertion for why. The spelling already
    // on the key is kept (owner ruling 2026-12-03): the source wrote `"0"`, so
    // the blank is the string `"10"`.
    expect(placeholder["sp"]).toBe("10");
  });

  it("keeps a numeric `sp` spelling, and writes a number where the key had none", () => {
    const json = makePhoneOnlyJson([
      { id: "K_A", text: "a", sp: 0 },
      { id: "K_B", text: "b" },
    ]);
    const { json: out } = applyDesktopModificationsToRawJson(json, { removals: ["a", "b"], placements: [] });
    const parsed = JSON.parse(out) as { phone: { layer: Array<{ row: Array<{ key: Array<Record<string, unknown>> }> }> } };
    const keys = parsed.phone.layer.flatMap((l) => l.row.flatMap((r) => r.key));
    expect(keys.filter((k) => k["id"] === BLANK_KEY_ID).map((k) => k["sp"])).toEqual([10, 10]);
  });

  // The raw twin's half of the retired `T_removed_<n>` mint — see the IR
  // twin's version of this test for the reasoning and the cost.
  it("writes every emptied key as the same corpus blank", () => {
    const json = makePhoneOnlyJson([
      { id: "K_A", text: "a" },
      { id: "K_B", text: "b" },
      { id: "K_C", text: "c" },
    ]);
    const { json: out } = applyDesktopModificationsToRawJson(json, {
      removals: ["a", "b", "c"],
      placements: [],
    });
    const parsed = JSON.parse(out) as { phone: { layer: Array<{ id: string; row: Array<{ key: Array<Record<string, unknown>> }> }> } };
    const defLayer = parsed.phone.layer.find((l) => l.id === "default")!;
    const keys = defLayer.row.flatMap((r) => r.key);
    expect(keys.map((k) => k["id"])).toEqual([BLANK_KEY_ID, BLANK_KEY_ID, BLANK_KEY_ID]);
    expect(keys.map((k) => k["sp"])).toEqual([BLANK_KEY_SP, BLANK_KEY_SP, BLANK_KEY_SP]);
  });
});

// ---------------------------------------------------------------------------
// 5. Placements
// ---------------------------------------------------------------------------

describe("applyDesktopModificationsToRawJson — placements", () => {
  it("lands on an empty host key as its own production", () => {
    const json = makePhoneOnlyJson([{ id: "K_X" }]); // no text/output
    const { json: out, warnings } = applyDesktopModificationsToRawJson(json, {
      removals: [],
      placements: [{ char: "ñ", baseKey: "K_X" }],
    });
    expect(warnings).toHaveLength(0);
    const parsed = JSON.parse(out) as { phone: { layer: Array<{ id: string; row: Array<{ key: Array<Record<string, unknown>> }> }> } };
    const defLayer = parsed.phone.layer.find((l) => l.id === "default")!;
    const placed = defLayer.row.flatMap((r) => r.key).find((k) => k["id"] === "U_00F1")!;
    expect(placed).toBeDefined();
    expect(placed["text"]).toBe("ñ");
  });

  it("lands on a non-empty host key as a longpress (sk[]) alternate", () => {
    const json = makePhoneOnlyJson([{ id: "K_A", text: "a" }]);
    const { json: out, warnings } = applyDesktopModificationsToRawJson(json, {
      removals: [],
      placements: [{ char: "á", baseKey: "K_A" }],
    });
    expect(warnings).toHaveLength(0);
    const parsed = JSON.parse(out) as { phone: { layer: Array<{ id: string; row: Array<{ key: Array<{ id: string; sk?: Array<{ text?: string }> }> }> }> } };
    const defLayer = parsed.phone.layer.find((l) => l.id === "default")!;
    const ka = defLayer.row.flatMap((r) => r.key).find((k) => k.id === "K_A")!;
    expect(ka.sk).toHaveLength(1);
    expect(ka.sk![0]!.text).toBe("á");
  });

  it("warns and places via fallback when hostKey is absent from the layer", () => {
    const json = makePhoneOnlyJson([{ id: "K_A", text: "a" }]);
    const { json: out, warnings } = applyDesktopModificationsToRawJson(json, {
      removals: [],
      placements: [{ char: "ñ", baseKey: "K_NONEXISTENT" }],
    });
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/K_NONEXISTENT/);
    const parsed = JSON.parse(out) as { phone: { layer: Array<{ id: string; row: Array<{ key: Array<Record<string, unknown>> }> }> } };
    const defLayer = parsed.phone.layer.find((l) => l.id === "default")!;
    expect(defLayer.row.flatMap((r) => r.key).some((k) => k["id"] === "U_00F1")).toBe(true);
  });

  it("NFC-normalizes an NFD placement char so text and id agree", () => {
    // "n" + combining tilde (U+006E U+0303), NFD form of "ñ" (U+00F1).
    const nfdChar = "n" + "̃";
    const json = makePhoneOnlyJson([{ id: "K_X" }]); // no text/output
    const { json: out, warnings } = applyDesktopModificationsToRawJson(json, {
      removals: [],
      placements: [{ char: nfdChar, baseKey: "K_X" }],
    });
    expect(warnings).toHaveLength(0);
    const parsed = JSON.parse(out) as { phone: { layer: Array<{ id: string; row: Array<{ key: Array<Record<string, unknown>> }> }> } };
    const defLayer = parsed.phone.layer.find((l) => l.id === "default")!;
    const placed = defLayer.row.flatMap((r) => r.key).find((k) => k["id"] === "U_00F1")!;
    expect(placed).toBeDefined();
    expect(placed["text"]).toBe("ñ");
  });
});

// ---------------------------------------------------------------------------
// 5b. Placements — case-derived layer targeting
// ---------------------------------------------------------------------------

describe("applyDesktopModificationsToRawJson — placements target the case-derived layer", () => {
  it("lands an uppercase char on the shift layer's host key (empty host -> primary)", () => {
    const json = makePhoneWithShiftJson(
      [{ id: "K_A", text: "a" }],
      [{ id: "K_A" }], // empty shift-layer host
    );
    const { json: out, warnings } = applyDesktopModificationsToRawJson(json, {
      removals: [],
      placements: [{ char: "Á", baseKey: "K_A" }], // "Á" = "A" with acute (upper)
    });
    expect(warnings).toHaveLength(0);

    const parsed = JSON.parse(out) as {
      phone: { layer: Array<{ id: string; row: Array<{ key: Array<Record<string, unknown>> }> }> };
    };
    const shiftLayer = parsed.phone.layer.find((l) => l.id === "shift")!;
    const placed = shiftLayer.row.flatMap((r) => r.key).find((k) => k["id"] === "U_00C1")!;
    expect(placed).toBeDefined();
    expect(placed["text"]).toBe("Á");

    // Default layer's K_A is unchanged.
    const defLayer = parsed.phone.layer.find((l) => l.id === "default")!;
    const defKa = defLayer.row.flatMap((r) => r.key).find((k) => k["id"] === "K_A")!;
    expect(defKa["text"]).toBe("a");
    expect(defKa["sk"] ?? []).toHaveLength(0);
  });

  it("lands an uppercase char on the shift layer's host key as an sk[] alternate when the shift host is occupied", () => {
    const json = makePhoneWithShiftJson(
      [{ id: "K_A", text: "a" }],
      // Occupied shift-layer host producing a DIFFERENT char than the
      // placement — the realistic shift seed, where "K_A" already gives "A".
      [{ id: "K_A", text: "A" }],
    );
    const { json: out, warnings } = applyDesktopModificationsToRawJson(json, {
      removals: [],
      placements: [{ char: "Á", baseKey: "K_A" }],
    });
    expect(warnings).toHaveLength(0);

    const parsed = JSON.parse(out) as {
      phone: { layer: Array<{ id: string; row: Array<{ key: Array<{ id: string; text?: string; sk?: Array<{ text?: string }> }> }> }> };
    };
    const shiftLayer = parsed.phone.layer.find((l) => l.id === "shift")!;
    const shiftKa = shiftLayer.row.flatMap((r) => r.key).find((k) => k.id === "K_A")!;
    expect(shiftKa.text).toBe("A"); // primary production kept
    expect(shiftKa.sk).toHaveLength(1);
    expect(shiftKa.sk![0]!.text).toBe("Á");

    const defLayer = parsed.phone.layer.find((l) => l.id === "default")!;
    const defKa = defLayer.row.flatMap((r) => r.key).find((k) => k.id === "K_A")!;
    expect(defKa.sk ?? []).toHaveLength(0);
  });

  it("is a no-op when the shift host already produces the placed char (no self-referential sk[])", () => {
    // Mirror of the IR applier's guard: a shift-layer seed that already carries
    // the uppercase form must not gain itself as its own longpress alternate.
    const json = makePhoneWithShiftJson(
      [{ id: "K_A", text: "a" }],
      [{ id: "K_A", text: "Á" }],
    );
    const { json: out, warnings } = applyDesktopModificationsToRawJson(json, {
      removals: [],
      placements: [{ char: "Á", baseKey: "K_A" }],
    });
    expect(warnings).toHaveLength(0);

    const parsed = JSON.parse(out) as {
      phone: { layer: Array<{ id: string; row: Array<{ key: Array<{ id: string; text?: string; sk?: Array<{ text?: string }> }> }> }> };
    };
    const shiftLayer = parsed.phone.layer.find((l) => l.id === "shift")!;
    const shiftKa = shiftLayer.row.flatMap((r) => r.key).find((k) => k.id === "K_A")!;
    expect(shiftKa.text).toBe("Á");
    expect(shiftKa.sk ?? []).toHaveLength(0);
  });

  it("is a no-op when the shift host produces the placed char in a different normalization form", () => {
    // Host text is NFD ("A" + combining acute); the placement is NFC "Á".
    // `isTouchKeyPrimaryProduction` is shared with the IR applier, but this
    // path writes straight to the VFS with no IR round-trip, so it needs its
    // own regression coverage for the normalization-mismatch case.
    const nfdUpperAAcute = "A" + String.fromCodePoint(0x0301);
    const json = makePhoneWithShiftJson(
      [{ id: "K_A", text: "a" }],
      [{ id: "K_A", text: nfdUpperAAcute }],
    );
    const { json: out, warnings } = applyDesktopModificationsToRawJson(json, {
      removals: [],
      placements: [{ char: "Á", baseKey: "K_A" }],
    });
    expect(warnings).toHaveLength(0);

    const parsed = JSON.parse(out) as {
      phone: { layer: Array<{ id: string; row: Array<{ key: Array<{ id: string; text?: string; sk?: Array<{ text?: string }> }> }> }> };
    };
    const shiftLayer = parsed.phone.layer.find((l) => l.id === "shift")!;
    const shiftKa = shiftLayer.row.flatMap((r) => r.key).find((k) => k.id === "K_A")!;
    expect(shiftKa.text).toBe(nfdUpperAAcute); // host production untouched
    expect(shiftKa.sk ?? []).toHaveLength(0);
  });

  it("still lands a lowercase char on the default layer (regression guard)", () => {
    const json = makePhoneWithShiftJson(
      [{ id: "K_A", text: "a" }],
      [{ id: "K_A", text: "Á" }],
    );
    const { json: out, warnings } = applyDesktopModificationsToRawJson(json, {
      removals: [],
      placements: [{ char: "á", baseKey: "K_A" }], // "á" = "a" with acute (lower)
    });
    expect(warnings).toHaveLength(0);

    const parsed = JSON.parse(out) as {
      phone: { layer: Array<{ id: string; row: Array<{ key: Array<{ id: string; sk?: Array<{ text?: string }>; text?: string }> }> }> };
    };
    const defLayer = parsed.phone.layer.find((l) => l.id === "default")!;
    const defKa = defLayer.row.flatMap((r) => r.key).find((k) => k.id === "K_A")!;
    expect(defKa.sk).toHaveLength(1);
    expect(defKa.sk![0]!.text).toBe("á");

    // Shift layer untouched.
    const shiftLayer = parsed.phone.layer.find((l) => l.id === "shift")!;
    const shiftKa = shiftLayer.row.flatMap((r) => r.key).find((k) => k.id === "K_A")!;
    expect(shiftKa.text).toBe("Á");
    expect(shiftKa.sk ?? []).toHaveLength(0);
  });

  it("falls back to the default layer (with a warning) when no shift layer exists", () => {
    const json = makePhoneNoShiftJson([{ id: "K_A", text: "a" }]); // no shift layer at all
    const { json: out, warnings } = applyDesktopModificationsToRawJson(json, {
      removals: [],
      placements: [{ char: "Á", baseKey: "K_A" }],
    });
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/shift/);

    const parsed = JSON.parse(out) as {
      phone: { layer: Array<{ id: string; row: Array<{ key: Array<{ id: string; sk?: Array<{ text?: string }> }> }> }> };
    };
    const defLayer = parsed.phone.layer.find((l) => l.id === "default")!;
    const defKa = defLayer.row.flatMap((r) => r.key).find((k) => k.id === "K_A")!;
    expect(defKa.sk).toHaveLength(1);
    expect(defKa.sk![0]!.text).toBe("Á");
  });

  it("routes each placement of a MIXED-CASE batch to its own layer in one call", () => {
    // The per-layer working-state map is the machinery this change introduced;
    // single-placement tests never exercise two layers accumulating
    // concurrently. This path writes straight to the VFS with no IR round-trip,
    // so it needs its own coverage rather than inheriting the IR applier's.
    const json = makePhoneWithShiftJson(
      [{ id: "K_A", text: "a" }],
      [{ id: "K_A", text: "A" }],
    );
    const { json: out, warnings } = applyDesktopModificationsToRawJson(json, {
      removals: [],
      placements: [
        { char: "á", baseKey: "K_A" },
        { char: "Á", baseKey: "K_A" },
      ],
    });
    expect(warnings).toHaveLength(0);

    const parsed = JSON.parse(out) as {
      phone: { layer: Array<{ id: string; row: Array<{ key: Array<{ id: string; text?: string; sk?: Array<{ text?: string }> }> }> }> };
    };
    const defKa = parsed.phone.layer
      .find((l) => l.id === "default")!
      .row.flatMap((r) => r.key)
      .find((k) => k.id === "K_A")!;
    expect(defKa.text).toBe("a");
    expect(defKa.sk).toHaveLength(1);
    expect(defKa.sk![0]!.text).toBe("á");

    const shiftKa = parsed.phone.layer
      .find((l) => l.id === "shift")!
      .row.flatMap((r) => r.key)
      .find((k) => k.id === "K_A")!;
    expect(shiftKa.text).toBe("A");
    expect(shiftKa.sk).toHaveLength(1);
    expect(shiftKa.sk![0]!.text).toBe("Á");
  });

  it("appends the fallback to the SHIFT layer when the host key is absent from it", () => {
    // Shift layers are routinely sparser than default. The fallback must land
    // on the layer the case rule chose — not the default layer — and the
    // warning must name that layer.
    const json = makePhoneWithShiftJson(
      [{ id: "K_A", text: "a" }],
      [{ id: "K_Q", text: "Q" }], // no K_A here
    );
    const { json: out, warnings } = applyDesktopModificationsToRawJson(json, {
      removals: [],
      placements: [{ char: "Á", baseKey: "K_A" }],
    });
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/not found/);
    expect(warnings[0]).toMatch(/"shift" layer/);

    const parsed = JSON.parse(out) as {
      phone: { layer: Array<{ id: string; row: Array<{ key: Array<{ id: string; text?: string; sk?: Array<{ text?: string }> }> }> }> };
    };
    const shiftKeys = parsed.phone.layer
      .find((l) => l.id === "shift")!
      .row.flatMap((r) => r.key);
    const placed = shiftKeys.find((k) => k.id === "U_00C1")!;
    expect(placed).toBeDefined();
    expect(placed.text).toBe("Á");

    // Default layer got nothing — the fallback did not leak across layers.
    const defKeys = parsed.phone.layer
      .find((l) => l.id === "default")!
      .row.flatMap((r) => r.key);
    expect(defKeys.some((k) => k.id === "U_00C1")).toBe(false);
    expect(defKeys.find((k) => k.id === "K_A")!.sk ?? []).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// 6. No "provenance" key anywhere in the output JSON
// ---------------------------------------------------------------------------

describe("applyDesktopModificationsToRawJson — no provenance fields in wire output", () => {
  it("output JSON string never contains the substring \"provenance\"", () => {
    const json = makePhoneOnlyJson([{ id: "K_A", text: "a" }, { id: "K_X" }]);
    const { json: out } = applyDesktopModificationsToRawJson(json, {
      removals: ["a"],
      placements: [{ char: "ñ", baseKey: "K_X" }, { char: "ő", baseKey: "K_MISSING" }],
    });
    expect(out).not.toContain("provenance");
  });
});

// ---------------------------------------------------------------------------
// 7. No mutation of the input string
// ---------------------------------------------------------------------------

describe("applyDesktopModificationsToRawJson — no mutation of input", () => {
  it("the input rawJson string is unchanged after the call", () => {
    const json = makePhoneOnlyJson([{ id: "K_A", text: "a" }]);
    const snapshot = JSON.parse(json) as object;
    applyDesktopModificationsToRawJson(json, {
      removals: ["a"],
      placements: [{ char: "ñ", baseKey: "K_A" }],
    });
    expect(JSON.parse(json)).toEqual(snapshot);
  });
});

// ---------------------------------------------------------------------------
// 8. Spec 104 FR-021 (T017) — resolver-addressed placements (raw twin).
//    The slot's occupant is established through the production resolver:
//    a U_ key whose resolved production equals the physical key's receives
//    the placement as a longpress instead of the replay appending a
//    duplicate key to the last row.
// ---------------------------------------------------------------------------

import { buildTouchKeyRuleIndex } from "@keyboard-studio/contracts";
import { parse as parseKmn } from "../codec/index.js";
import type { PlacementResolverContext } from "./touch-mechanism-shared.js";

function resolverCtxFor(kmn: string): PlacementResolverContext {
  const { ir } = parseKmn(kmn, "t017-raw");
  return { ir, ruleIndex: buildTouchKeyRuleIndex(ir) };
}

const BARE_KMN_RAW = [
  "store(&VERSION) '10.0'",
  "store(&NAME) 't017-raw'",
  "begin Unicode > use(main)",
  "group(main) using keys",
  "+ [K_Q] > 'q'",
].join("\n");

describe("applyDesktopModificationsToRawJson — spec 104 T017 resolver-addressed placements", () => {
  it("lands on a U_ occupant of the slot instead of appending a duplicate key", () => {
    const json = makePhoneOnlyJson([
      { id: "U_0031", text: "1" },
      { id: "K_Q", text: "q" },
    ]);
    const { json: out, warnings } = applyDesktopModificationsToRawJson(
      json,
      { removals: [], placements: [{ char: "ə", baseKey: "K_1" }] },
      resolverCtxFor(BARE_KMN_RAW),
    );

    const parsed = JSON.parse(out) as {
      phone: { layer: Array<{ id: string; row: Array<{ key: Array<Record<string, unknown>> }> }> };
    };
    const keys = parsed.phone.layer[0]!.row.flatMap((r) => r.key);
    expect(keys).toHaveLength(2);
    const occupant = keys.find((k) => k["id"] === "U_0031")!;
    expect(occupant["sk"]).toEqual([{ id: "U_0259", text: "ə" }]);
    expect(warnings).toEqual([]);
  });

  it("an exact T_ host already producing the char by rule gets no duplicate longpress", () => {
    const ctx = resolverCtxFor(
      [
        "store(&VERSION) '10.0'",
        "store(&NAME) 't017-raw-guarded'",
        "begin Unicode > use(main)",
        "group(main) using keys",
        "+ [T_0300] > U+0300",
      ].join("\n"),
    );
    const json = makePhoneOnlyJson([
      { id: "T_0300", text: "◌̀" },
      { id: "K_Q", text: "q" },
    ]);
    const { json: out, warnings } = applyDesktopModificationsToRawJson(
      json,
      { removals: [], placements: [{ char: "̀", baseKey: "T_0300" }] },
      ctx,
    );

    const parsed = JSON.parse(out) as {
      phone: { layer: Array<{ id: string; row: Array<{ key: Array<Record<string, unknown>> }> }> };
    };
    const keys = parsed.phone.layer[0]!.row.flatMap((r) => r.key);
    const host = keys.find((k) => k["id"] === "T_0300")!;
    expect(host["sk"]).toBeUndefined();
    expect(keys).toHaveLength(2);
    expect(warnings).toEqual([]);
  });

  it("without a resolver context, the legacy exact-id behaviour is unchanged", () => {
    const json = makePhoneOnlyJson([
      { id: "U_0031", text: "1" },
      { id: "K_Q", text: "q" },
    ]);
    const { json: out, warnings } = applyDesktopModificationsToRawJson(json, {
      removals: [],
      placements: [{ char: "ə", baseKey: "K_1" }],
    });

    const parsed = JSON.parse(out) as {
      phone: { layer: Array<{ id: string; row: Array<{ key: Array<Record<string, unknown>> }> }> };
    };
    const keys = parsed.phone.layer[0]!.row.flatMap((r) => r.key);
    expect(warnings).toHaveLength(1);
    expect(keys.some((k) => k["id"] === "U_0259")).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// 8. Removals — spec 104 T009: ruled T_ keys match by resolver production
// ---------------------------------------------------------------------------

describe("applyDesktopModificationsToRawJson \u2014 removals match ruled T_ keys by production", () => {
  const RULED_T_KMN = [
    "store(&VERSION) '10.0'",
    "store(&NAME) 't009-raw'",
    "begin Unicode > use(main)",
    "group(main) using keys",
    "+ [T_0300] > U+0300",
    "+ [K_Q] > 'q'",
  ].join("\n");

  it("neutralizes a ruled T_ key whose keycap text does not spell its production", () => {
    const json = makePhoneOnlyJson([
      { id: "T_0300", text: "\u25cc\u0300" },
      { id: "K_Q", text: "q" },
    ]);
    const { json: out, warnings } = applyDesktopModificationsToRawJson(
      json,
      { removals: ["\u0300"], placements: [] },
      resolverCtxFor(RULED_T_KMN),
    );

    const parsed = JSON.parse(out);
    const keys = parsed.phone.layer[0].row.flatMap((r) => r.key);
    // T_0300 produces U+0300 via its .kmn rule \u2014 the carve neutralizes it
    // even though its keycap text ("\u25cc\u0300") doesn't match.
    expect(keys.some((k) => k.id === "T_0300")).toBe(false);
    const blank = keys.find((k) => k.id === BLANK_KEY_ID);
    expect(blank).toBeDefined();
    expect(blank.sp).toBe(BLANK_KEY_SP);
    expect(keys.some((k) => k.id === "K_Q")).toBe(true);
    expect(warnings).toEqual([]);
  });

  it("neutralizes every occurrence of a carved T_ key, including layers whose state has no rule for it", () => {
    const ctx = resolverCtxFor([
      "store(&VERSION) '10.0'",
      "store(&NAME) 'tid-raw'",
      "begin Unicode > use(main)",
      "group(main) using keys",
      "+ [SHIFT T_1DC4] > U+1DC4",
      "+ [SHIFT K_Q] > U+1DC4",
      "+ [K_Q] > 'q'",
    ].join("\n"));
    const json = JSON.stringify({
      tablet: {
        layer: [
          { id: "shift", row: [{ id: 1, key: [{ id: "T_1DC4", text: "\u25cc\u1dc4" }] }] },
          { id: "rightalt-caps", row: [{ id: 1, key: [{ id: "T_1DC4", text: "\u25cc\u1dc4" }] }] },
          { id: "default", row: [{ id: 1, key: [{ id: "K_Q", text: "q" }] }] },
        ],
      },
    });
    const { json: out } = applyDesktopModificationsToRawJson(json, { removals: ["\u1dc4"], placements: [] }, ctx);

    const ids = JSON.parse(out).tablet.layer.flatMap((l) => l.row.flatMap((r) => r.key.map((k) => k.id)));
    expect(ids).not.toContain("T_1DC4");
    // A K_ id is the physical key: SHIFT K_Q producing the carved mark must
    // not blank the unshifted K_Q.
    expect(ids).toContain("K_Q");
  });

  it("without a resolver context the legacy behaviour is unchanged (ruled T_ kept)", () => {
    const json = makePhoneOnlyJson([{ id: "T_0300", text: "\u25cc\u0300" }]);
    const { json: out } = applyDesktopModificationsToRawJson(json, {
      removals: ["\u0300"],
      placements: [],
    });

    const parsed = JSON.parse(out);
    const keys = parsed.phone.layer[0].row.flatMap((r) => r.key);
    expect(keys.some((k) => k.id === "T_0300")).toBe(true);
  });
});

// A tablet-only layout (the reseed seed is tablet-styled) is a valid placement
// target: the IR twin falls back to `tablet` when there is no `phone`, so the raw
// twin must too, or the placed longpress is silently dropped.
describe("applyDesktopModificationsToRawJson — placement on a tablet-only layout", () => {
  const tabletOnly = JSON.stringify({
    tablet: {
      layer: [{ id: "default", row: [{ id: 1, key: [{ id: "K_S", text: "s", output: "s" }] }] }],
    },
  });

  it("lands the placed char as a longpress on the tablet host key", () => {
    const { json, warnings } = applyDesktopModificationsToRawJson(tabletOnly, {
      removals: [],
      placements: [{ char: "ś", baseKey: "K_S" }],
    });
    const parsed = JSON.parse(json) as { tablet: { layer: Array<{ row: Array<{ key: Array<{ sk?: Array<{ text: string }> }> }> }> } };
    expect(parsed.tablet.layer[0]!.row[0]!.key[0]!.sk?.map((s) => s.text)).toEqual(["ś"]);
    expect(warnings).toEqual([]);
  });

  it("still prefers phone when both platforms exist", () => {
    const both = JSON.stringify({
      phone: { layer: [{ id: "default", row: [{ id: 1, key: [{ id: "K_S", text: "s" }] }] }] },
      tablet: { layer: [{ id: "default", row: [{ id: 1, key: [{ id: "K_S", text: "s" }] }] }] },
    });
    const { json } = applyDesktopModificationsToRawJson(both, { removals: [], placements: [{ char: "ś", baseKey: "K_S" }] });
    const parsed = JSON.parse(json) as { phone: { layer: Array<{ row: Array<{ key: Array<{ sk?: unknown[] }> }> }> }; tablet: { layer: Array<{ row: Array<{ key: Array<{ sk?: unknown[] }> }> }> } };
    expect(parsed.phone.layer[0]!.row[0]!.key[0]!.sk).toHaveLength(1);
    expect(parsed.tablet.layer[0]!.row[0]!.key[0]!.sk).toBeUndefined();
  });
});

// Spec 035 R9 for a layout that carries provenance tags (any layout the studio exported and
// the author reopens does): the replay should change only the keys it writes.
describe("applyDesktopModificationsToRawJson — a provenance-tagged layout: keys the replay does not write", () => {
  const doc = (untouched: unknown[]) =>
    JSON.stringify({
      phone: {
        layer: [
          {
            id: "default",
            row: [
              {
                id: 1,
                key: [
                  { id: "K_A", p: "base-derived", text: "a", output: "a", sp: 0 },
                  { id: "K_B", p: "base-derived", text: "b", output: "b", sk: [{ id: "U_00E8", p: "base-derived", text: "è" }] },
                  ...untouched,
                ],
              },
            ],
          },
        ],
      },
    });
  type Doc = { phone: { layer: Array<{ row: Array<{ key: unknown[] }> }> } };
  const keysOf = (json: string): unknown[] => (JSON.parse(json) as Doc).phone.layer[0]!.row[0]!.key;
  /** The ids of the unwritten keys (index 2 on) whose bytes changed. */
  const changedUnwritten = (input: string): string[] => {
    const { json } = applyDesktopModificationsToRawJson(input, { removals: ["a", "è"], placements: [{ char: "ś", baseKey: "K_B" }] });
    const before = keysOf(input);
    const after = keysOf(json);
    const changed: string[] = [];
    for (let i = 2; i < before.length; i++) {
      if (JSON.stringify(after[i]) !== JSON.stringify(before[i])) changed.push((before[i] as { id: string }).id);
    }
    return changed;
  };

  it("a carve and a placement leave odd-shaped unwritten keys byte-identical (order, spellings, unknown members)", () => {
    expect(
      changedUnwritten(
        doc([
          { pad: "15", id: "K_C", p: "base-derived", text: "c", width: "100" },
          { id: "K_E", p: "physical-suggested", output: "e", futureField: { nested: [1, 2] } },
          { id: "K_G", p: "hand-set", text: "g", flick: { n: { id: "U_00E9", text: "é" } } },
        ]),
      ),
    ).toEqual([]);
  });

  it("an unwritten key with an empty sk / multitap array keeps it", () => {
    expect(
      changedUnwritten(
        doc([
          { id: "K_D", p: "hand-set", text: "d", sk: [], sp: "0", pad: "5" },
          { id: "K_F", p: "base-derived", text: "f", multitap: [] },
        ]),
      ),
    ).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// 9. Id-less spacer keys (sp:"10", no id — legal Keyman, shipped by
//    gautami_inditran / itrans_roman / sudest). The occupant scan must skip
//    them, never throw on them, and leave them verbatim (R9: no id
//    materialized onto a spacer).
// ---------------------------------------------------------------------------

describe("applyDesktopModificationsToRawJson — id-less spacer keys", () => {
  it("occupant scan skips an id-less spacer, placement lands, spacer verbatim", () => {
    const json = JSON.stringify({
      phone: {
        layer: [
          {
            id: "default",
            row: [
              {
                id: 1,
                key: [
                  { sp: "10", width: "50" },
                  { id: "U_0031", text: "1" },
                  { id: "K_Q", text: "q" },
                ],
              },
            ],
          },
          { id: "shift", row: [{ id: 1, key: [{ id: "K_SHIFT", text: "Shift" }] }] },
        ],
      },
    });
    const { json: out, warnings } = applyDesktopModificationsToRawJson(
      json,
      { removals: [], placements: [{ char: "ə", baseKey: "K_1" }] },
      resolverCtxFor(BARE_KMN_RAW),
    );
    const parsed = JSON.parse(out) as {
      phone: { layer: Array<{ id: string; row: Array<{ key: Array<Record<string, unknown>> }> }> };
    };
    const keys = parsed.phone.layer[0]!.row.flatMap((r) => r.key);
    expect(keys).toHaveLength(3);
    expect(keys[0]).toEqual({ sp: "10", width: "50" });
    expect("id" in keys[0]!).toBe(false);
    const occupant = keys.find((k) => k["id"] === "U_0031")!;
    expect(occupant["sk"]).toEqual([{ id: "U_0259", text: "ə" }]);
    expect(warnings).toEqual([]);
  });
});
