// validateScaffolderKeyboardId (scaffolder.ts): the identifier rule shared by
// the scaffolder implementations. It returns null for an acceptable id and a
// short message naming the first failure otherwise.
import { describe, expect, it } from "vitest";
import { validateScaffolderKeyboardId } from "../../scaffolder.js";

const EMPTY = "keyboard id cannot be empty";
const TOO_LONG = "keyboard id is longer than 255 characters";
const DISALLOWED =
  "keyboard id contains a disallowed character (spaces, parens, brackets, commas, control chars are not allowed)";

describe("validateScaffolderKeyboardId", () => {
  it("accepts a typical snake_case id", () => {
    expect(validateScaffolderKeyboardId("basic_kbdus")).toBeNull();
    expect(validateScaffolderKeyboardId("my_new_keyboard")).toBeNull();
  });

  it("accepts letters of either case, digits, dots and underscores", () => {
    expect(validateScaffolderKeyboardId("MyKeyboard2")).toBeNull();
    expect(validateScaffolderKeyboardId("sil_euro_latin.v3")).toBeNull();
    expect(validateScaffolderKeyboardId("0123456789")).toBeNull();
    expect(validateScaffolderKeyboardId("_")).toBeNull();
  });

  it("rejects the empty id", () => {
    expect(validateScaffolderKeyboardId("")).toBe(EMPTY);
  });

  it("accepts the shortest id, one character", () => {
    expect(validateScaffolderKeyboardId("a")).toBeNull();
  });

  it("accepts an id of exactly 255 characters and rejects one of 256", () => {
    expect(validateScaffolderKeyboardId("k".repeat(254))).toBeNull();
    expect(validateScaffolderKeyboardId("k".repeat(255))).toBeNull();
    expect(validateScaffolderKeyboardId("k".repeat(256))).toBe(TOO_LONG);
    expect(validateScaffolderKeyboardId("k".repeat(1000))).toBe(TOO_LONG);
  });

  it.each([
    { what: "a space", id: "my keyboard" },
    { what: "a leading space", id: " keyboard" },
    { what: "a trailing space", id: "keyboard " },
    { what: "a tab", id: "my\tkeyboard" },
    { what: "a line feed", id: "my\nkeyboard" },
    { what: "a carriage return", id: "my\rkeyboard" },
    { what: "an opening paren", id: "my(keyboard" },
    { what: "a closing paren", id: "my)keyboard" },
    { what: "an opening bracket", id: "my[keyboard" },
    { what: "a closing bracket", id: "my]keyboard" },
    { what: "a comma", id: "my,keyboard" },
    { what: "a hyphen", id: "my-keyboard" },
  ])("rejects an id with $what", ({ id }) => {
    expect(validateScaffolderKeyboardId(id)).toBe(DISALLOWED);
  });

  it("rejects an id that is only a disallowed character", () => {
    expect(validateScaffolderKeyboardId(" ")).toBe(DISALLOWED);
    expect(validateScaffolderKeyboardId(",")).toBe(DISALLOWED);
    expect(validateScaffolderKeyboardId("()")).toBe(DISALLOWED);
    expect(validateScaffolderKeyboardId("[]")).toBe(DISALLOWED);
  });

  it("finds a disallowed character wherever it stands in the id", () => {
    expect(validateScaffolderKeyboardId("(keyboard")).toBe(DISALLOWED);
    expect(validateScaffolderKeyboardId("key(board")).toBe(DISALLOWED);
    expect(validateScaffolderKeyboardId("keyboard(")).toBe(DISALLOWED);
  });

  it("reports the length before the characters for an over-long id", () => {
    expect(validateScaffolderKeyboardId(" ".repeat(256))).toBe(TOO_LONG);
    expect(validateScaffolderKeyboardId("k".repeat(255) + ",")).toBe(TOO_LONG);
  });

  it("still checks the characters of an id of exactly 255 characters", () => {
    expect(validateScaffolderKeyboardId("k".repeat(254) + ",")).toBe(DISALLOWED);
    expect(validateScaffolderKeyboardId("-" + "k".repeat(254))).toBe(DISALLOWED);
  });

  it("gives the same answer when the same id is checked again", () => {
    expect(validateScaffolderKeyboardId("my keyboard")).toBe(DISALLOWED);
    expect(validateScaffolderKeyboardId("my_keyboard")).toBeNull();
    expect(validateScaffolderKeyboardId("my keyboard")).toBe(DISALLOWED);
    expect(validateScaffolderKeyboardId("my_keyboard")).toBeNull();
    expect(validateScaffolderKeyboardId("")).toBe(EMPTY);
    expect(validateScaffolderKeyboardId("my_keyboard")).toBeNull();
  });
});
