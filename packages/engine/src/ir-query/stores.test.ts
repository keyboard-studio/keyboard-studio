// Pins each named store lookup. Callers historically disagree on how a store
// name is compared; a future "unification" must show up here as a failure.

import { describe, it, expect } from "vitest";
import { charStore, makeTestIR } from "@keyboard-studio/contracts/fixtures";
import {
  findStoreExact,
  findStoreOfKindIgnoringCase,
  findSystemStoreByUppercaseName,
  findSystemStoreIgnoringCase,
  findSystemStoreIgnoringCaseAndAmpersand,
  findUserStoreIgnoringCase,
} from "./stores.js";

const ir = makeTestIR([], [
  charStore({ name: "Vowels", chars: "ae" }),
  charStore({ name: "vowels", chars: "xy" }),
  charStore({ name: "&Version", chars: "1", isSystem: true }),
  charStore({ name: "Targets", chars: "web", isSystem: true }),
  charStore({ name: "Targets", chars: "u" }),
]);

describe("store lookups", () => {
  it("findStoreExact: case-sensitive, any scope, first match wins", () => {
    expect(findStoreExact(ir, "Vowels")?.items[0]).toMatchObject({ value: "a" });
    expect(findStoreExact(ir, "vowels")?.items[0]).toMatchObject({ value: "x" });
    expect(findStoreExact(ir, "VOWELS")).toBeUndefined();
    expect(findStoreExact(ir, "Targets")?.isSystem).toBe(true);
  });

  it("findUserStoreIgnoringCase: folds both sides, skips system stores, first match wins", () => {
    expect(findUserStoreIgnoringCase(ir, "VOWELS")?.items[0]).toMatchObject({ value: "a" });
    expect(findUserStoreIgnoringCase(ir, "targets")?.isSystem).toBe(false);
    expect(findUserStoreIgnoringCase(ir, "version")).toBeUndefined();
  });

  it("findStoreOfKindIgnoringCase: scope follows the isSystem argument", () => {
    expect(findStoreOfKindIgnoringCase(ir, "TARGETS", true)?.items[0]).toMatchObject({ value: "w" });
    expect(findStoreOfKindIgnoringCase(ir, "TARGETS", false)?.items[0]).toMatchObject({ value: "u" });
    expect(findStoreOfKindIgnoringCase(ir, "vowels", true)).toBeUndefined();
  });

  it("findSystemStoreIgnoringCase: folds both sides, system stores only", () => {
    expect(findSystemStoreIgnoringCase(ir, "targets")?.items[0]).toMatchObject({ value: "w" });
    expect(findSystemStoreIgnoringCase(ir, "vowels")).toBeUndefined();
    expect(findSystemStoreIgnoringCase(ir, "VERSION")).toBeUndefined();
  });

  it("findSystemStoreIgnoringCaseAndAmpersand: drops one & from the stored name only", () => {
    expect(findSystemStoreIgnoringCaseAndAmpersand(ir, "version")?.name).toBe("&Version");
    expect(findSystemStoreIgnoringCaseAndAmpersand(ir, "&version")).toBeUndefined();
  });

  it("findSystemStoreByUppercaseName: folds the stored name only", () => {
    expect(findSystemStoreByUppercaseName(ir, "TARGETS")?.name).toBe("Targets");
    expect(findSystemStoreByUppercaseName(ir, "targets")).toBeUndefined();
  });
});
