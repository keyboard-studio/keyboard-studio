// Pins the Track 1 OSK step's result against the real output projection: the
// `osk-layout` decision is recorded, the working copy is serialized, and the
// test asserts on the `.kvks` inside the output bundle.

import { describe, it, expect, vi, beforeEach } from "vitest";
import { createVirtualFS } from "@keyboard-studio/contracts";
import { makeStartKeyboard } from "@keyboard-studio/contracts/fixtures";
import { parseKmn } from "@keyboard-studio/engine";
import { useWorkingCopyStore } from "../stores/workingCopyStore.ts";
import { completeOskStep } from "./oskStepCompletion.ts";
import { serializeWorkingCopy } from "./serializeWorkingCopy.ts";
import type { VirtualFS } from "@keyboard-studio/contracts";

let capturedVfs: VirtualFS | null = null;
vi.mock("./services.ts", () => ({
  getToZip: vi.fn(async () => async (vfs: VirtualFS) => {
    capturedVfs = vfs;
    return new Uint8Array([9, 9, 9]);
  }),
  getPatternLibraryService: vi.fn(() => ({ getById: vi.fn(async () => undefined) })),
}));

const KMN = ["store(&VERSION) '10.0'", "begin Unicode > use(main)", "", "group(main) using keys", "+ [K_A] > 'a'", ""].join("\n");
const kvks = (label: string): string =>
  `<visualkeyboard>\n<header><version>10.0</version></header>\n<encoding name="unicode" fontname="Arial">\n<layer shift="">\n<key vkey="K_A">${label}</key>\n</layer>\n</encoding>\n</visualkeyboard>`;

describe("serializeWorkingCopy: the OSK step's osk-layout decision", () => {
  beforeEach(() => {
    capturedVfs = null;
    useWorkingCopyStore.getState().reset();
  });

  // The OSK step's result is not projected into the .kvks; pending the single-producer .kvks design.
  it.fails("reaches source/<id>.kvks in the output bundle", async () => {
    const { ir } = parseKmn(KMN, "test_kb");
    const vfs = createVirtualFS([
      { path: "source/test_kb.kmn", content: KMN, isBinary: false },
      { path: "source/test_kb.kvks", content: kvks("a"), isBinary: false },
    ]);
    const base = makeStartKeyboard({
      id: "test_kb", path: "release/test/test_kb", script: "Latn", targets: ["windows"],
      displayName: "Test KB", version: "1.0", sourceUrl: "https://example.invalid/test_kb", languages: ["en"],
    });
    useWorkingCopyStore.getState().instantiateFromStart(base, { vfs, ir });

    completeOskStep({ kvksXml: kvks("EDITED") });
    expect(await serializeWorkingCopy()).not.toBeNull();

    const out = capturedVfs!.get("source/test_kb.kvks")?.content as string;
    expect(out).toContain(">EDITED</key>");
  });
});
