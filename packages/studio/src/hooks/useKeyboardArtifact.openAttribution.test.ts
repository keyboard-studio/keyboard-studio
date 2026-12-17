// useKeyboardArtifact — Open seeds the working copy's attribution from the
// opened keyboard's own package (spec 111 FR-012).
//
// The fetch runs BEFORE the working copy is instantiated, so at the moment the
// seed is decided `instantiationMode` is still null. The seed must key on the
// recorded Open choice, which is already known; keyed on the mode it never
// fired, and Output blocked the download of a keyboard whose `.kps` names its
// author and copyright holder.

import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import type { StartKeyboard, VirtualFS, KeyboardIR } from "@keyboard-studio/contracts";
import { makeTestIR, mixedDiagnosticsResult } from "@keyboard-studio/contracts/fixtures";

const mockIr = makeTestIR([]);

const KPS = `<?xml version="1.0" encoding="utf-8"?>
<Package>
  <Info>
    <Name URL="">Test Keyboard</Name>
    <Copyright URL="">Copyright © SIL</Copyright>
    <Author URL="">Sophia Ku</Author>
  </Info>
</Package>
`;

const mockEngine = {
  init: vi.fn(() => Promise.resolve()),
  isReady: vi.fn(() => true),
  compile: vi.fn((_vfs: VirtualFS, _keyboardId: string) => Promise.resolve(mixedDiagnosticsResult)),
  fetchKeyboardSourceToVfs: vi.fn((_startKeyboard: StartKeyboard, vfs: VirtualFS) => {
    vfs.set("source/test_kb.kmn", "store(&COPYRIGHT) 'Copyright © SIL'\n", false);
    vfs.set("source/test_kb.kps", KPS, false);
    return Promise.resolve({});
  }),
  parseKmn: vi.fn((_text: string, _id: string) => ({
    ir: mockIr,
    opaqueFeatures: [] as Array<{ feature: string; count: number }>,
  })),
  recognizePatterns: vi.fn((_ir: KeyboardIR) => ({ ir: mockIr, recognizedRatio: 0 })),
  parseTouchLayout: vi.fn(),
  stripDanglingAssetStores: vi.fn((kmn: string, _fs: VirtualFS) => ({ kmn, stripped: [] as string[] })),
  classifyRemovalCapabilities: vi.fn((_ir: KeyboardIR) => new Map()),
};

vi.mock("@keyboard-studio/engine", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@keyboard-studio/engine")>()),
  ...mockEngine,
}));

const baseKb: StartKeyboard = {
  id: "test_kb",
  path: "release/t/test_kb",
  script: "Latn",
  targets: ["windows"],
  displayName: "Test Keyboard",
  version: "1.0",
};

async function stores() {
  const { useWorkingCopyStore } = await import("../stores/workingCopyStore");
  const { useDecisionStore } = await import("../stores/decisionStore.ts");
  return { useWorkingCopyStore, useDecisionStore };
}

async function runFetch(): Promise<void> {
  const { useKeyboardArtifact } = await import("./useKeyboardArtifact");
  renderHook(() => useKeyboardArtifact(baseKb, null, null, null, { startDocs: "by-branch" }));
  await act(async () => {
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  });
  expect(mockEngine.fetchKeyboardSourceToVfs).toHaveBeenCalled();
}

beforeEach(async () => {
  const { useWorkingCopyStore, useDecisionStore } = await stores();
  useWorkingCopyStore.getState().reset();
  useDecisionStore.getState().reset();
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("useKeyboardArtifact — Open seeds attribution from the opened package", () => {
  it("seeds author and holder on Open, before the working copy is instantiated", async () => {
    const { useWorkingCopyStore, useDecisionStore } = await stores();
    useDecisionStore
      .getState()
      .recordAll([{ id: "authoring-track", value: "adapt", provenance: "asked", step: "open" }]);
    expect(useWorkingCopyStore.getState().instantiationMode).toBeNull();

    await runFetch();

    expect(useWorkingCopyStore.getState().attribution).toEqual({ authorName: "Sophia Ku", copyrightHolder: "SIL" });
  });

  it("does not seed when Open was not chosen", async () => {
    const { useWorkingCopyStore } = await stores();

    await runFetch();

    expect(useWorkingCopyStore.getState().attribution).toBeNull();
  });

  it("keeps an attribution the author already gave", async () => {
    const { useWorkingCopyStore, useDecisionStore } = await stores();
    useDecisionStore
      .getState()
      .recordAll([{ id: "authoring-track", value: "adapt", provenance: "asked", step: "open" }]);
    useWorkingCopyStore.getState().setAttribution({ authorName: "Ana", copyrightHolder: "Ana" });

    await runFetch();

    expect(useWorkingCopyStore.getState().attribution).toEqual({ authorName: "Ana", copyrightHolder: "Ana" });
  });
});
