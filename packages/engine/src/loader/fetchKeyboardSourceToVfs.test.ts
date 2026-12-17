// fetchKeyboardSourceToVfs — regression tests for the loader.
//
// Coverage:
//   1. Required KMW_EMBEDJS sibling, happy path: VFS contains source/<id>_js.txt
//      with the right content; fetch URL uses the proxyBase correctly.
//   2. Required KMW_EMBEDJS sibling missing (404): throws, error names storeName
//      + filename + URL + keyboard id.
//   3. Optional sibling missing (BITMAP / KMW_HELPFILE): does NOT throw; records
//      a warning. Locks the required-vs-optional classification so a future
//      reclassification is a conscious test change.
//   4. proxyBase pass-through: the .kmn fetch URL is built from proxyBase
//      (regression guard against dropping the proxy prefix).
//   5. KMW_EMBEDCSS sibling fetched as text (optional).
//   6. INCLUDECODES constants file fetched as text (required — missing throws);
//      includes a .json-sibling case that locks the isText `.json` classification.
//
// No network traffic — all fetches use the injected mockFetch.

import { describe, it, expect } from "vitest";
import { createVirtualFS } from "@keyboard-studio/contracts";
import { fetchKeyboardSourceToVfs, releasePathToVfsKey } from "./fetchKeyboardSourceToVfs.js";
import type { FetchFn } from "./fetchKeyboardSourceToVfs.js";
import type { StartKeyboard } from "@keyboard-studio/contracts";

// ---------------------------------------------------------------------------
// Fixture helpers
// ---------------------------------------------------------------------------

/** Minimal StartKeyboard for sil_euro_latin. */
const euroLatinKb: StartKeyboard = {
  id: "sil_euro_latin",
  path: "release/sil/sil_euro_latin",
  script: "Latn",
  targets: ["windows"],
  displayName: "EuroLatin",
  version: "1.0",
};

/** .kmn with a KMW_EMBEDJS store declared in the header. */
const kmnWithEmbedJs = `c EuroLatin header
store(&KMW_EMBEDJS) 'sil_euro_latin_js.txt'
begin Unicode > use(main)
group(main) using keys
`;

/** .kmn with BITMAP (optional) and KMW_HELPFILE (optional) in the header. */
const kmnWithOptionalSiblings = `c Optional siblings
store(&BITMAP) 'sil_euro_latin.ico'
store(&KMW_HELPFILE) 'help.htm'
begin Unicode > use(main)
group(main) using keys
`;

/** .kmn with no sibling stores. */
const kmnMinimal = `c Minimal keyboard
begin Unicode > use(main)
group(main) using keys
`;

const PROXY = "https://raw-proxy.example";

/** Build a proxyBase URL prefix for the keyboard's source dir. */
function sourceUrl(kb: StartKeyboard, file: string): string {
  return `${PROXY}/${kb.path}/source/${file}`;
}

/**
 * Build a mock FetchFn from a URL→response map.
 * Returns 404 for any URL not in the map.
 * Records every URL fetched into the `calls` array for inspection.
 */
function makeMockFetch(
  responses: Record<string, { ok: boolean; status: number; body: string | Uint8Array }>,
): { fetchImpl: FetchFn; calls: string[] } {
  const calls: string[] = [];
  const fetchImpl: FetchFn = async (url: string) => {
    calls.push(url);
    const entry = responses[url];
    if (entry === undefined || !entry.ok) {
      const status = entry?.status ?? 404;
      return {
        ok: false,
        status,
        text: () => Promise.resolve(""),
        arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)),
      };
    }
    const body = entry.body;
    const bodyStr = typeof body === "string" ? body : new TextDecoder().decode(body);
    const bodyBytes: ArrayBuffer =
      typeof body === "string"
        ? new TextEncoder().encode(body).buffer
        : body.buffer;
    return {
      ok: true,
      status: 200,
      text: () => Promise.resolve(bodyStr),
      arrayBuffer: () => Promise.resolve(bodyBytes),
    };
  };
  return { fetchImpl, calls };
}

// ---------------------------------------------------------------------------
// Test 1: required KMW_EMBEDJS sibling — happy path
// ---------------------------------------------------------------------------

describe("fetchKeyboardSourceToVfs — required KMW_EMBEDJS sibling (happy path)", () => {
  it("writes sibling to VFS at source/<file> with correct content", async () => {
    const jsContent = "// KMW embed JS for sil_euro_latin\n";
    const { fetchImpl, calls } = makeMockFetch({
      // .kmn (text, required)
      [sourceUrl(euroLatinKb, "sil_euro_latin.kmn")]: {
        ok: true,
        status: 200,
        body: kmnWithEmbedJs,
      },
      // KMW_EMBEDJS sibling (text, .txt extension)
      [sourceUrl(euroLatinKb, "sil_euro_latin_js.txt")]: {
        ok: true,
        status: 200,
        body: jsContent,
      },
      // .kps (optional — 404 so no font work)
      [sourceUrl(euroLatinKb, "sil_euro_latin.kps")]: { ok: false, status: 404, body: "" },
      // .kpj (optional — 404)
      [`${PROXY}/${euroLatinKb.path}/sil_euro_latin.kpj`]: { ok: false, status: 404, body: "" },
    });

    const vfs = createVirtualFS();
    const result = await fetchKeyboardSourceToVfs(euroLatinKb, vfs, {
      proxyBase: PROXY,
      fetchImpl,
    });

    // VFS must have the sibling at source/sil_euro_latin_js.txt.
    const entry = vfs.get("source/sil_euro_latin_js.txt");
    expect(entry).toBeDefined();
    expect(entry!.content).toBe(jsContent);

    // filesLoaded must mention the sibling path.
    expect(result.filesLoaded).toContain("source/sil_euro_latin_js.txt");

    // The URL used to fetch the sibling must be the correctly-constructed
    // proxyBase/.../source/<file> form (not a default /kbd-proxy/ URL).
    const siblingUrl = sourceUrl(euroLatinKb, "sil_euro_latin_js.txt");
    expect(calls).toContain(siblingUrl);

    // No warnings about KMW_EMBEDJS (it was found).
    const embedJsWarn = result.warnings.find((w) => w.includes("KMW_EMBEDJS"));
    expect(embedJsWarn).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Test 2: required KMW_EMBEDJS sibling — 404 (required missing → throw)
// ---------------------------------------------------------------------------

describe("fetchKeyboardSourceToVfs — required KMW_EMBEDJS sibling missing", () => {
  it("throws with storeName, filename, URL, and keyboard id in the error message", async () => {
    const { fetchImpl } = makeMockFetch({
      [sourceUrl(euroLatinKb, "sil_euro_latin.kmn")]: {
        ok: true,
        status: 200,
        body: kmnWithEmbedJs,
      },
      // KMW_EMBEDJS sibling returns 404.
      [sourceUrl(euroLatinKb, "sil_euro_latin_js.txt")]: { ok: false, status: 404, body: "" },
      [sourceUrl(euroLatinKb, "sil_euro_latin.kps")]: { ok: false, status: 404, body: "" },
      [`${PROXY}/${euroLatinKb.path}/sil_euro_latin.kpj`]: { ok: false, status: 404, body: "" },
    });

    const vfs = createVirtualFS();
    // Single invocation: capture the rejection, then assert every field the
    // error must name. Resolving instead of rejecting fails the test with a
    // clear message.
    const error = await fetchKeyboardSourceToVfs(euroLatinKb, vfs, {
      proxyBase: PROXY,
      fetchImpl,
    }).then(
      () => {
        throw new Error(
          "expected fetchKeyboardSourceToVfs to reject for a missing required sibling, but it resolved",
        );
      },
      (e: unknown) => e as Error,
    );

    const thrownMessage = error.message;
    // The error must name: storeName, filename, URL, and keyboard id.
    expect(thrownMessage).toContain("KMW_EMBEDJS");
    expect(thrownMessage).toContain("sil_euro_latin_js.txt");
    expect(thrownMessage).toContain(sourceUrl(euroLatinKb, "sil_euro_latin_js.txt"));
    // AC#3: keyboard id must appear in the error.
    expect(thrownMessage).toContain("sil_euro_latin");
  });
});

// ---------------------------------------------------------------------------
// Test 3: optional siblings missing — no throw, warns instead
// Locks: BITMAP and KMW_HELPFILE are optional (required=false in parseKmnHeaderStores).
// A future reclassification to required would turn this test red (intentional).
// ---------------------------------------------------------------------------

describe("fetchKeyboardSourceToVfs — optional siblings missing (BITMAP / KMW_HELPFILE)", () => {
  it("does NOT throw and records warnings for each missing optional sibling", async () => {
    const { fetchImpl } = makeMockFetch({
      [sourceUrl(euroLatinKb, "sil_euro_latin.kmn")]: {
        ok: true,
        status: 200,
        body: kmnWithOptionalSiblings,
      },
      // BITMAP → 404
      [sourceUrl(euroLatinKb, "sil_euro_latin.ico")]: { ok: false, status: 404, body: "" },
      // KMW_HELPFILE → 404
      [sourceUrl(euroLatinKb, "help.htm")]: { ok: false, status: 404, body: "" },
      [sourceUrl(euroLatinKb, "sil_euro_latin.kps")]: { ok: false, status: 404, body: "" },
      [`${PROXY}/${euroLatinKb.path}/sil_euro_latin.kpj`]: { ok: false, status: 404, body: "" },
    });

    const vfs = createVirtualFS();
    // Must resolve (not throw) even though both optional siblings are missing.
    const result = await fetchKeyboardSourceToVfs(euroLatinKb, vfs, {
      proxyBase: PROXY,
      fetchImpl,
    });

    // At least one warning mentions BITMAP.
    const bitmapWarn = result.warnings.find((w) => w.includes("BITMAP"));
    expect(bitmapWarn).toBeDefined();

    // At least one warning mentions KMW_HELPFILE.
    const helpWarn = result.warnings.find((w) => w.includes("KMW_HELPFILE"));
    expect(helpWarn).toBeDefined();

    // The VFS must NOT contain these files (they were absent — not silently empty).
    expect(vfs.get("source/sil_euro_latin.ico")).toBeUndefined();
    expect(vfs.get("source/help.htm")).toBeUndefined();
  });

  it("BITMAP required=false is locked (regression guard for classification drift)", async () => {
    // This test exists purely to make a future reclassification of BITMAP to
    // required a deliberate, test-breaking change. It mirrors the happy-path
    // test above but explicitly asserts the no-throw outcome for BITMAP.
    const { fetchImpl } = makeMockFetch({
      [sourceUrl(euroLatinKb, "sil_euro_latin.kmn")]: {
        ok: true,
        status: 200,
        body: `c kb\nstore(&BITMAP) 'sil_euro_latin.ico'\nbegin Unicode > use(main)\ngroup(main) using keys\n`,
      },
      [sourceUrl(euroLatinKb, "sil_euro_latin.ico")]: { ok: false, status: 404, body: "" },
      [sourceUrl(euroLatinKb, "sil_euro_latin.kps")]: { ok: false, status: 404, body: "" },
      [`${PROXY}/${euroLatinKb.path}/sil_euro_latin.kpj`]: { ok: false, status: 404, body: "" },
    });

    const vfs = createVirtualFS();
    await expect(
      fetchKeyboardSourceToVfs(euroLatinKb, vfs, { proxyBase: PROXY, fetchImpl }),
    ).resolves.not.toThrow();
  });

  it("KMW_HELPFILE required=false is locked (regression guard for classification drift)", async () => {
    const { fetchImpl } = makeMockFetch({
      [sourceUrl(euroLatinKb, "sil_euro_latin.kmn")]: {
        ok: true,
        status: 200,
        body: `c kb\nstore(&KMW_HELPFILE) 'help.htm'\nbegin Unicode > use(main)\ngroup(main) using keys\n`,
      },
      [sourceUrl(euroLatinKb, "help.htm")]: { ok: false, status: 404, body: "" },
      [sourceUrl(euroLatinKb, "sil_euro_latin.kps")]: { ok: false, status: 404, body: "" },
      [`${PROXY}/${euroLatinKb.path}/sil_euro_latin.kpj`]: { ok: false, status: 404, body: "" },
    });

    const vfs = createVirtualFS();
    await expect(
      fetchKeyboardSourceToVfs(euroLatinKb, vfs, { proxyBase: PROXY, fetchImpl }),
    ).resolves.not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// Test 4: proxyBase is used in the .kmn fetch URL (regression guard: dropping
// the proxyBase option falls back to the default /kbd-proxy prefix, which must
// turn this test red).
// ---------------------------------------------------------------------------

describe("fetchKeyboardSourceToVfs — proxyBase pass-through", () => {
  it("uses the supplied proxyBase for the .kmn fetch, not the default /kbd-proxy", async () => {
    const CUSTOM_PROXY = "https://custom.proxy.example";
    const customSourceUrl = (file: string) =>
      `${CUSTOM_PROXY}/${euroLatinKb.path}/source/${file}`;

    const { fetchImpl, calls } = makeMockFetch({
      [customSourceUrl("sil_euro_latin.kmn")]: {
        ok: true,
        status: 200,
        body: kmnMinimal,
      },
      [customSourceUrl("sil_euro_latin.kps")]: { ok: false, status: 404, body: "" },
      [`${CUSTOM_PROXY}/${euroLatinKb.path}/sil_euro_latin.kpj`]: {
        ok: false,
        status: 404,
        body: "",
      },
    });

    const vfs = createVirtualFS();
    await fetchKeyboardSourceToVfs(euroLatinKb, vfs, {
      proxyBase: CUSTOM_PROXY,
      fetchImpl,
    });

    // All fetch calls must start with the custom proxy.
    expect(calls.length).toBeGreaterThan(0);
    for (const url of calls) {
      expect(url).toMatch(new RegExp(`^${CUSTOM_PROXY}/`));
    }

    // The .kmn itself must have been fetched from the correct URL.
    expect(calls).toContain(customSourceUrl("sil_euro_latin.kmn"));
  });
});

// ---------------------------------------------------------------------------
// Test 5: KMW_EMBEDCSS sibling is fetched into the VFS as text.
// The visual-keyboard CSS the KMW compiler embeds — previously absent from the
// fetched-sibling list, so it never reached the VFS and the compiler's
// loadFile() returned null; kmc-kmn then ran TextDecoder().decode(null), a
// confusing TypeError that silently dropped the keyboard's styling from the OSK
// preview (sil_cameroon_azerty: store(&KMW_EMBEDCSS) 'sil_cameroon_azerty.css').
// ---------------------------------------------------------------------------

describe("fetchKeyboardSourceToVfs — KMW_EMBEDCSS sibling", () => {
  const kmnWithEmbedCss = `c kb
store(&KMW_EMBEDCSS) 'sil_euro_latin.css'
begin Unicode > use(main)
group(main) using keys
+ 'a' > 'b'
`;

  it("fetches the .css sibling into source/<file> as text (not null at compile)", async () => {
    const cssBody = ".kmw-key-text { font-family: 'Andika Afr'; }\n";
    const { fetchImpl, calls } = makeMockFetch({
      [sourceUrl(euroLatinKb, "sil_euro_latin.kmn")]: { ok: true, status: 200, body: kmnWithEmbedCss },
      [sourceUrl(euroLatinKb, "sil_euro_latin.css")]: { ok: true, status: 200, body: cssBody },
      [sourceUrl(euroLatinKb, "sil_euro_latin.kps")]: { ok: false, status: 404, body: "" },
      [`${PROXY}/${euroLatinKb.path}/sil_euro_latin.kpj`]: { ok: false, status: 404, body: "" },
    });

    const vfs = createVirtualFS();
    const result = await fetchKeyboardSourceToVfs(euroLatinKb, vfs, { proxyBase: PROXY, fetchImpl });

    // The CSS must land in the VFS as a STRING, so the compiler's loadFile()
    // returns real bytes for the KMW_EMBEDCSS step rather than null.
    const entry = vfs.get("source/sil_euro_latin.css");
    expect(entry).toBeDefined();
    expect(typeof entry!.content).toBe("string");
    expect(entry!.content).toBe(cssBody);
    expect(result.filesLoaded).toContain("source/sil_euro_latin.css");
    expect(calls).toContain(sourceUrl(euroLatinKb, "sil_euro_latin.css"));
  });

  it("is optional — a missing .css warns and does not throw", async () => {
    const { fetchImpl } = makeMockFetch({
      [sourceUrl(euroLatinKb, "sil_euro_latin.kmn")]: { ok: true, status: 200, body: kmnWithEmbedCss },
      [sourceUrl(euroLatinKb, "sil_euro_latin.css")]: { ok: false, status: 404, body: "" },
      [sourceUrl(euroLatinKb, "sil_euro_latin.kps")]: { ok: false, status: 404, body: "" },
      [`${PROXY}/${euroLatinKb.path}/sil_euro_latin.kpj`]: { ok: false, status: 404, body: "" },
    });

    const vfs = createVirtualFS();
    const result = await fetchKeyboardSourceToVfs(euroLatinKb, vfs, { proxyBase: PROXY, fetchImpl });
    expect(vfs.get("source/sil_euro_latin.css")).toBeUndefined();
    expect(result.warnings.find((w) => w.includes("KMW_EMBEDCSS"))).toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// Test 6: INCLUDECODES sibling is fetched into the VFS as text.
// The Unicode name-constants file kmcmplib reads via CodeConstants->LoadFile().
// Same silently-dropped-sibling class as KMW_EMBEDCSS / DISPLAYMAP: before this
// store joined SYSTEM_STORES the loader never fetched it, so a declaring keyboard
// failed compile with ERROR_CannotLoadIncludeFile. Required (not stripped for the
// preview), so a missing one throws a clear error at fetch time.
// ---------------------------------------------------------------------------

describe("fetchKeyboardSourceToVfs — INCLUDECODES sibling", () => {
  const kmnWithIncludeCodes = `c kb
store(&INCLUDECODES) 'codes.txt'
begin Unicode > use(main)
group(main) using keys
+ 'a' > 'b'
`;

  it("fetches the constants file into source/<file> as text", async () => {
    const codesBody = "U_ALPHA U+0391\nU_BETA U+0392\n";
    const { fetchImpl, calls } = makeMockFetch({
      [sourceUrl(euroLatinKb, "sil_euro_latin.kmn")]: { ok: true, status: 200, body: kmnWithIncludeCodes },
      [sourceUrl(euroLatinKb, "codes.txt")]: { ok: true, status: 200, body: codesBody },
      [sourceUrl(euroLatinKb, "sil_euro_latin.kps")]: { ok: false, status: 404, body: "" },
      [`${PROXY}/${euroLatinKb.path}/sil_euro_latin.kpj`]: { ok: false, status: 404, body: "" },
    });

    const vfs = createVirtualFS();
    const result = await fetchKeyboardSourceToVfs(euroLatinKb, vfs, { proxyBase: PROXY, fetchImpl });

    const entry = vfs.get("source/codes.txt");
    expect(entry).toBeDefined();
    expect(typeof entry!.content).toBe("string");
    expect(entry!.content).toBe(codesBody);
    expect(result.filesLoaded).toContain("source/codes.txt");
    expect(calls).toContain(sourceUrl(euroLatinKb, "codes.txt"));
  });

  // Locks the `.json` entry in the loader's isText regex: a sibling with a .json
  // extension must be stored as a string (text), not raw bytes. Non-behavioral
  // today (entryContentAsBytes re-encodes either way), but this guards against a
  // future regex edit silently reclassifying .json siblings as binary.
  it("classifies a .json constants sibling as text (locks isText `.json`)", async () => {
    const kmnWithJsonCodes = `c kb
store(&INCLUDECODES) 'codes.json'
begin Unicode > use(main)
group(main) using keys
+ 'a' > 'b'
`;
    const jsonBody = '{"U_ALPHA":"U+0391"}';
    const { fetchImpl } = makeMockFetch({
      [sourceUrl(euroLatinKb, "sil_euro_latin.kmn")]: { ok: true, status: 200, body: kmnWithJsonCodes },
      [sourceUrl(euroLatinKb, "codes.json")]: { ok: true, status: 200, body: jsonBody },
      [sourceUrl(euroLatinKb, "sil_euro_latin.kps")]: { ok: false, status: 404, body: "" },
      [`${PROXY}/${euroLatinKb.path}/sil_euro_latin.kpj`]: { ok: false, status: 404, body: "" },
    });

    const vfs = createVirtualFS();
    await fetchKeyboardSourceToVfs(euroLatinKb, vfs, { proxyBase: PROXY, fetchImpl });

    const entry = vfs.get("source/codes.json");
    expect(entry).toBeDefined();
    expect(typeof entry!.content).toBe("string");
    expect(entry!.content).toBe(jsonBody);
  });

  it("is required — a missing constants file throws naming the store, file, URL, and keyboard id", async () => {
    const { fetchImpl } = makeMockFetch({
      [sourceUrl(euroLatinKb, "sil_euro_latin.kmn")]: { ok: true, status: 200, body: kmnWithIncludeCodes },
      [sourceUrl(euroLatinKb, "codes.txt")]: { ok: false, status: 404, body: "" },
      [sourceUrl(euroLatinKb, "sil_euro_latin.kps")]: { ok: false, status: 404, body: "" },
      [`${PROXY}/${euroLatinKb.path}/sil_euro_latin.kpj`]: { ok: false, status: 404, body: "" },
    });

    const vfs = createVirtualFS();
    const error = await fetchKeyboardSourceToVfs(euroLatinKb, vfs, { proxyBase: PROXY, fetchImpl }).then(
      () => {
        throw new Error("expected fetchKeyboardSourceToVfs to throw on missing INCLUDECODES");
      },
      (e: unknown) => e as Error,
    );

    expect(error.message).toContain("INCLUDECODES");
    expect(error.message).toContain("codes.txt");
    expect(error.message).toContain(sourceUrl(euroLatinKb, "codes.txt"));
    expect(error.message).toContain("sil_euro_latin");
  });
});

// ---------------------------------------------------------------------------
// Test 8: binary siblings are FLAGGED binary, not just stored as bytes
//
// VirtualFS.set defaults isBinary to false, so `vfs.set(path, bytes)` produces an
// entry that holds a Uint8Array while claiming to be text. Consumers that branch
// on the flag rather than on the content type then mishandle it — the working-copy
// draft snapshot (studio persistWorkingCopy.serializeEntry) ran the icon's bytes
// through `as string`, JSON.stringify turned that into a sparse `{"0":…}` object,
// and the resumed session's icon was no longer an icon. kmcmplib answers an icon
// it cannot read with a *warning* and zero artifacts, so the whole compile went
// quiet: no .kmx, no .js, an empty preview.
// ---------------------------------------------------------------------------

describe("fetchKeyboardSourceToVfs — binary siblings carry isBinary", () => {
  // Invalid UTF-8 on purpose: a text round-trip would substitute U+FFFD and the
  // byte-exact assertion below would catch it.
  const iconBytes = new Uint8Array([0x00, 0x00, 0x01, 0x00, 0x80, 0x81, 0xff, 0xfe]);

  it("writes the &BITMAP icon as byte-exact, isBinary-flagged content", async () => {
    const { fetchImpl } = makeMockFetch({
      [sourceUrl(euroLatinKb, "sil_euro_latin.kmn")]: {
        ok: true,
        status: 200,
        body: kmnWithOptionalSiblings,
      },
      [sourceUrl(euroLatinKb, "sil_euro_latin.ico")]: {
        ok: true,
        status: 200,
        body: iconBytes,
      },
      [sourceUrl(euroLatinKb, "help.htm")]: { ok: false, status: 404, body: "" },
      [sourceUrl(euroLatinKb, "sil_euro_latin.kps")]: { ok: false, status: 404, body: "" },
      [`${PROXY}/${euroLatinKb.path}/sil_euro_latin.kpj`]: { ok: false, status: 404, body: "" },
    });

    const vfs = createVirtualFS();
    await fetchKeyboardSourceToVfs(euroLatinKb, vfs, { proxyBase: PROXY, fetchImpl });

    const ico = vfs.get("source/sil_euro_latin.ico");
    expect(ico).toBeDefined();
    expect(ico!.isBinary).toBe(true);
    expect(ico!.content).toBeInstanceOf(Uint8Array);
    expect(Array.from(ico!.content as Uint8Array)).toEqual(Array.from(iconBytes));
  });

  it("still writes text siblings as unflagged strings", async () => {
    const { fetchImpl } = makeMockFetch({
      [sourceUrl(euroLatinKb, "sil_euro_latin.kmn")]: {
        ok: true,
        status: 200,
        body: kmnWithEmbedJs,
      },
      [sourceUrl(euroLatinKb, "sil_euro_latin_js.txt")]: {
        ok: true,
        status: 200,
        body: "// embed\n",
      },
      [sourceUrl(euroLatinKb, "sil_euro_latin.kps")]: { ok: false, status: 404, body: "" },
      [`${PROXY}/${euroLatinKb.path}/sil_euro_latin.kpj`]: { ok: false, status: 404, body: "" },
    });

    const vfs = createVirtualFS();
    await fetchKeyboardSourceToVfs(euroLatinKb, vfs, { proxyBase: PROXY, fetchImpl });

    const js = vfs.get("source/sil_euro_latin_js.txt");
    expect(js!.isBinary).toBe(false);
    expect(typeof js!.content).toBe("string");
  });
});

// ---------------------------------------------------------------------------
// spec 080 US2 (T010/T019): welcome-page resolution, folder images, README/HISTORY
// ---------------------------------------------------------------------------

describe("fetchKeyboardSourceToVfs — welcome-page resolution (spec 080 R3)", () => {
  /** A minimal .kps declaring `<WelcomeFile>` and a `<Files>` list. */
  function kps(welcomeFile: string, files: string[]): string {
    const entries = files
      .map((f) => `    <File>\n      <Name>${f}</Name>\n      <FileType>${f.slice(f.lastIndexOf("."))}</FileType>\n    </File>`)
      .join("\n");
    return (
      `<?xml version="1.0" encoding="utf-8"?>\n<Package>\n` +
      `  <Options>\n    <ReadMeFile>readme.htm</ReadMeFile>\n    <WelcomeFile>${welcomeFile}</WelcomeFile>\n  </Options>\n` +
      `  <Files>\n${entries}\n  </Files>\n</Package>\n`
    );
  }

  const ok = (body: string | Uint8Array) => ({ ok: true, status: 200, body });
  const kmnUrl = sourceUrl(euroLatinKb, "sil_euro_latin.kmn");
  const kpsUrl = sourceUrl(euroLatinKb, "sil_euro_latin.kps");
  const rootUrl = (file: string) => `${PROXY}/${euroLatinKb.path}/${file}`;
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);

  async function run(responses: Record<string, { ok: boolean; status: number; body: string | Uint8Array }>) {
    const { fetchImpl, calls } = makeMockFetch({ [kmnUrl]: ok(kmnMinimal), ...responses });
    const vfs = createVirtualFS();
    const result = await fetchKeyboardSourceToVfs(euroLatinKb, vfs, { proxyBase: PROXY, fetchImpl });
    return { result, calls, vfs };
  }

  it("takes the .kps-declared folder page first, and reports the folder convention", async () => {
    const { result, calls } = await run({
      [kpsUrl]: ok(kps("welcome\\welcome.htm", ["welcome\\welcome.htm", "readme.htm"])),
      [sourceUrl(euroLatinKb, "welcome/welcome.htm")]: ok("<html>folder page</html>"),
    });
    expect(result.startWelcomeHtmText).toBe("<html>folder page</html>");
    expect(result.startWelcomeConvention).toBe("folder");
    // The declared page satisfied the probe; the flat name was never asked for.
    expect(calls).not.toContain(sourceUrl(euroLatinKb, "welcome.htm"));
  });

  it("finds source/welcome/welcome.htm with NO .kps at all (folder probe)", async () => {
    const { result } = await run({
      [sourceUrl(euroLatinKb, "welcome/welcome.htm")]: ok("<html>folder page</html>"),
    });
    expect(result.startWelcomeHtmText).toBe("<html>folder page</html>");
    expect(result.startWelcomeConvention).toBe("folder");
    expect(result.startWelcomeImages).toBeUndefined();
  });

  it("falls back to the flat source/welcome.htm and reports the flat convention", async () => {
    const { result } = await run({
      [kpsUrl]: ok(kps("welcome.htm", ["welcome.htm", "readme.htm"])),
      [sourceUrl(euroLatinKb, "welcome.htm")]: ok("<html>flat page</html>"),
    });
    expect(result.startWelcomeHtmText).toBe("<html>flat page</html>");
    expect(result.startWelcomeConvention).toBe("flat");
    expect(result.startWelcomeImages).toBeUndefined();
  });

  it("folder WINS when both conventions exist, even though the .kps declares the flat name", async () => {
    const { result } = await run({
      [kpsUrl]: ok(kps("welcome.htm", ["welcome.htm", "welcome\\chart.png"])),
      [sourceUrl(euroLatinKb, "welcome.htm")]: ok("<html>flat page</html>"),
      [sourceUrl(euroLatinKb, "welcome/welcome.htm")]: ok("<html>folder page</html>"),
      [sourceUrl(euroLatinKb, "welcome/chart.png")]: ok(PNG),
    });
    expect(result.startWelcomeConvention).toBe("folder");
    expect(result.startWelcomeHtmText).toBe("<html>folder page</html>");
    expect(result.startWelcomeImages?.map((i) => i.path)).toEqual(["welcome/chart.png"]);
  });

  it("degrades a declared page that 404s (ghost descriptor entry) to the next probe", async () => {
    const { result } = await run({
      [kpsUrl]: ok(kps("welcome\\intro.htm", ["welcome\\intro.htm"])),
      // welcome/intro.htm is NOT served; the folder page is.
      [sourceUrl(euroLatinKb, "welcome/welcome.htm")]: ok("<html>folder page</html>"),
    });
    expect(result.startWelcomeHtmText).toBe("<html>folder page</html>");
    expect(result.startWelcomeConvention).toBe("folder");
  });

  it("fetches the welcome/help pages' stylesheets as startDocCssTexts (issue #2139)", async () => {
    const { result } = await run({
      [sourceUrl(euroLatinKb, "welcome/welcome.htm")]: ok(
        '<html><head><link rel="stylesheet" href="kb.css" /></head><body>folder page</body></html>',
      ),
      [sourceUrl(euroLatinKb, "welcome/kb.css")]: ok(".full { width: 98%; }"),
      [sourceUrl(euroLatinKb, "help/sil_euro_latin.php")]: ok(
        '<html><head><link rel="stylesheet" href="kb.css" /></head><body>help page</body></html>',
      ),
      [sourceUrl(euroLatinKb, "help/kb.css")]: ok(".help { width: 90%; }"),
    });
    // Welcome first, then help; the conventional kb.css candidate the link
    // already named is deduped, not fetched twice. Each text carries the
    // path it was fetched from, so a consumer can write it back at its own
    // location.
    expect(result.startDocCssTexts).toEqual([
      { path: "source/welcome/kb.css", text: ".full { width: 98%; }" },
      { path: "source/help/kb.css", text: ".help { width: 90%; }" },
    ]);
  });

  it("a stylesheet that fails to fetch is skipped and the surviving entry keeps its own path", async () => {
    const { result } = await run({
      [sourceUrl(euroLatinKb, "welcome/welcome.htm")]: ok(
        '<html><head><link rel="stylesheet" href="kb.css" /></head><body>folder page</body></html>',
      ),
      [sourceUrl(euroLatinKb, "welcome/kb.css")]: ok(".full { width: 98%; }"),
      [sourceUrl(euroLatinKb, "help/sil_euro_latin.php")]: ok(
        '<html><head><link rel="stylesheet" href="kb.css" /></head><body>help page</body></html>',
      ),
      // help/kb.css is not served (404): no entry, and the welcome entry is
      // not misattributed to the help path.
    });
    expect(result.startDocCssTexts).toEqual([
      { path: "source/welcome/kb.css", text: ".full { width: 98%; }" },
    ]);
  });

  it("startDocCssTexts is undefined when no page names a fetchable stylesheet", async () => {
    const { result } = await run({});
    expect(result.startDocCssTexts).toBeUndefined();
  });

  it("reports `absent` — and no page text — when nothing is served", async () => {
    const { result } = await run({});
    expect(result.startWelcomeHtmText).toBeUndefined();
    expect(result.startWelcomeConvention).toBe("absent");
    expect(result.startWelcomeImages).toBeUndefined();
  });

  it("fetches every welcome\\ file the .kps lists as bytes, in .kps order, page excluded (FR-006)", async () => {
    const { result, vfs } = await run({
      [kpsUrl]: ok(
        kps("welcome\\welcome.htm", [
          "..\\build\\sil_euro_latin.kmx",
          "welcome\\welcome.htm",
          "welcome\\desktop_default.png",
          "welcome\\phone_shift.png",
          "readme.htm",
        ]),
      ),
      [sourceUrl(euroLatinKb, "welcome/welcome.htm")]: ok("<html>folder page</html>"),
      [sourceUrl(euroLatinKb, "welcome/desktop_default.png")]: ok(PNG),
      [sourceUrl(euroLatinKb, "welcome/phone_shift.png")]: ok(new Uint8Array([9, 9])),
    });
    expect(result.startWelcomeImages?.map((i) => i.path)).toEqual([
      "welcome/desktop_default.png",
      "welcome/phone_shift.png",
    ]);
    expect([...result.startWelcomeImages![0]!.bytes]).toEqual([...PNG]);
    expect(result.startWelcomeImages![1]!.bytes).toBeInstanceOf(Uint8Array);
    // Fetch-don't-write: neither the page nor the images land in the VFS.
    expect(vfs.get("source/welcome/welcome.htm")).toBeUndefined();
    expect(vfs.get("source/welcome/desktop_default.png")).toBeUndefined();
    expect(result.warnings.filter((w) => w.includes("welcome image"))).toEqual([]);
  });

  it("skips a listed image the base does not ship and RECORDS it (edge case), keeping the rest", async () => {
    const { result } = await run({
      [kpsUrl]: ok(kps("welcome\\welcome.htm", ["welcome\\welcome.htm", "welcome\\ghost.png", "welcome\\real.png"])),
      [sourceUrl(euroLatinKb, "welcome/welcome.htm")]: ok("<html>folder page</html>"),
      [sourceUrl(euroLatinKb, "welcome/real.png")]: ok(PNG),
    });
    expect(result.startWelcomeImages?.map((i) => i.path)).toEqual(["welcome/real.png"]);
    expect(result.warnings.some((w) => w.includes("welcome image welcome/ghost.png") && w.includes("HTTP 404"))).toBe(
      true,
    );
  });

  it("also fetches images the PAGE references that the .kps never listed, after the listed ones; a missing one is silent", async () => {
    const { result, calls } = await run({
      [kpsUrl]: ok(kps("welcome\\welcome.htm", ["welcome\\welcome.htm", "welcome\\listed.png"])),
      [sourceUrl(euroLatinKb, "welcome/welcome.htm")]: ok(
        '<html><body><img src="mobile_default.png"><img src="listed.png"><img src="./nope.png">' +
          '<img src="../sil_euro_latin.ico"><img src="https://x.example/remote.png"></body></html>',
      ),
      [sourceUrl(euroLatinKb, "welcome/listed.png")]: ok(PNG),
      [sourceUrl(euroLatinKb, "welcome/mobile_default.png")]: ok(new Uint8Array([5, 5])),
    });
    expect(result.startWelcomeImages?.map((i) => i.path)).toEqual(["welcome/listed.png", "welcome/mobile_default.png"]);
    // The `..`-relative and remote references are never probed; the 404 is not a warning.
    expect(calls).not.toContain(`${PROXY}/${euroLatinKb.path}/sil_euro_latin.ico`);
    expect(calls.some((c) => c.includes("x.example"))).toBe(false);
    expect(result.warnings.filter((w) => w.includes("nope.png"))).toEqual([]);
  });

  it("never fetches a traversing reference from either source — a .kps entry or an <img src> that climbs out of welcome/", async () => {
    const { result, calls } = await run({
      [kpsUrl]: ok(
        kps("welcome\\welcome.htm", [
          "welcome\\welcome.htm",
          "welcome\\..\\..\\..\\etc\\passwd",
          "welcome\\ok.png",
        ]),
      ),
      [sourceUrl(euroLatinKb, "welcome/welcome.htm")]: ok(
        '<html><body><img src="../secret.png"><img src="sub/../../x.png"><img src="ok.png"></body></html>',
      ),
      [sourceUrl(euroLatinKb, "welcome/ok.png")]: ok(PNG),
    });
    expect(result.startWelcomeImages?.map((i) => i.path)).toEqual(["welcome/ok.png"]);
    expect(calls.filter((c) => c.includes(".."))).toEqual([]);
    expect(calls.filter((c) => c.includes("secret") || c.includes("passwd") || c.includes("x.png"))).toEqual([]);
  });

  it("does not fetch folder images for a flat-convention base", async () => {
    const { result, calls } = await run({
      [kpsUrl]: ok(kps("welcome.htm", ["welcome.htm", "welcome\\stray.png"])),
      [sourceUrl(euroLatinKb, "welcome.htm")]: ok("<html>flat page</html>"),
    });
    expect(result.startWelcomeConvention).toBe("flat");
    expect(calls).not.toContain(sourceUrl(euroLatinKb, "welcome/stray.png"));
  });

  it("fetches the base's README.md and HISTORY.md verbatim, without writing them (FR-006)", async () => {
    const { result, vfs } = await run({
      [rootUrl("README.md")]: ok("# EuroLatin\n\nBase readme.\n"),
      [rootUrl("HISTORY.md")]: ok("## 1.0 (2020-01-01)\n* Initial release.\n"),
    });
    expect(result.startReadmeMdText).toBe("# EuroLatin\n\nBase readme.\n");
    expect(result.startHistoryMdText).toBe("## 1.0 (2020-01-01)\n* Initial release.\n");
    expect(vfs.get("README.md")).toBeUndefined();
    expect(vfs.get("HISTORY.md")).toBeUndefined();
  });

  it("leaves README/HISTORY undefined and warning-free when the base has none", async () => {
    const { result } = await run({});
    expect(result.startReadmeMdText).toBeUndefined();
    expect(result.startHistoryMdText).toBeUndefined();
    expect(result.warnings.filter((w) => /README|HISTORY/.test(w))).toEqual([]);
  });

  it("carries only image files from the .kps welcome list — .htm sub-pages and kb.css are not welcome images (#2305)", async () => {
    const { result, calls } = await run({
      [kpsUrl]: ok(
        kps("welcome\\welcome.htm", [
          "welcome\\welcome.htm",
          "welcome\\qwerty-us-en.htm",
          "welcome\\kb.css",
          "welcome\\sil-logo-blue.png",
          "welcome\\chart.JPG",
        ]),
      ),
      [sourceUrl(euroLatinKb, "welcome/welcome.htm")]: ok("<html>folder page</html>"),
      [sourceUrl(euroLatinKb, "welcome/sil-logo-blue.png")]: ok(PNG),
      [sourceUrl(euroLatinKb, "welcome/chart.JPG")]: ok(new Uint8Array([7, 7])),
      // kb.css IS served (the stylesheet loop fetches it on its own route);
      // it still must not appear among the welcome IMAGES.
      [sourceUrl(euroLatinKb, "welcome/kb.css")]: ok(".full { width: 98%; }"),
    });
    expect(result.startWelcomeImages?.map((i) => i.path)).toEqual([
      "welcome/sil-logo-blue.png",
      "welcome/chart.JPG",
    ]);
    // The prose sub-page was never fetched at all, and neither non-image
    // entry produced a missing-image warning.
    expect(calls).not.toContain(sourceUrl(euroLatinKb, "welcome/qwerty-us-en.htm"));
    expect(result.warnings.filter((w) => w.includes("welcome image"))).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// .kps stylesheet / font VFS paths (#2307): a keyboard-local asset takes the
// plain source/ address; a shared/ asset keeps its release-relative address.
// ---------------------------------------------------------------------------

describe("fetchKeyboardSourceToVfs — .kps asset VFS paths (#2307)", () => {
  const ok = (body: string | Uint8Array) => ({ ok: true, status: 200, body });
  const kmnUrl = sourceUrl(euroLatinKb, "sil_euro_latin.kmn");
  const kpsUrl = sourceUrl(euroLatinKb, "sil_euro_latin.kps");

  function kpsWithFiles(files: string[]): string {
    const entries = files
      .map((f) => `    <File>\n      <Name>${f}</Name>\n      <FileType>${f.slice(f.lastIndexOf("."))}</FileType>\n    </File>`)
      .join("\n");
    return `<?xml version="1.0" encoding="utf-8"?>\n<Package>\n  <Files>\n${entries}\n  </Files>\n</Package>\n`;
  }

  async function run(responses: Record<string, { ok: boolean; status: number; body: string | Uint8Array }>) {
    const { fetchImpl, calls } = makeMockFetch({ [kmnUrl]: ok(kmnMinimal), ...responses });
    const vfs = createVirtualFS();
    const result = await fetchKeyboardSourceToVfs(euroLatinKb, vfs, { proxyBase: PROXY, fetchImpl });
    return { result, calls, vfs };
  }

  it("writes a keyboard-local .kps stylesheet at source/<file>, not under the base's release path", async () => {
    const { result, vfs } = await run({
      [kpsUrl]: ok(kpsWithFiles(["sil_euro_latin.css"])),
      [sourceUrl(euroLatinKb, "sil_euro_latin.css")]: ok(".kmw-keyboard-sil_euro_latin { color: red; }"),
    });
    expect(result.stylesheets).toEqual([
      {
        vfsPath: "source/sil_euro_latin.css",
        cssRelPath: "release/sil/sil_euro_latin/source/sil_euro_latin.css",
        cssText: ".kmw-keyboard-sil_euro_latin { color: red; }",
      },
    ]);
    expect(vfs.get("source/sil_euro_latin.css")?.content).toBe(".kmw-keyboard-sil_euro_latin { color: red; }");
    expect(vfs.get("sil/sil_euro_latin/source/sil_euro_latin.css")).toBeUndefined();
    expect(result.filesLoaded).toContain("source/sil_euro_latin.css");
  });

  it("keeps a shared/ stylesheet at its release-relative VFS address", async () => {
    const { result, vfs } = await run({
      [kpsUrl]: ok(kpsWithFiles(["..\\..\\..\\shared\\styles\\common.css"])),
      [`${PROXY}/release/shared/styles/common.css`]: ok(".shared { margin: 0; }"),
    });
    expect(result.stylesheets.map((s) => s.vfsPath)).toEqual(["shared/styles/common.css"]);
    expect(vfs.get("shared/styles/common.css")?.content).toBe(".shared { margin: 0; }");
  });

  it("does not write a welcome-folder stylesheet listed in the .kps into the VFS", async () => {
    const { result, vfs } = await run({
      [kpsUrl]: ok(kpsWithFiles(["welcome\\kb.css"])),
      [sourceUrl(euroLatinKb, "welcome/kb.css")]: ok(".full { width: 98%; }"),
    });
    expect(result.stylesheets.map((s) => s.vfsPath)).toEqual(["source/welcome/kb.css"]);
    expect(vfs.get("source/welcome/kb.css")).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// The base's packaged fonts, for the generated descriptor
// ---------------------------------------------------------------------------

describe("fetchKeyboardSourceToVfs — packaged fonts", () => {
  const SHARED = "..\\..\\..\\shared\\fonts\\sil\\andika_subsets";
  const kpsWithSharedFont = [
    `<?xml version="1.0" encoding="utf-8"?>`,
    `<Package>`,
    `  <Files>`,
    `    <File><Name>welcome\\welcome.htm</Name><FileType>.htm</FileType></File>`,
    `    <File><Name>${SHARED}\\AndikaAfr-R.ttf</Name><FileType>.ttf</FileType></File>`,
    `    <File><Name>${SHARED}\\OFL.txt</Name><FileType>.txt</FileType></File>`,
    `    <File><Name>${SHARED}\\FONTLOG.txt</Name><FileType>.txt</FileType></File>`,
    `    <File><Name>..\\LICENSE.md</Name><FileType>.md</FileType></File>`,
    `  </Files>`,
    `  <Keyboards><Keyboard>`,
    `    <OSKFont>${SHARED}\\AndikaAfr-R.ttf</OSKFont>`,
    `    <DisplayFont>${SHARED}\\AndikaAfr-R.ttf</DisplayFont>`,
    `  </Keyboard></Keyboards>`,
    `</Package>`,
  ].join("\n");
  const sharedUrl = (file: string) => `${PROXY}/release/shared/fonts/sil/andika_subsets/${file}`;
  const FONT = "shared/fonts/sil/andika_subsets/AndikaAfr-R.ttf";
  const OFL = "shared/fonts/sil/andika_subsets/OFL.txt";
  const FONTLOG = "shared/fonts/sil/andika_subsets/FONTLOG.txt";

  function baseResponses(kps: string) {
    return {
      [sourceUrl(euroLatinKb, "sil_euro_latin.kmn")]: { ok: true, status: 200, body: kmnMinimal },
      [sourceUrl(euroLatinKb, "sil_euro_latin.kps")]: { ok: true, status: 200, body: kps },
      [sharedUrl("AndikaAfr-R.ttf")]: { ok: true, status: 200, body: new Uint8Array([0, 1, 0, 0]) },
    };
  }

  it("lists the font and its same-folder companions in .kps order, fetches the companions, and keeps the selections", async () => {
    const vfs = createVirtualFS();
    const { fetchImpl } = makeMockFetch({
      ...baseResponses(kpsWithSharedFont),
      [sharedUrl("OFL.txt")]: { ok: true, status: 200, body: "SIL Open Font License" },
      [sharedUrl("FONTLOG.txt")]: { ok: true, status: 200, body: "FONTLOG" },
    });

    const result = await fetchKeyboardSourceToVfs(euroLatinKb, vfs, { proxyBase: PROXY, fetchImpl });

    expect(result.packageFonts).toEqual({ files: [FONT, OFL, FONTLOG], oskFont: FONT, displayFont: FONT });
    expect(vfs.get(OFL)).toBeDefined();
    expect(vfs.get(FONTLOG)).toBeDefined();
  });

  it("skips a companion it cannot fetch, with a warning, and still lists the font", async () => {
    const vfs = createVirtualFS();
    const { fetchImpl } = makeMockFetch({
      ...baseResponses(kpsWithSharedFont),
      [sharedUrl("OFL.txt")]: { ok: true, status: 200, body: "SIL Open Font License" },
    });

    const result = await fetchKeyboardSourceToVfs(euroLatinKb, vfs, { proxyBase: PROXY, fetchImpl });

    expect(result.packageFonts?.files).toEqual([FONT, OFL]);
    expect(result.warnings.some((w) => w.includes("FONTLOG.txt") && w.includes("not fetched"))).toBe(true);
  });

  it("takes no companions from the keyboard's own folder for a keyboard-local font", async () => {
    const localKps = [
      `<Package><Files>`,
      `  <File><Name>MyFont.ttf</Name><FileType>.ttf</FileType></File>`,
      `  <File><Name>readme.htm</Name><FileType>.htm</FileType></File>`,
      `</Files></Package>`,
    ].join("\n");
    const vfs = createVirtualFS();
    const { fetchImpl, calls } = makeMockFetch({
      [sourceUrl(euroLatinKb, "sil_euro_latin.kmn")]: { ok: true, status: 200, body: kmnMinimal },
      [sourceUrl(euroLatinKb, "sil_euro_latin.kps")]: { ok: true, status: 200, body: localKps },
      [sourceUrl(euroLatinKb, "MyFont.ttf")]: { ok: true, status: 200, body: new Uint8Array([0, 1, 0, 0]) },
    });

    const result = await fetchKeyboardSourceToVfs(euroLatinKb, vfs, { proxyBase: PROXY, fetchImpl });

    // A font in the keyboard's own source/ is keyed like the rest
    // of its source, not under the starting keyboard's release path.
    expect(result.packageFonts).toEqual({ files: ["source/MyFont.ttf"] });
    expect(vfs.get("source/MyFont.ttf")).toBeDefined();
    expect(vfs.list("").some((p) => p.startsWith("sil/"))).toBe(false);
    expect(calls.some((u) => u.endsWith("/readme.htm"))).toBe(false);
  });

  it("returns no packaged fonts when the .kps packages none", async () => {
    const vfs = createVirtualFS();
    const { fetchImpl } = makeMockFetch({
      [sourceUrl(euroLatinKb, "sil_euro_latin.kmn")]: { ok: true, status: 200, body: kmnMinimal },
      [sourceUrl(euroLatinKb, "sil_euro_latin.kps")]: {
        ok: true,
        status: 200,
        body: "<Package><Files><File><Name>welcome.htm</Name><FileType>.htm</FileType></File></Files></Package>",
      },
    });

    const result = await fetchKeyboardSourceToVfs(euroLatinKb, vfs, { proxyBase: PROXY, fetchImpl });
    expect(result.packageFonts).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// .kps-listed stylesheets are keyed under the keyboard's source/
// ---------------------------------------------------------------------------

describe("fetchKeyboardSourceToVfs — .kps-listed stylesheets", () => {
  const kps = [
    `<Package><Files>`,
    `  <File><Name>sil_euro_latin.css</Name><FileType>.css</FileType></File>`,
    `  <File><Name>welcome\\kb.css</Name><FileType>.css</FileType></File>`,
    `</Files></Package>`,
  ].join("\n");

  async function load() {
    const vfs = createVirtualFS();
    const { fetchImpl } = makeMockFetch({
      [sourceUrl(euroLatinKb, "sil_euro_latin.kmn")]: { ok: true, status: 200, body: kmnMinimal },
      [sourceUrl(euroLatinKb, "sil_euro_latin.kps")]: { ok: true, status: 200, body: kps },
      [sourceUrl(euroLatinKb, "sil_euro_latin.css")]: { ok: true, status: 200, body: ".kmw-keyboard-sil_euro_latin {}" },
      [sourceUrl(euroLatinKb, "welcome/kb.css")]: { ok: true, status: 200, body: "body { margin: 0 }" },
    });
    const result = await fetchKeyboardSourceToVfs(euroLatinKb, vfs, { proxyBase: PROXY, fetchImpl });
    return { vfs, result };
  }

  it("writes the keyboard's own stylesheet at source/, never under its release path", async () => {
    const { vfs } = await load();
    expect(vfs.get("source/sil_euro_latin.css")).toBeDefined();
    expect(vfs.list("").filter((p) => p.startsWith("sil/"))).toEqual([]);
  });

  it("does not write a welcome page's stylesheet into the VFS", async () => {
    const { vfs } = await load();
    expect(vfs.get("source/welcome/kb.css")).toBeUndefined();
  });

  it("still reports both stylesheets, keyed under source/, for the OSK frame's own filter", async () => {
    const { result } = await load();
    expect(result.stylesheets.map((s) => s.vfsPath)).toEqual(["source/sil_euro_latin.css", "source/welcome/kb.css"]);
  });
});

describe("releasePathToVfsKey", () => {
  it("keys a file in the keyboard's own source/ as source/<rest>", () => {
    expect(releasePathToVfsKey("release/sil/sil_euro_latin/source/a.css", "release/sil/sil_euro_latin")).toBe("source/a.css");
    expect(releasePathToVfsKey("release/sil/sil_euro_latin/source/fonts/b.ttf", "release/sil/sil_euro_latin")).toBe(
      "source/fonts/b.ttf",
    );
  });

  it("keeps shared and other-folder files release-relative", () => {
    expect(releasePathToVfsKey("release/shared/fonts/x/F.ttf", "release/sil/sil_euro_latin")).toBe("shared/fonts/x/F.ttf");
    expect(releasePathToVfsKey("release/sil/sil_euro_latin_extra/source/a.css", "release/sil/sil_euro_latin")).toBe(
      "sil/sil_euro_latin_extra/source/a.css",
    );
  });
});

// ---------------------------------------------------------------------------
// Open mode: keepKps (spec 111)
// ---------------------------------------------------------------------------

describe("fetchKeyboardSourceToVfs — keepKps (Open mode)", () => {
  const KPS = [
    "<Package>\r\n",
    "  <Files>\r\n",
    "    <File>\r\n      <Name>..\\build\\sil_euro_latin.kmx</Name>\r\n    </File>\r\n",
    "    <File>\r\n      <Name>..\\build\\other.js</Name>\r\n    </File>\r\n",
    "    <File>\r\n      <Name>..\\build\\readme.txt</Name>\r\n    </File>\r\n",
    "  </Files>\r\n",
    "</Package>\r\n",
  ].join("");

  const responses = {
    [sourceUrl(euroLatinKb, "sil_euro_latin.kmn")]: { ok: true, status: 200, body: kmnMinimal },
    [sourceUrl(euroLatinKb, "sil_euro_latin.kps")]: { ok: true, status: 200, body: KPS },
  };

  it("keeps the .kps in the VFS and points build entries at the staged paths", async () => {
    const vfs = createVirtualFS();
    const { fetchImpl } = makeMockFetch(responses);
    await fetchKeyboardSourceToVfs(euroLatinKb, vfs, { proxyBase: PROXY, fetchImpl, keepKps: true });
    const kps = vfs.get("source/sil_euro_latin.kps")?.content as string;
    expect(kps).toContain("<Name>..\\build\\sil_euro_latin.kmx</Name>");
    expect(kps).toContain("<Name>..\\build\\sil_euro_latin.js</Name>");
    expect(kps).toContain("<Name>..\\build\\readme.txt</Name>");
    // Everything but the one rewritten value is byte-identical, CRLF included.
    expect(kps).toBe(KPS.replace("other.js", "sil_euro_latin.js"));
  });

  it("does not write the .kps without the flag (Copy)", async () => {
    const vfs = createVirtualFS();
    const { fetchImpl } = makeMockFetch(responses);
    await fetchKeyboardSourceToVfs(euroLatinKb, vfs, { proxyBase: PROXY, fetchImpl });
    expect(vfs.get("source/sil_euro_latin.kps")).toBeUndefined();
  });

  // The opened keyboard's .kps ships unchanged, so every file it lists inside
  // source/ must come along — a flat welcome page's images and readme.htm
  // were left behind (the keyboard `way` lost both).
  describe("carries every file the .kps lists inside source/", () => {
    const LISTED_KPS = [
      "<Package>\r\n",
      "  <Options>\r\n    <ReadMeFile>readme.htm</ReadMeFile>\r\n    <WelcomeFile>welcome.htm</WelcomeFile>\r\n  </Options>\r\n",
      "  <Files>\r\n",
      "    <File>\r\n      <Name>..\\build\\sil_euro_latin.kmx</Name>\r\n    </File>\r\n",
      "    <File>\r\n      <Name>welcome.htm</Name>\r\n    </File>\r\n",
      "    <File>\r\n      <Name>readme.htm</Name>\r\n    </File>\r\n",
      "    <File>\r\n      <Name>Chart_.png</Name>\r\n    </File>\r\n",
      "    <File>\r\n      <Name>..\\LICENSE.md</Name>\r\n    </File>\r\n",
      "    <File>\r\n      <Name>..\\..\\..\\shared\\fonts\\x.ttf</Name>\r\n    </File>\r\n",
      "  </Files>\r\n",
      "</Package>\r\n",
    ].join("");
    const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 9]);
    const README = "<html><body>readme</body></html>";
    const listed = {
      [sourceUrl(euroLatinKb, "sil_euro_latin.kmn")]: { ok: true, status: 200, body: kmnMinimal },
      [sourceUrl(euroLatinKb, "sil_euro_latin.kps")]: { ok: true, status: 200, body: LISTED_KPS },
      [sourceUrl(euroLatinKb, "welcome.htm")]: { ok: true, status: 200, body: '<html><img src="Chart_.png"></html>' },
      [sourceUrl(euroLatinKb, "readme.htm")]: { ok: true, status: 200, body: README },
      [sourceUrl(euroLatinKb, "Chart_.png")]: { ok: true, status: 200, body: PNG },
    };

    it("carries readme.htm as text", async () => {
      const vfs = createVirtualFS();
      const { fetchImpl } = makeMockFetch(listed);
      await fetchKeyboardSourceToVfs(euroLatinKb, vfs, { proxyBase: PROXY, fetchImpl, keepKps: true });
      expect(vfs.get("source/readme.htm")?.content).toBe(README);
    });

    it("carries an image beside a flat welcome page, byte-exact and flagged binary", async () => {
      const vfs = createVirtualFS();
      const { fetchImpl } = makeMockFetch(listed);
      const result = await fetchKeyboardSourceToVfs(euroLatinKb, vfs, { proxyBase: PROXY, fetchImpl, keepKps: true });
      const entry = vfs.get("source/Chart_.png");
      expect(entry?.isBinary).toBe(true);
      expect(Array.from(entry?.content as Uint8Array)).toEqual(Array.from(PNG));
      expect(result.filesLoaded).toContain("source/Chart_.png");
    });

    it("never fetches a listed file outside source/ through this rule", async () => {
      const vfs = createVirtualFS();
      const { fetchImpl, calls } = makeMockFetch(listed);
      await fetchKeyboardSourceToVfs(euroLatinKb, vfs, { proxyBase: PROXY, fetchImpl, keepKps: true });
      expect(calls.some((u) => u.includes("/build/"))).toBe(false);
      expect(vfs.list().some((p) => p.includes(".."))).toBe(false);
    });

    it("warns, and does not throw, when a listed file is missing", async () => {
      const vfs = createVirtualFS();
      const { [sourceUrl(euroLatinKb, "Chart_.png")]: _gone, ...withoutPng } = listed;
      const { fetchImpl } = makeMockFetch(withoutPng);
      const result = await fetchKeyboardSourceToVfs(euroLatinKb, vfs, { proxyBase: PROXY, fetchImpl, keepKps: true });
      expect(vfs.get("source/Chart_.png")).toBeUndefined();
      expect(result.warnings.some((w) => w.includes("Chart_.png"))).toBe(true);
    });

    it("carries none of them on Copy", async () => {
      const vfs = createVirtualFS();
      const { fetchImpl } = makeMockFetch(listed);
      await fetchKeyboardSourceToVfs(euroLatinKb, vfs, { proxyBase: PROXY, fetchImpl });
      expect(vfs.get("source/readme.htm")).toBeUndefined();
      expect(vfs.get("source/Chart_.png")).toBeUndefined();
    });
  });
});
