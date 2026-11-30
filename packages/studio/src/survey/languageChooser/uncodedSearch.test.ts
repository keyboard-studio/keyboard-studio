// Spec 115 T069: the languages with no ISO 639-3 code are searchable (FR-043) and
// each ends in a well-formed tag and a proposed script (SC-011).

import { beforeAll, describe, expect, it } from "vitest";
import { searchForLanguage } from "@ethnolib/find-language";
import { parseBcp47 } from "@keyboard-studio/contracts";
import { dialectRows } from "@keyboard-studio/glottolog/dialects";
import { loadLangtags } from "../../lib/langtagsDefaults.ts";
import { languageResultsFor } from "../resolveTypedLanguage.ts";
import { loadChooserModifier, type ChooserModifier } from "./chooserSearch.ts";
import { fold, makeDialectSearcher, searchDialectExact, type ChooserLanguage } from "./dialectSearch.ts";
import { plainText } from "./LanguageCard.tsx";
import { proposeScriptForUncoded, proposeUncodedTag } from "./uncodedLanguage.ts";

let modifier: ChooserModifier;

beforeAll(async () => {
  searchForLanguage("ab");
  await loadLangtags();
  modifier = await loadChooserModifier({ glottolog: true });
}, 120_000);

describe("uncoded languages in the search", () => {
  it("a row is its own result: no code, with Glottolog's code and countries", () => {
    const mansim = dialectRows.find((r) => r.kind === "uncoded-language" && r.name === "Mansim");
    expect(mansim).toBeDefined();
    const hit = languageResultsFor("Mansim", modifier).find((r) => r.uncoded?.glottocode === mansim!.glottocode);
    expect(hit).toBeDefined();
    expect(hit?.languageSubtag).toBe("");
    expect(hit?.uncoded?.countries).toEqual(mansim!.countries);
  });

  it("a no-code name that collides with a coded language ranks below it but is still listed", async () => {
    // Names Glottolog gives a language with no code that langtags also gives a coded one.
    const mod = await loadLangtags();
    const coded = new Set(mod.listLanguages().map((l) => fold(l.englishName)));
    const collisions = dialectRows.filter((r) => r.kind === "uncoded-language" && r.countries.length > 0 && coded.has(fold(r.name)));
    expect(collisions.length).toBeGreaterThan(0);
    // EthnoLib does not list every langtags name (sign languages, for one): check the
    // collisions it does list as a coded language.
    let checked = 0;
    for (const r of collisions.slice(0, 25)) {
      const results: ChooserLanguage[] = languageResultsFor(r.name, modifier);
      const codedAt = results.findIndex((x) => x.uncoded === undefined && fold(plainText(x.exonym)) === fold(r.name));
      if (codedAt < 0) continue;
      const uncodedAt = results.findIndex((x) => x.uncoded?.glottocode === r.glottocode);
      expect(uncodedAt, r.name).toBeGreaterThan(codedAt);
      checked++;
    }
    expect(checked).toBeGreaterThan(0);
  });

  // SC-011, restructured 2026-11-30 (main-CI timeout, run 46504658308):
  // the listing check used to call the full chooser pipeline
  // (`languageResultsFor`) once per row. One such call costs ~1.1 s: five
  // Fuse passes over EthnoLib's ~8,400 coded languages (~850 ms) plus five
  // more over the ~14,000 dialect rows (~200 ms) — so 752 rows cost ~820 s
  // and tripped the 900 s timeout on a slower runner (the same head passed
  // at 822 s the day before, so this was runner variance on an
  // intrinsically slow test, not a regression). EthnoLib does not index
  // uncoded languages, so its passes contribute nothing here: an uncoded
  // row reaches the results only through the dialect searcher. The
  // enumeration therefore checks listing at that layer, with one exact-match
  // Fuse pass per name (~5 ms) — an exact folded-name match is a
  // word-prefix match, so the merge rule lists the row in the close tier,
  // which implies the full pipeline lists it. A spread sample still goes
  // through the full pipeline as the end-to-end anchor. The tag and script
  // checks are unchanged, and still run for every row.
  it("SC-011: all no-code languages with countries are listed by name, and each ends in a tag and a script", async () => {
    const rows = dialectRows.filter((r) => r.kind === "uncoded-language" && r.countries.length > 0);
    expect(rows.length).toBe(752);
    const mod = await loadLangtags();
    const searcher = makeDialectSearcher(dialectRows, mod.allDialectTagsets);
    const missing: string[] = [];
    for (const r of rows) {
      const hit = searchDialectExact(searcher, r.name).find((x) => x.uncoded?.glottocode === r.glottocode);
      if (hit === undefined) {
        missing.push(`${r.name} (${r.glottocode})`);
        continue;
      }
      const info = hit.uncoded!;
      const tag = proposeUncodedTag({ languageName: info.name, countries: info.countries });
      expect(parseBcp47(tag).ok, tag).toBe(true);
      const script = proposeScriptForUncoded({ glottocode: info.glottocode, countries: info.countries });
      expect(script.script).toMatch(/^[A-Z][a-z]{3}$/);
      expect(["relatives", "country", "fallback"]).toContain(script.source);
    }
    expect(missing).toEqual([]);
    // End-to-end anchor: a spread of rows through the full chooser pipeline,
    // proving the exact-match listing above is what the chooser actually shows.
    for (const r of rows.filter((_, i) => i % 75 === 0)) {
      const hit = languageResultsFor(r.name, modifier).find((x) => x.uncoded?.glottocode === r.glottocode);
      expect(hit, r.name).toBeDefined();
    }
  }, 180_000);
});
