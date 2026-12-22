// Touch output form (issue #2335): generated KMN rules carry the recorded
// output form to touch U_ ids, whose decode fallback would otherwise type
// the id's own form. Includes the compile+tap proof: a U_00E0 longpress
// types base-plus-mark under that policy, and a multi-codepoint id types
// the ready-made character under ready-made.
import { describe, expect, it } from "vitest";
import { createVirtualFS } from "@keyboard-studio/contracts";
import { parse } from "../codec/parse.js";
import { emit } from "../codec/emit.js";
import { compile } from "../compiler/index.js";
import { TouchTapSession } from "../simulator/tapSimulation.js";
import {
  applyTouchOutputForm,
  collectTouchUnicodeKeyIds,
  TOUCH_FORM_NODE_ID_PREFIX,
} from "./touchOutputForm.js";

const GRAVE = "̀";

function kmn(version = "10.0", extra = ""): string {
  return [
    `store(&VERSION) '${version}'`,
    "store(&NAME) 'Touch Form Fixture'",
    "store(&LAYOUTFILE) 'touchform.keyman-touch-layout'",
    "store(&TARGETS) 'any'",
    "begin Unicode > use(main)",
    "",
    "group(main) using keys",
    extra,
    "",
  ].join("\n");
}

function layout(keys: unknown[]): string {
  return JSON.stringify({
    tablet: { layer: [{ id: "default", row: [{ id: 1, key: keys }] }] },
  });
}

const LONGPRESS_LAYOUT = layout([
  {
    id: "K_A",
    text: "a",
    sk: [
      { id: "U_00E0", text: "à" },
      { id: "U_0061_0300", text: "à" },
      { id: "U_025B_0301", text: "ɛ́" },
    ],
    flick: { n: { id: "U_00E1", text: "á" } },
    multitap: [{ id: "U_0065", text: "e" }],
  },
]);

describe("collectTouchUnicodeKeyIds", () => {
  it("walks keys, sk, flick and multitap subkeys; dedupes and sorts", () => {
    expect(collectTouchUnicodeKeyIds(LONGPRESS_LAYOUT)).toEqual([
      "U_0061_0300",
      "U_0065",
      "U_00E0",
      "U_00E1",
      "U_025B_0301",
    ]);
  });

  it("returns null on unparseable JSON", () => {
    expect(collectTouchUnicodeKeyIds("{nope")).toBeNull();
  });
});

describe("applyTouchOutputForm", () => {
  it("base-plus-mark: a precomposed id gets a rule typing base + mark", () => {
    const { ir } = parse(kmn(), "touchform");
    const result = applyTouchOutputForm(ir, layout([{ id: "U_00E0", text: "à" }]), "base-plus-mark");
    expect(result.ruleCount).toBe(1);
    expect(result.skippedRuledIds).toEqual([]);
    const emitted = emit(result.ir);
    expect(emitted).toContain("+ [U_00E0] > U+0061 U+0300");
    expect(emitted).toContain("generated: touch output form (issue #2335)");
  });

  it("ready-made: a decomposed multi-codepoint id gets a rule typing the single character", () => {
    const { ir } = parse(kmn("15.0"), "touchform");
    const result = applyTouchOutputForm(ir, layout([{ id: "U_0061_0300", text: "à" }]), "ready-made");
    expect(result.ruleCount).toBe(1);
    expect(emit(result.ir)).toContain("+ [U_0061_0300] > U+00E0");
  });

  it("no rule when the decode already matches the form (same IR back)", () => {
    const { ir } = parse(kmn("15.0"), "touchform");
    const ready = applyTouchOutputForm(ir, layout([{ id: "U_00E0", text: "à" }]), "ready-made");
    expect(ready.ir).toBe(ir);
    expect(ready.ruleCount).toBe(0);
    const decomposed = applyTouchOutputForm(
      ir,
      layout([{ id: "U_0061_0300", text: "à" }]),
      "base-plus-mark",
    );
    expect(decomposed.ir).toBe(ir);
  });

  it("below &VERSION 15 a multi-part id is renamed to a T_ id and ruled, even when the form already matches", () => {
    // kmcmplib rejects multi-part U_ ids in the touch layout below 15
    // (KM_ERROR_KMCMP_5271554), so a rule keyed on the U_ id cannot save
    // the compile; the shipped layout carries T_025B_0301 instead.
    const { ir } = parse(kmn("14.0"), "touchform");
    const source = layout([
      { id: "K_E", text: "ɛ", sk: [{ id: "U_025B_0301", text: "ɛ́" }] },
    ]);
    const result = applyTouchOutputForm(ir, source, "ready-made");
    expect(result.ruleCount).toBe(1);
    expect(result.renamedIds).toEqual([{ from: "U_025B_0301", to: "T_025B_0301" }]);
    expect(result.touchLayoutJson).toContain('"T_025B_0301"');
    expect(result.touchLayoutJson).not.toContain("U_025B_0301");
    expect(emit(result.ir)).toContain("+ [T_025B_0301] > U+025B U+0301");
    expect(emit(result.ir)).toContain("store(&VERSION) '14.0'");
    // At 15 nothing is renamed and the decode fallback needs no rule.
    const { ir: ir15 } = parse(kmn("15.0"), "touchform");
    const at15 = applyTouchOutputForm(ir15, source, "ready-made");
    expect(at15.ruleCount).toBe(0);
    expect(at15.renamedIds).toEqual([]);
    expect(at15.touchLayoutJson).toBe(source);
    expect(at15.ir).toBe(ir15);
  });

  it("below &VERSION 15 a single-part id keeps the U_ rule route (no rename)", () => {
    const { ir } = parse(kmn("14.0"), "touchform");
    const source = layout([{ id: "U_00E0", text: "à" }]);
    const result = applyTouchOutputForm(ir, source, "base-plus-mark");
    expect(result.renamedIds).toEqual([]);
    expect(result.touchLayoutJson).toBe(source);
    expect(emit(result.ir)).toContain("+ [U_00E0] > U+0061 U+0300");
  });

  it("rename is idempotent: fresh layout each run, and re-run on the shipped layout + KMN", () => {
    const source = layout([
      { id: "K_E", text: "ɛ", sk: [{ id: "U_025B_0301", text: "ɛ́" }] },
    ]);
    const run = (kmnText: string, layoutJson: string) => {
      const result = applyTouchOutputForm(parse(kmnText, "touchform").ir, layoutJson, "base-plus-mark");
      return { kmn: emit(result.ir), layoutJson: result.touchLayoutJson, result };
    };
    const once = run(kmn("14.0"), source);
    // Fresh U_ layout + fresh KMN each run: identical output.
    const fresh = run(kmn("14.0"), source);
    expect(fresh.kmn).toBe(once.kmn);
    expect(fresh.layoutJson).toBe(once.layoutJson);
    // Shipped T_ layout + KMN already carrying the generated rule: no
    // re-rename, no duplicate rule, byte-identical output.
    const rerun = run(once.kmn, once.layoutJson);
    expect(rerun.result.renamedIds).toEqual([]);
    expect(rerun.result.ruleCount).toBe(1);
    expect(rerun.kmn).toBe(once.kmn);
    expect(rerun.layoutJson).toBe(once.layoutJson);
  });

  it("a hand-written rule keying a multi-part id below 15 is orphaned, reported, never rewritten", () => {
    const { ir } = parse(kmn("14.0", "+ [U_025B_0301] > 'x'"), "touchform");
    const result = applyTouchOutputForm(
      ir,
      layout([{ id: "U_025B_0301", text: "ɛ́" }]),
      "base-plus-mark",
    );
    expect(result.renamedIds).toEqual([{ from: "U_025B_0301", to: "T_025B_0301" }]);
    expect(result.orphanedRuledIds).toEqual(["U_025B_0301"]);
    expect(result.skippedRuledIds).toEqual([]);
    const emitted = emit(result.ir);
    expect(emitted).toContain("+ [U_025B_0301] > U+0078"); // hand-written, untouched
    expect(emitted).toContain("+ [T_025B_0301] > U+025B U+0301"); // generated
  });

  it("a pre-existing T_ id of the same name disambiguates with a deterministic suffix", () => {
    const { ir } = parse(kmn("14.0"), "touchform");
    const result = applyTouchOutputForm(
      ir,
      layout([
        { id: "T_025B_0301", text: "author key" },
        { id: "K_E", text: "ɛ", sk: [{ id: "U_025B_0301", text: "ɛ́" }] },
      ]),
      "base-plus-mark",
    );
    expect(result.renamedIds).toEqual([{ from: "U_025B_0301", to: "T_025B_0301_2" }]);
    expect(emit(result.ir)).toContain("+ [T_025B_0301_2] > U+025B U+0301");
    // The suffixed rename is itself idempotent on re-run.
    const rerun = applyTouchOutputForm(
      parse(emit(result.ir), "touchform").ir,
      result.touchLayoutJson,
      "base-plus-mark",
    );
    expect(rerun.renamedIds).toEqual([]);
    expect(emit(rerun.ir)).toBe(emit(result.ir));
    expect(rerun.touchLayoutJson).toBe(result.touchLayoutJson);
  });

  it("never raises &VERSION", () => {
    const { ir } = parse(kmn("10.0"), "touchform");
    const result = applyTouchOutputForm(ir, LONGPRESS_LAYOUT, "base-plus-mark");
    expect(emit(result.ir)).toContain("store(&VERSION) '10.0'");
  });

  it("a hand-written rule keying the id wins: generation skips it and reports it", () => {
    const { ir } = parse(kmn("10.0", "+ [U_00E0] > 'x'"), "touchform");
    const result = applyTouchOutputForm(ir, layout([{ id: "U_00E0", text: "à" }]), "base-plus-mark");
    expect(result.ruleCount).toBe(0);
    expect(result.skippedRuledIds).toEqual(["U_00E0"]);
    expect(emit(result.ir)).not.toContain(TOUCH_FORM_NODE_ID_PREFIX);
  });

  it("is idempotent across an emit/parse round-trip, and flipping the form regenerates", () => {
    const { ir } = parse(kmn(), "touchform");
    const once = emit(applyTouchOutputForm(ir, LONGPRESS_LAYOUT, "base-plus-mark").ir);
    const twice = emit(
      applyTouchOutputForm(parse(once, "touchform").ir, LONGPRESS_LAYOUT, "base-plus-mark").ir,
    );
    expect(twice).toBe(once);
    // Flip to ready-made: the base-plus-mark rules are torn down, the
    // decomposed id (renamed below 15) gets its ready-made rule.
    const flipped = applyTouchOutputForm(parse(once, "touchform").ir, LONGPRESS_LAYOUT, "ready-made");
    const emitted = emit(flipped.ir);
    expect(emitted).not.toContain("+ [U_00E0] >");
    expect(emitted).toContain("+ [T_0061_0300] > U+00E0");
    expect(emitted).toContain("+ [T_025B_0301] > U+025B U+0301");
  });

  it("reports an unparseable layout and leaves the IR unchanged", () => {
    const { ir } = parse(kmn(), "touchform");
    const result = applyTouchOutputForm(ir, "{nope", "base-plus-mark");
    expect(result.layoutParseFailed).toBe(true);
    expect(result.ir).toBe(ir);
  });
});

describe("applyTouchOutputForm — compiled tap behaviour", () => {
  async function tapSession(form: "ready-made" | "base-plus-mark"): Promise<TouchTapSession> {
    // 17.0: the layout's multi-part ids require 15.0+ to compile at all and
    // its flick/multitap gestures 17.0+; the form rules are generated at
    // any version because the decode is in the wrong form.
    const { ir } = parse(kmn("17.0"), "touchform");
    const result = applyTouchOutputForm(ir, LONGPRESS_LAYOUT, form);
    const vfs = createVirtualFS([
      { path: "source/touchform.kmn", content: emit(result.ir), isBinary: false },
      { path: "source/touchform.keyman-touch-layout", content: LONGPRESS_LAYOUT, isBinary: false },
    ]);
    const compiled = await compile(vfs, "touchform");
    expect(compiled.success, JSON.stringify(compiled.diagnostics)).toBe(true);
    return TouchTapSession.fromCompiled(compiled);
  }

  it("base-plus-mark: tapping the U_00E0 longpress types U+0061 U+0300", async () => {
    const session = await tapSession("base-plus-mark");
    const outcome = session.tapSubkey("default", "K_A", "U_00E0");
    expect([...outcome.buffer]).toEqual(["a", GRAVE]);
  }, 60_000);

  it("ready-made: tapping the U_0061_0300 longpress types the single U+00E0", async () => {
    const session = await tapSession("ready-made");
    const outcome = session.tapSubkey("default", "K_A", "U_0061_0300");
    expect([...outcome.buffer]).toEqual(["à"]);
  }, 60_000);

  // Below &VERSION 15 the multi-part id itself is rejected by kmcmplib
  // (KM_ERROR_KMCMP_5271554); renamed to T_025B_0301 with a generated rule
  // it compiles at 14.0 and types ɛ + U+0301 under either form (ɛ + acute
  // has no precomposed form, so ready-made is the same two codepoints).
  it.each(["base-plus-mark", "ready-made"] as const)(
    "below &VERSION 15 (%s): renamed T_025B_0301 longpress compiles and types U+025B U+0301",
    async (form) => {
      const sourceLayout = layout([
        { id: "K_E", text: "ɛ", sk: [{ id: "U_025B_0301", text: "ɛ́" }] },
      ]);
      const { ir } = parse(kmn("14.0"), "touchform");
      const result = applyTouchOutputForm(ir, sourceLayout, form);
      expect(result.renamedIds).toEqual([{ from: "U_025B_0301", to: "T_025B_0301" }]);
      const vfs = createVirtualFS([
        { path: "source/touchform.kmn", content: emit(result.ir), isBinary: false },
        {
          path: "source/touchform.keyman-touch-layout",
          content: result.touchLayoutJson,
          isBinary: false,
        },
      ]);
      const compiled = await compile(vfs, "touchform");
      expect(compiled.success, JSON.stringify(compiled.diagnostics)).toBe(true);
      const session = TouchTapSession.fromCompiled(compiled);
      const outcome = session.tapSubkey("default", "K_E", "T_025B_0301");
      expect([...outcome.buffer]).toEqual(["ɛ", "́"]);
    },
    60_000,
  );
});
