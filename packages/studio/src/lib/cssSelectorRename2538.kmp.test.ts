// Issue #2538 regression: adapting/copying a keyboard under a new id must
// ship its `.kmw-keyboard-<id>` stylesheet — renamed, same selector count,
// none dropped, none left under the old id — in the actual downloads.
//
// Two starting states, because they take different code paths:
//   1. Track 1: the scaffolder already renamed every file to the new id, so
//      the working-copy VFS lives under `source/<newId>.*` while the store's
//      start keyboard is still the base. The projection must not regenerate
//      a thin descriptor under the base id and let the rename pass clobber
//      the scaffolded one — that dropped the .css/.js/.kvk from the .kmp.
//   2. Adapt: the VFS still lives under `source/<startId>.*` and the
//      projection's rename pass rewrites the selectors itself.
//
// Node environment: the .kmp packager (kmc-package -> JSZip) rejects the
// Uint8Arrays the jsdom realm hands it, an environment artifact that does
// not exist in a browser or in Node.
// @vitest-environment node

import { beforeEach, describe, expect, it } from "vitest";
import { unzipSync, strFromU8 } from "fflate";
import { createVirtualFS, type StartKeyboard, type VirtualFS } from "@keyboard-studio/contracts";
import { parseKmn } from "@keyboard-studio/engine";
import { buildKpsContent } from "../../../engine/src/package-descriptor/index.ts";
import { useWorkingCopyStore } from "../stores/workingCopyStore.ts";
import { buildKmpForDownload, buildSourceZipForDownload } from "./buildOutputBundle.ts";

const OLD_ID = "sil_cameroon_qwerty";
const NEW_ID = "my_cameroon_qwerty";

// The selector shapes the real sil_cameroon_qwerty.css uses (issue #2538):
// :not(.desktop), the ~ #kmw-popup-keys sibling, .web/.osk descendants, and
// the .desktop compound. Six scoped selectors in total.
function cssFor(id: string): string {
  return [
    `.kmw-keyboard-${id}:not(.desktop) .kmw-key-default:not(.kmw-key-touched),`,
    `.kmw-keyboard-${id}:not(.desktop) ~ #kmw-popup-keys:not(.kmw-key-touched) { background: red; }`,
    `.web .kmw-keyboard-${id} #default-K_COLON,`,
    `.osk .kmw-keyboard-${id} #default-K_COLON { color: blue; }`,
    `.desktop.kmw-keyboard-${id} .kmw-key-default:not(.kmw-key-touched) { color: green; }`,
    `.kmw-keyboard-${id} .kmw-key-layer-group { color: black; }`,
    "",
  ].join("\n");
}
const SELECTOR_COUNT = 6;

function kmnFor(id: string): string {
  return [
    "store(&VERSION) '10.0'",
    "store(&NAME) 'My Cameroon QWERTY'",
    "store(&TARGETS) 'any'",
    `store(&VISUALKEYBOARD) '${id}.kvks'`,
    `store(&KMW_EMBEDCSS) '${id}.css'`,
    "begin Unicode > use(main)",
    "group(main) using keys",
    "+ 'a' > 'b'",
    "",
  ].join("\n");
}

function kvksFor(id: string): string {
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    "<visualkeyboard>",
    "  <header>",
    "    <version>10.0</version>",
    `    <kbdname>${id}</kbdname>`,
    "    <flags><key102/></flags>",
    "  </header>",
    '  <encoding name="unicode" fontname="Andika" fontsize="-12">',
    '    <layer shift="LC">',
    '      <key vkey="K_A">a</key>',
    "    </layer>",
    "  </encoding>",
    "</visualkeyboard>",
    "",
  ].join("\n");
}

/**
 * A VFS whose keyboard files all live under `id`. `descriptor` mirrors the
 * track: the scaffolder generates one (Track 1), the adapt loader
 * deliberately never fetches the base's `.kps`, so the projection generates
 * it — and that generated descriptor must still list the stylesheet.
 */
function vfsUnder(id: string, descriptor = true): VirtualFS {
  const kmn = kmnFor(id);
  return createVirtualFS([
    { path: `source/${id}.kmn`, content: kmn, isBinary: false },
    { path: `source/${id}.css`, content: cssFor(id), isBinary: false },
    { path: `source/${id}.kvks`, content: kvksFor(id), isBinary: false },
    ...(descriptor
      ? [
          {
            path: `source/${id}.kps`,
            content: buildKpsContent(id, { displayName: "My Cameroon QWERTY" }, kmn, "1.0", [], undefined, [
              `${id}.css`,
            ]),
            isBinary: false,
          },
        ]
      : []),
    { path: "source/welcome/welcome.htm", content: "<html><body>welcome</body></html>", isBinary: false },
    { path: "source/readme.htm", content: "<html><body>readme</body></html>", isBinary: false },
    { path: "LICENSE.md", content: "MIT\n", isBinary: false },
  ]);
}

const BASE: StartKeyboard = {
  id: OLD_ID,
  path: `release/sil/${OLD_ID}`,
  script: "Latn",
  targets: ["any"],
  displayName: "SIL Cameroon QWERTY",
  version: "1.0",
};

const count = (text: string, needle: string): number => text.split(needle).length - 1;

function expectRenamedCss(css: string): void {
  expect(count(css, `.kmw-keyboard-${OLD_ID}`)).toBe(0);
  expect(count(css, `.kmw-keyboard-${NEW_ID}`)).toBe(SELECTOR_COUNT);
}

beforeEach(() => {
  useWorkingCopyStore.getState().reset();
});

describe("issue #2538: .kmw-keyboard-<id> selectors survive the download path", () => {
  it("Track 1 (VFS scaffolded under the new id): .kmp and .zip carry the renamed .css, .js and .kvk", async () => {
    const vfs = vfsUnder(NEW_ID);
    useWorkingCopyStore.getState().instantiateFromStart(BASE, {
      vfs,
      ir: parseKmn(kmnFor(NEW_ID), NEW_ID).ir,
    });
    useWorkingCopyStore.getState().setIdentity({ keyboardId: NEW_ID, displayName: "My Cameroon QWERTY" });

    const kmp = await buildKmpForDownload();
    expect(kmp).not.toBeNull();
    const members = unzipSync(kmp!.bytes);
    // .kmp members are flattened to basename; membership is the descriptor's
    // <Files> list, so a missing member means the descriptor lost the entry.
    expect(Object.keys(members)).toContain(`${NEW_ID}.css`);
    expect(Object.keys(members)).toContain(`${NEW_ID}.js`);
    expect(Object.keys(members)).toContain(`${NEW_ID}.kvk`);
    expectRenamedCss(strFromU8(members[`${NEW_ID}.css`]!));
    // The compiled .js embeds the stylesheet: same rename, same count.
    expectRenamedCss(strFromU8(members[`${NEW_ID}.js`]!));

    const zip = await buildSourceZipForDownload();
    expect(zip).not.toBeNull();
    const zipMembers = unzipSync(zip!.bytes);
    expect(zipMembers[`source/${NEW_ID}.css`]).toBeDefined();
    expectRenamedCss(strFromU8(zipMembers[`source/${NEW_ID}.css`]!));
  });

  it("adapt (VFS under the start id, no descriptor): rename rewrites every selector and the generated descriptor lists the .css", async () => {
    const vfs = vfsUnder(OLD_ID, false);
    useWorkingCopyStore.getState().instantiateFromExisting(BASE, {
      vfs,
      ir: parseKmn(kmnFor(OLD_ID), OLD_ID).ir,
    });
    useWorkingCopyStore.getState().setIdentity({ keyboardId: NEW_ID, displayName: "My Cameroon QWERTY" });

    const zip = await buildSourceZipForDownload();
    expect(zip).not.toBeNull();
    const members = unzipSync(zip!.bytes);
    expect(members[`source/${OLD_ID}.css`]).toBeUndefined();
    expect(members[`source/${NEW_ID}.css`]).toBeDefined();
    expectRenamedCss(strFromU8(members[`source/${NEW_ID}.css`]!));

    const kmp = await buildKmpForDownload();
    expect(kmp).not.toBeNull();
    const kmpMembers = unzipSync(kmp!.bytes);
    expect(Object.keys(kmpMembers)).toContain(`${NEW_ID}.css`);
    expect(Object.keys(kmpMembers)).toContain(`${NEW_ID}.js`);
    expect(Object.keys(kmpMembers)).toContain(`${NEW_ID}.kvk`);
    expectRenamedCss(strFromU8(kmpMembers[`${NEW_ID}.css`]!));
  });

  it("adapt with a double-quoted &KMW_EMBEDCSS naming a non-id stylesheet: generated descriptor still lists it", async () => {
    // The stylesheet ref must come from the canonical header-store parser,
    // not a single-quote regex: a double-quoted store naming a stylesheet
    // that is NOT the id-named sibling has no fallback to catch a miss.
    const kmn = kmnFor(OLD_ID).replace(
      `store(&KMW_EMBEDCSS) '${OLD_ID}.css'`,
      'store(&KMW_EMBEDCSS) "custom.css"',
    );
    const vfs = createVirtualFS([
      { path: `source/${OLD_ID}.kmn`, content: kmn, isBinary: false },
      { path: "source/custom.css", content: cssFor(OLD_ID), isBinary: false },
      { path: `source/${OLD_ID}.kvks`, content: kvksFor(OLD_ID), isBinary: false },
      { path: "source/welcome/welcome.htm", content: "<html><body>welcome</body></html>", isBinary: false },
      { path: "source/readme.htm", content: "<html><body>readme</body></html>", isBinary: false },
      { path: "LICENSE.md", content: "MIT\n", isBinary: false },
    ]);
    useWorkingCopyStore.getState().instantiateFromExisting(BASE, {
      vfs,
      ir: parseKmn(kmn, OLD_ID).ir,
    });
    useWorkingCopyStore.getState().setIdentity({ keyboardId: NEW_ID, displayName: "My Cameroon QWERTY" });

    const kmp = await buildKmpForDownload();
    expect(kmp).not.toBeNull();
    const kmpMembers = unzipSync(kmp!.bytes);
    expect(Object.keys(kmpMembers)).toContain("custom.css");
    expectRenamedCss(strFromU8(kmpMembers["custom.css"]!));
  });
});
