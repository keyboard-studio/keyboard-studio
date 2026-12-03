// The touch step's placement rules, as pure functions over the draft: the tests that used
// to render TouchGallery (apply twice, key order, the inherited placeholder, sibling
// dedupe, removing one chip) now run on the module that owns the rules.

import { describe, expect, it } from "vitest";
import type { MechanismRef, TouchAssignment } from "@keyboard-studio/contracts";
import type { TouchCasePair } from "./touchAssignmentDraft.ts";
import {
  acceptCasePair,
  appendMechanism,
  assignmentsToWrite,
  buildTouchMechanismRef,
  casePairPlacement,
  mechanismRefEquals,
  placeMechanisms,
  removeMechanism,
  siblingPlacements,
  siblingsToPlace,
  stripBulkMembers,
  type TouchDraft,
} from "./touchAssignmentDraft.ts";

const longpress = (char: string, hostKey = "K_A", layer = "default"): MechanismRef => ({
  patternId: "longpress_alternates",
  slotValues: { hostKey, char, layer },
});
const inherited: MechanismRef = { patternId: "touch_inherited" };
const assignment = (target: string, ...mechanisms: MechanismRef[]): TouchAssignment => ({
  scope: "individual",
  target,
  modality: "touch",
  mechanisms,
  source: "user",
});
const draftOf = (...entries: TouchAssignment[]): TouchDraft => new Map(entries.map((a) => [a.target, a]));

describe("appendMechanism", () => {
  it("creates a single-mechanism assignment for a new character", () => {
    const next = appendMechanism(new Map(), "ä", longpress("ä"));
    expect(next.get("ä")).toEqual(assignment("ä", longpress("ä")));
  });

  it("appends a second, different method (multi-method per character)", () => {
    const first = longpress("ä");
    const second: MechanismRef = { patternId: "multitap", slotValues: { hostKey: "K_A", char: "ä", layer: "default" } };
    const next = appendMechanism(appendMechanism(new Map(), "ä", first), "ä", second);
    expect(next.get("ä")?.mechanisms).toEqual([first, second]);
  });

  it("applying the identical method and host key twice yields ONE mechanism", () => {
    const once = appendMechanism(new Map(), "ä", longpress("ä"));
    const twice = appendMechanism(once, "ä", longpress("ä"));
    expect(twice.get("ä")?.mechanisms).toHaveLength(1);
  });

  it("dedupes a ref whose slotValues have a different key order", () => {
    const stored: MechanismRef = { patternId: "longpress_alternates", slotValues: { layer: "default", char: "ä", hostKey: "K_A" } };
    const next = appendMechanism(draftOf(assignment("ä", stored)), "ä", longpress("ä"));
    expect(next.get("ä")?.mechanisms).toHaveLength(1);
  });

  it("treats an absent layer as the default layer", () => {
    const legacy: MechanismRef = { patternId: "longpress_alternates", slotValues: { hostKey: "K_A", char: "ä" } };
    expect(mechanismRefEquals(legacy, longpress("ä"))).toBe(true);
    expect(mechanismRefEquals(legacy, longpress("ä", "K_A", "shift"))).toBe(false);
  });

  it("a real method REPLACES an inherited-only placeholder", () => {
    const next = appendMechanism(draftOf(assignment("ä", inherited)), "ä", longpress("ä"));
    expect(next.get("ä")?.mechanisms).toEqual([longpress("ä")]);
  });

  it("touch_inherited never joins a character that already has a real method", () => {
    const start = draftOf(assignment("ä", longpress("ä")));
    const next = appendMechanism(start, "ä", inherited);
    expect(next.get("ä")?.mechanisms).toEqual([longpress("ä")]);
  });

  it("returns a new Map and leaves the input untouched", () => {
    const start = draftOf(assignment("ä", longpress("ä")));
    const next = appendMechanism(start, "ö", longpress("ö"));
    expect(next).not.toBe(start);
    expect([...start.keys()]).toEqual(["ä"]);
  });
});

describe("assignmentsToWrite", () => {
  it("dedupes a batch against itself and writes only real methods", () => {
    const written = assignmentsToWrite([
      { char: "ä", ref: longpress("ä") },
      { char: "ä", ref: longpress("ä") },
      { char: "ö", ref: inherited },
    ]);
    expect(written.map((a) => [a.target, a.mechanisms.length])).toEqual([["ä", 1]]);
  });

  it("is empty when nothing real is placed", () => {
    expect(assignmentsToWrite([{ char: "ö", ref: inherited }])).toEqual([]);
  });
});

describe("placeMechanisms, removeMechanism", () => {
  it("places in order, each through the append rule", () => {
    const next = placeMechanisms(new Map(), [
      { char: "ä", ref: longpress("ä") },
      { char: "ä", ref: longpress("ä") },
      { char: "ö", ref: longpress("ö") },
    ]);
    expect([...next.keys()]).toEqual(["ä", "ö"]);
    expect(next.get("ä")?.mechanisms).toHaveLength(1);
  });

  it("removes exactly the one mechanism at that index; the last one drops the character", () => {
    const a = longpress("ä");
    const b: MechanismRef = { patternId: "multitap", slotValues: { hostKey: "K_A", char: "ä", layer: "default" } };
    const start = draftOf(assignment("ä", a, b));
    const one = removeMechanism(start, "ä", 0);
    expect(one.get("ä")?.mechanisms).toEqual([b]);
    expect(removeMechanism(one, "ä", 0).has("ä")).toBe(false);
  });

  it("removing from an absent character returns the draft itself", () => {
    const start = draftOf(assignment("ä", longpress("ä")));
    expect(removeMechanism(start, "x", 0)).toBe(start);
  });
});

describe("stripBulkMembers", () => {
  it("strips only the longpress on that host key, keeping any other method", () => {
    const multitap: MechanismRef = { patternId: "multitap", slotValues: { hostKey: "K_A", char: "á", layer: "default" } };
    const start = draftOf(assignment("á", longpress("á"), multitap), assignment("à", longpress("à")), assignment("é", longpress("é", "K_E")));
    const next = stripBulkMembers(start, ["á", "à", "é"], "K_A");
    expect(next.get("á")?.mechanisms).toEqual([multitap]);
    expect(next.has("à")).toBe(false);
    expect(next.get("é")?.mechanisms).toHaveLength(1);
  });
});

describe("case pair", () => {
  const baseRef = longpress("ä", "K_A", "default");
  const proposal = {
    mechanism: "touch",
    originalChar: "ä",
    counterpart: "Ä",
    baseKey: "K_A",
    targetLayer: "shift",
    targetLayerLabel: "Shift",
    baseRef,
  } as unknown as TouchCasePair;

  it("re-points the base ref at the capital on the target layer", () => {
    expect(casePairPlacement(proposal)).toEqual({ char: "Ä", ref: longpress("Ä", "K_A", "shift") });
  });

  it("accepting places the capital while the base placement is still the same object", () => {
    const start = draftOf(assignment("ä", baseRef));
    const next = acceptCasePair(start, proposal);
    expect(next.get("Ä")?.mechanisms).toEqual([longpress("Ä", "K_A", "shift")]);
  });

  it("is stale, and changes nothing, once the base placement was replaced by an equal copy", () => {
    const start = draftOf(assignment("ä", longpress("ä")));
    expect(acceptCasePair(start, proposal)).toBe(start);
  });

  it("is stale when the base character is gone", () => {
    const start = new Map<string, TouchAssignment>();
    expect(acceptCasePair(start, proposal)).toBe(start);
  });
});

describe("sibling accents", () => {
  it("skips a sibling already produced on its host key and layer; the rest are the batch", () => {
    const start = draftOf(assignment("à", longpress("à", "K_A", "default")));
    const toPlace = siblingsToPlace(start, [
      { char: "à", baseKey: "K_A", layer: "default" },
      { char: "á", baseKey: "K_A", layer: "default" },
      { char: "À", baseKey: "K_A", layer: "shift" },
    ]);
    expect(toPlace.map((p) => p.char)).toEqual(["á", "À"]);
  });

  it("a sibling produced on another layer is not a duplicate", () => {
    const start = draftOf(assignment("à", longpress("à", "K_A", "shift")));
    expect(siblingsToPlace(start, [{ char: "à", baseKey: "K_A", layer: "default" }])).toHaveLength(1);
  });

  it("places each sibling as a longpress on its own layer", () => {
    const placements = siblingPlacements([
      { char: "á", baseKey: "K_A", layer: "default" },
      { char: "Á", baseKey: "K_A", layer: "shift" },
    ]);
    expect(placements).toEqual([
      { char: "á", ref: buildTouchMechanismRef("longpress_alternates", "K_A", "", "á", "default") },
      { char: "Á", ref: buildTouchMechanismRef("longpress_alternates", "K_A", "", "Á", "shift") },
    ]);
  });
});
