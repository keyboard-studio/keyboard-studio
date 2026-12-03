// The write port: one result vocabulary, two adapters, a fake for tests.

import { afterEach, describe, expect, it, vi } from "vitest";
import { setOpenApplyNotifier, setOpenChangeApplier } from "../openApplyNotifier.ts";
import type { OpenApplyResult, OpenChange } from "../openApply/types.ts";
import { createEditPort } from "./createEditPort.ts";
import { createFakeEditPort } from "../../test/fakeEditPort.ts";
import { isHeld, outcomeOfApply } from "./outcome.ts";
import { afterOutcome, type Edit } from "./editPort.ts";

const change: OpenChange = { kind: "files", files: { "a.txt": "x" }, label: "test" };

function edit(copy: () => "applied" | "unchanged" | "failed" = () => "applied"): Edit & { copySpy: ReturnType<typeof vi.fn>; updateSpy: ReturnType<typeof vi.fn> } {
  const copySpy = vi.fn(copy);
  const updateSpy = vi.fn((): OpenChange | null => change);
  return { copy: copySpy, update: updateSpy, copySpy, updateSpy };
}

afterEach(() => {
  setOpenApplyNotifier(null);
  setOpenChangeApplier(() => ({ status: "failed", reason: "unset" }));
});

describe("outcomeOfApply", () => {
  it("keeps unchanged apart from applied, and never answers pending", () => {
    expect(outcomeOfApply({ status: "applied", changedPaths: [] })).toBe("applied");
    expect(outcomeOfApply({ status: "unchanged" })).toBe("unchanged");
    expect(outcomeOfApply({ status: "declined" })).toBe("failed");
    expect(outcomeOfApply({ status: "failed", reason: "x" })).toBe("failed");
    expect(outcomeOfApply({ status: "needs-consent", files: [] })).toBe("failed");
  });
  it("counts applied and unchanged as held", () => {
    expect(isHeld("applied")).toBe(true);
    expect(isHeld("unchanged")).toBe(true);
    expect(isHeld("pending")).toBe(false);
    expect(isHeld("failed")).toBe(false);
  });
});

describe("createEditPort", () => {
  it("runs only the copy realization when isUpdate is false", async () => {
    const applyOnOpen = vi.fn();
    const port = createEditPort({ applyOnOpen, isUpdate: () => false });
    const e = edit();
    expect(await port.apply(e)).toBe("applied");
    expect(e.copySpy).toHaveBeenCalledOnce();
    expect(e.updateSpy).not.toHaveBeenCalled();
    expect(applyOnOpen).not.toHaveBeenCalled();
  });

  it("runs only the update realization through the host when isUpdate is true", async () => {
    const applyOnOpen = vi.fn(async (): Promise<OpenApplyResult> => ({ status: "unchanged" }));
    const port = createEditPort({ applyOnOpen, isUpdate: () => true });
    const e = edit();
    expect(await port.apply(e)).toBe("unchanged");
    expect(applyOnOpen).toHaveBeenCalledWith(change);
    expect(e.copySpy).not.toHaveBeenCalled();
  });

  it("reads isUpdate at call time", async () => {
    let update = false;
    const applyOnOpen = vi.fn(async (): Promise<OpenApplyResult> => ({ status: "applied", changedPaths: ["a.txt"] }));
    const port = createEditPort({ applyOnOpen, isUpdate: () => update });
    expect(await port.apply(edit())).toBe("applied");
    expect(applyOnOpen).not.toHaveBeenCalled();
    update = true;
    expect(await port.apply(edit())).toBe("applied");
    expect(applyOnOpen).toHaveBeenCalledOnce();
  });

  it("answers failed, without calling the host, when the update realization builds nothing", async () => {
    const applyOnOpen = vi.fn();
    const port = createEditPort({ applyOnOpen, isUpdate: () => true });
    expect(await port.apply({ update: () => null, copy: () => "applied" })).toBe("failed");
    expect(applyOnOpen).not.toHaveBeenCalled();
  });

  it("an update realization that answers \"unchanged\" writes nothing and still counts as held", async () => {
    const applyOnOpen = vi.fn();
    const port = createEditPort({ applyOnOpen, isUpdate: () => true });
    const onUpdateHeld = vi.fn();
    const onHeld = vi.fn();
    const e: Edit = { update: () => "unchanged", copy: () => "applied", onUpdateHeld };
    expect(await port.apply(e)).toBe("unchanged");
    expect(port.applyNow(e, onHeld)).toBe("unchanged");
    expect(applyOnOpen).not.toHaveBeenCalled();
    expect(onUpdateHeld).toHaveBeenCalledTimes(2);
    expect(onHeld).toHaveBeenCalledOnce();
  });

  it("afterWrite runs only when the host wrote (applied), onFailed only on a failure, and neither on copy", async () => {
    const afterWrite = vi.fn();
    const onFailed = vi.fn();
    const results: OpenApplyResult[] = [
      { status: "applied", changedPaths: ["a.txt"] },
      { status: "unchanged" },
      { status: "failed", reason: "no" },
    ];
    const port = createEditPort({ applyOnOpen: async () => results.shift() ?? { status: "unchanged" }, isUpdate: () => true });
    const e: Edit = { update: () => change, copy: () => "applied", afterWrite, onFailed };
    await port.apply(e);
    await port.apply(e);
    await port.apply(e);
    expect(afterWrite).toHaveBeenCalledOnce();
    expect(onFailed).toHaveBeenCalledExactlyOnceWith("no");

    const copyPort = createEditPort({ applyOnOpen: vi.fn(), isUpdate: () => false });
    await copyPort.apply(e);
    expect(afterWrite).toHaveBeenCalledOnce();
  });

  it("applyNow: update writes through the seam and runs onHeld at once", () => {
    setOpenChangeApplier(() => ({ status: "applied", changedPaths: ["a.txt"] }));
    const port = createEditPort({ applyOnOpen: vi.fn(), isUpdate: () => true });
    const onHeld = vi.fn();
    expect(port.applyNow(edit(), onHeld)).toBe("applied");
    expect(onHeld).toHaveBeenCalledOnce();
  });

  it("applyNow: a change that needs consent is handed to the host and onHeld follows the agreement", () => {
    setOpenChangeApplier(() => ({ status: "needs-consent", files: ["a.txt"] }));
    const handed: Array<{ onApplied?: () => void }> = [];
    setOpenApplyNotifier((item) => handed.push(item));
    const port = createEditPort({ applyOnOpen: vi.fn(), isUpdate: () => true });
    const onHeld = vi.fn();
    expect(port.applyNow(edit(), onHeld)).toBe("pending");
    expect(onHeld).not.toHaveBeenCalled();
    handed[0]?.onApplied?.();
    expect(onHeld).toHaveBeenCalledOnce();
  });

  it("applyNow: a refusal with no host is failed and never runs onHeld", () => {
    setOpenChangeApplier(() => ({ status: "failed", reason: "no" }));
    const port = createEditPort({ applyOnOpen: vi.fn(), isUpdate: () => true });
    const onHeld = vi.fn();
    expect(port.applyNow(edit(), onHeld)).toBe("failed");
    expect(onHeld).not.toHaveBeenCalled();
  });

  it("applyNow: copy runs onHeld for a held outcome only", () => {
    const port = createEditPort({ applyOnOpen: vi.fn(), isUpdate: () => false });
    const held = vi.fn();
    const notHeld = vi.fn();
    expect(port.applyNow(edit(), held)).toBe("applied");
    expect(port.applyNow(edit(() => "failed"), notHeld)).toBe("failed");
    expect(held).toHaveBeenCalledOnce();
    expect(notHeld).not.toHaveBeenCalled();
  });
});

describe("failure shape and timing", () => {
  it("copy answers synchronously, and afterOutcome follows it in the same tick", () => {
    const port = createEditPort({ applyOnOpen: vi.fn(), isUpdate: () => false });
    const answer = port.apply(edit());
    expect(answer).toBe("applied");
    const follow = vi.fn();
    afterOutcome(answer, follow);
    expect(follow).toHaveBeenCalledWith("applied");
  });

  it("update answers with a promise that afterOutcome follows", async () => {
    const port = createEditPort({ applyOnOpen: async () => ({ status: "unchanged" }), isUpdate: () => true });
    const follow = vi.fn((o: string) => o);
    expect(await afterOutcome(port.apply(edit()), follow)).toBe("unchanged");
  });

  it("a throwing realization is a failed outcome on every adapter and transport, never an exception", async () => {
    const boom = (): never => {
      throw new Error("boom");
    };
    const bad: Edit = { update: boom, copy: boom };
    const onHeld = vi.fn();
    const copy = createEditPort({ applyOnOpen: vi.fn(), isUpdate: () => false });
    const update = createEditPort({ applyOnOpen: vi.fn(), isUpdate: () => true });
    expect(copy.apply(bad)).toBe("failed");
    expect(copy.applyNow(bad, onHeld)).toBe("failed");
    expect(await update.apply(bad)).toBe("failed");
    expect(update.applyNow(bad, onHeld)).toBe("failed");
    expect(await createEditPort({ applyOnOpen: () => Promise.reject(new Error("host")), isUpdate: () => true }).apply(edit())).toBe("failed");
    expect(onHeld).not.toHaveBeenCalled();
  });
});

describe("createFakeEditPort", () => {
  it("records the change an update-mode edit builds and scripts the outcomes", () => {
    const fake = createFakeEditPort({ mode: "update", script: ["failed", "unchanged"] });
    expect(fake.applyNow(edit())).toBe("failed");
    expect(fake.applyNow(edit())).toBe("unchanged");
    expect(fake.applyNow(edit())).toBe("applied");
    expect(fake.changes).toEqual([change, change, change]);
    expect(fake.calls.map((c) => c.outcome)).toEqual(["failed", "unchanged", "applied"]);
  });

  it("holds onHeld while an edit is pending", () => {
    const fake = createFakeEditPort({ mode: "update", script: ["pending"] });
    const onHeld = vi.fn();
    expect(fake.applyNow(edit(), onHeld)).toBe("pending");
    expect(onHeld).not.toHaveBeenCalled();
    fake.settlePending("applied");
    expect(onHeld).toHaveBeenCalledOnce();
  });

  it("copy mode runs the copy realization and records no change", () => {
    const fake = createFakeEditPort({ mode: "copy" });
    const e = edit();
    expect(fake.applyNow(e)).toBe("applied");
    expect(e.updateSpy).not.toHaveBeenCalled();
    expect(fake.changes).toEqual([]);
  });
});
