// The touch step's placement edits through the write port, on the fake adapter: what the
// update realization writes, what the copy realization records, and when the caller's
// follow-up runs. No component, no store, no apply host.

import { describe, expect, it, vi } from "vitest";
import type { MechanismRef, TouchAssignment } from "@keyboard-studio/contracts";
import { createFakeEditPort } from "../../lib/editPort/fakeEditPort.ts";
import type { TouchKeyRestoreEntry } from "../../stores/openUndoStore.ts";
import type { TouchCasePair } from "./touchAssignmentDraft.ts";
import { casePairEdit, deleteMethodEdit, placeEdit, restoreMethodEdit, type TouchPlacementDeps } from "./touchPlacementEdits.ts";

const longpress = (char: string, hostKey = "K_A", layer = "default"): MechanismRef => ({
  patternId: "longpress_alternates",
  slotValues: { hostKey, char, layer },
});

function deps(): TouchPlacementDeps & { draft: () => Map<string, TouchAssignment>; placed: string[][] } {
  let draft = new Map<string, TouchAssignment>();
  const placed: string[][] = [];
  return {
    label: "touch layout edit",
    setCharTouch: (u) => {
      draft = typeof u === "function" ? u(draft) : u;
    },
    markSessionPlaced: (chars) => placed.push([...chars]),
    draft: () => draft,
    placed,
  };
}

describe("placeEdit", () => {
  it("update: one `touch` change carrying the assignments; the draft is not touched", () => {
    const d = deps();
    const port = createFakeEditPort({ mode: "update" });
    const onHeld = vi.fn();
    expect(port.applyNow(placeEdit([{ char: "ä", ref: longpress("ä") }, { char: "ö", ref: longpress("ö") }], d), onHeld)).toBe("applied");
    expect(port.changes).toHaveLength(1);
    const change = port.changes[0];
    expect(change?.kind).toBe("touch");
    expect(change?.kind === "touch" && "assignments" in change.edit ? change.edit.assignments.map((a) => a.target) : []).toEqual(["ä", "ö"]);
    expect(change?.kind === "touch" && change.label).toBe("touch layout edit");
    expect(d.draft().size).toBe(0);
    expect(d.placed).toEqual([["ä", "ö"]]);
    expect(onHeld).toHaveBeenCalledOnce();
  });

  it("copy: the placements go into the draft and nothing is written or marked placed", () => {
    const d = deps();
    const port = createFakeEditPort({ mode: "copy" });
    const onHeld = vi.fn();
    expect(port.applyNow(placeEdit([{ char: "ä", ref: longpress("ä") }], d), onHeld)).toBe("applied");
    expect([...d.draft().keys()]).toEqual(["ä"]);
    expect(port.changes).toEqual([]);
    expect(d.placed).toEqual([]);
    expect(onHeld).toHaveBeenCalledOnce();
  });

  it("update, asked first: nothing follows until the author agrees; a decline runs nothing", () => {
    const d = deps();
    const port = createFakeEditPort({ mode: "update", script: ["pending", "pending"] });
    const onHeld = vi.fn();
    expect(port.applyNow(placeEdit([{ char: "ä", ref: longpress("ä") }], d), onHeld)).toBe("pending");
    expect(onHeld).not.toHaveBeenCalled();
    expect(d.placed).toEqual([]);
    port.settlePending("applied");
    expect(onHeld).toHaveBeenCalledOnce();
    expect(d.placed).toEqual([["ä"]]);

    const declined = vi.fn();
    port.applyNow(placeEdit([{ char: "ö", ref: longpress("ö") }], d), declined);
    port.settlePending("failed");
    expect(declined).not.toHaveBeenCalled();
    expect(d.placed).toEqual([["ä"]]);
  });

  it("update, refused: the follow-up never runs", () => {
    const d = deps();
    const port = createFakeEditPort({ mode: "update", script: ["failed"] });
    const onHeld = vi.fn();
    expect(port.applyNow(placeEdit([{ char: "ä", ref: longpress("ä") }], d), onHeld)).toBe("failed");
    expect(onHeld).not.toHaveBeenCalled();
    expect(d.placed).toEqual([]);
  });

  it("update with nothing real to write is held without a write (the follow-up still runs)", () => {
    const d = deps();
    const port = createFakeEditPort({ mode: "update" });
    const onHeld = vi.fn();
    expect(port.applyNow(placeEdit([{ char: "ö", ref: { patternId: "touch_inherited" } }], d), onHeld)).toBe("unchanged");
    expect(port.changes).toEqual([]);
    expect(d.placed).toEqual([]);
    expect(onHeld).toHaveBeenCalledOnce();
  });

  it("a caller's own copy realization replaces the default one", () => {
    const d = deps();
    const port = createFakeEditPort({ mode: "copy" });
    const onHeld = vi.fn();
    expect(port.applyNow(placeEdit([{ char: "ä", ref: longpress("ä") }], d, () => "failed"), onHeld)).toBe("failed");
    expect(d.draft().size).toBe(0);
    expect(onHeld).not.toHaveBeenCalled();
  });
});

describe("casePairEdit", () => {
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

  it("update: writes the capital as its own change, without consulting the draft", () => {
    const d = deps();
    const port = createFakeEditPort({ mode: "update" });
    port.applyNow(casePairEdit(proposal, d));
    const change = port.changes[0];
    expect(change?.kind === "touch" && "assignments" in change.edit ? change.edit.assignments.map((a) => a.target) : []).toEqual(["Ä"]);
  });

  it("copy: accepted against the draft as it is when the updater runs (stale base is a no-op, the follow-up still runs)", () => {
    const d = deps();
    const port = createFakeEditPort({ mode: "copy" });
    const onHeld = vi.fn();
    port.applyNow(casePairEdit(proposal, d), onHeld);
    expect(d.draft().size).toBe(0);
    expect(onHeld).toHaveBeenCalledOnce();

    d.setCharTouch(() => new Map([["ä", { scope: "individual", target: "ä", modality: "touch", mechanisms: [baseRef], source: "user" } as TouchAssignment]]));
    port.applyNow(casePairEdit(proposal, d));
    expect(d.draft().get("Ä")?.mechanisms).toHaveLength(1);
  });
});

describe("deleteMethodEdit, restoreMethodEdit", () => {
  const entries = [{ id: "phone:default:K_B" }] as unknown as TouchKeyRestoreEntry[];

  it("delete: update writes removeIds, copy deletes in the overlay", () => {
    const deleteTouchKey = vi.fn();
    const update = createFakeEditPort({ mode: "update" });
    update.applyNow(deleteMethodEdit("phone:default:K_B", { label: "l", deleteTouchKey, unreadable: false }));
    expect(update.changes).toEqual([{ kind: "touch", edit: { removeIds: ["phone:default:K_B"] }, label: "l" }]);
    expect(deleteTouchKey).not.toHaveBeenCalled();

    const copy = createFakeEditPort({ mode: "copy" });
    expect(copy.applyNow(deleteMethodEdit("phone:default:K_B", { label: "l", deleteTouchKey, unreadable: false }))).toBe("applied");
    expect(deleteTouchKey).toHaveBeenCalledWith("phone:default:K_B");
  });

  it("delete on copy is refused while the touch file is unreadable", () => {
    const deleteTouchKey = vi.fn();
    const copy = createFakeEditPort({ mode: "copy" });
    expect(copy.applyNow(deleteMethodEdit("x", { label: "l", deleteTouchKey, unreadable: true }))).toBe("failed");
    expect(deleteTouchKey).not.toHaveBeenCalled();
  });

  it("restore: update writes the saved keys back; with nothing saved there is nothing to write; copy restores in the overlay", () => {
    const restoreTouchKey = vi.fn();
    const update = createFakeEditPort({ mode: "update" });
    update.applyNow(restoreMethodEdit("m", entries, { label: "l", restoreTouchKey }));
    expect(update.changes).toEqual([{ kind: "touch", edit: { restoreKeys: entries, ids: ["m"] }, label: "l" }]);
    expect(update.applyNow(restoreMethodEdit("m", undefined, { label: "l", restoreTouchKey }))).toBe("failed");
    expect(update.changes).toHaveLength(1);

    const copy = createFakeEditPort({ mode: "copy" });
    copy.applyNow(restoreMethodEdit("m", undefined, { label: "l", restoreTouchKey }));
    expect(restoreTouchKey).toHaveBeenCalledWith("m");
  });
});
