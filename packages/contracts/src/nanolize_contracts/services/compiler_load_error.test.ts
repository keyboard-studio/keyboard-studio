// CompilerLoadError (compiler.ts): the error a CompilerService rejects with
// when the WASM compiler binary cannot be fetched or instantiated.
import { describe, expect, it } from "vitest";
import { CompilerLoadError } from "../../compiler.js";

describe("CompilerLoadError", () => {
  it("is an Error that carries the given message and its own name", () => {
    const err = new CompilerLoadError("compiler unavailable, please reload");

    expect(err).toBeInstanceOf(CompilerLoadError);
    expect(err).toBeInstanceOf(Error);
    expect(err.message).toBe("compiler unavailable, please reload");
    expect(err.name).toBe("CompilerLoadError");
    expect(String(err)).toBe("CompilerLoadError: compiler unavailable, please reload");
  });

  it("has no cause when built from a message alone", () => {
    const err = new CompilerLoadError("no cause here");

    expect(err.cause).toBeUndefined();
  });

  it("has no cause when the options object does not give one", () => {
    const err = new CompilerLoadError("empty options", {});

    expect(err.cause).toBeUndefined();
    expect(err.message).toBe("empty options");
  });

  it("carries the underlying error as its cause", () => {
    const underlying = new TypeError("Failed to fetch kmcmplib.wasm");
    const err = new CompilerLoadError("could not load compiler", { cause: underlying });

    expect(err.cause).toBeInstanceOf(TypeError);
    expect(err.cause).toEqual(new TypeError("Failed to fetch kmcmplib.wasm"));
    // The cause does not leak into the error's own message or name.
    expect(err.message).toBe("could not load compiler");
    expect(err.name).toBe("CompilerLoadError");
  });

  it("carries a cause that is not an Error unchanged", () => {
    const text = new CompilerLoadError("text cause", { cause: "HTTP 503" });
    const record = new CompilerLoadError("record cause", {
      cause: { status: 404, url: "/kmcmplib.wasm" },
    });

    expect(text.cause).toBe("HTTP 503");
    expect(record.cause).toEqual({ status: 404, url: "/kmcmplib.wasm" });
  });

  it("keeps a falsy cause that is not undefined", () => {
    expect(new CompilerLoadError("null cause", { cause: null }).cause).toBeNull();
    expect(new CompilerLoadError("zero cause", { cause: 0 }).cause).toBe(0);
    expect(new CompilerLoadError("false cause", { cause: false }).cause).toBe(false);
    expect(new CompilerLoadError("empty cause", { cause: "" }).cause).toBe("");
  });

  it("accepts an empty message", () => {
    const err = new CompilerLoadError("");

    expect(err.message).toBe("");
    expect(err.name).toBe("CompilerLoadError");
    expect(String(err)).toBe("CompilerLoadError");
  });

  it("can be thrown and recognised by class when caught", () => {
    const load = (): void => {
      throw new CompilerLoadError("WebAssembly.instantiate failed", { cause: "bad magic" });
    };

    expect(load).toThrow(CompilerLoadError);
    expect(load).toThrow("WebAssembly.instantiate failed");

    let caught: unknown;
    try {
      load();
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(CompilerLoadError);
    expect(caught).toBeInstanceOf(Error);
    if (caught instanceof CompilerLoadError) {
      expect(caught.cause).toBe("bad magic");
      expect(caught.name).toBe("CompilerLoadError");
    }
  });

  it("is told apart from a plain Error with the same message", () => {
    const plain = new Error("same message");
    const load = new CompilerLoadError("same message");

    expect(plain).not.toBeInstanceOf(CompilerLoadError);
    expect(load.name).not.toBe(plain.name);
    expect(load.message).toBe(plain.message);
  });

  it("keeps the prototype chain of a subclass", () => {
    class WasmFetchError extends CompilerLoadError {}

    const err = new WasmFetchError("could not fetch /kmcmplib.wasm", { cause: 404 });

    expect(err).toBeInstanceOf(WasmFetchError);
    expect(err).toBeInstanceOf(CompilerLoadError);
    expect(err).toBeInstanceOf(Error);
    expect(err.message).toBe("could not fetch /kmcmplib.wasm");
    expect(err.cause).toBe(404);
    expect(err.name).toBe("CompilerLoadError");
  });

  it("gives every instance its own message and cause", () => {
    const first = new CompilerLoadError("first", { cause: "a" });
    const second = new CompilerLoadError("second");

    expect(first.message).toBe("first");
    expect(first.cause).toBe("a");
    expect(second.message).toBe("second");
    expect(second.cause).toBeUndefined();
  });
});
