// Service interfaces leaf: the runtime values the service contracts export.
// CompilerLoadError is the error a CompilerService load failure is reported
// with; GITHUB_OAUTH_CLIENTS is the list of OAuth client discriminators.
import { describe, it, expect } from "vitest";
import { CompilerLoadError, GITHUB_OAUTH_CLIENTS } from "../../index";
import type { GitHubOAuthClient } from "../../index";

describe("CompilerLoadError", () => {
  it("carries the message it was constructed with", () => {
    const err = new CompilerLoadError("kmcmplib.wasm could not be fetched");
    expect(err.message).toBe("kmcmplib.wasm could not be fetched");
  });

  it("is named CompilerLoadError", () => {
    const err = new CompilerLoadError("boom");
    expect(err.name).toBe("CompilerLoadError");
  });

  it("is an Error and a CompilerLoadError", () => {
    const err = new CompilerLoadError("boom");
    expect(err).toBeInstanceOf(Error);
    expect(err).toBeInstanceOf(CompilerLoadError);
    expect(err instanceof CompilerLoadError).toBe(true);
    expect(err instanceof Error).toBe(true);
  });

  it("is not an instance of an unrelated Error subclass", () => {
    const err = new CompilerLoadError("boom");
    expect(err instanceof TypeError).toBe(false);
    expect(err instanceof RangeError).toBe(false);
  });

  it("renders as '<name>: <message>' when converted to a string", () => {
    const err = new CompilerLoadError("instantiate failed");
    expect(String(err)).toBe("CompilerLoadError: instantiate failed");
    expect(err.toString()).toBe("CompilerLoadError: instantiate failed");
  });

  it("accepts an empty message and then renders as its name alone", () => {
    const err = new CompilerLoadError("");
    expect(err.message).toBe("");
    expect(err.name).toBe("CompilerLoadError");
    expect(String(err)).toBe("CompilerLoadError");
  });

  it("has no cause when constructed without options", () => {
    const err = new CompilerLoadError("boom");
    expect(err.cause).toBeUndefined();
  });

  it("has no cause when the options object is empty", () => {
    const err = new CompilerLoadError("boom", {});
    expect(err.cause).toBeUndefined();
    expect(err.message).toBe("boom");
  });

  it("has no cause when the cause option is undefined", () => {
    const err = new CompilerLoadError("boom", { cause: undefined });
    expect(err.cause).toBeUndefined();
    expect(err.message).toBe("boom");
  });

  it("carries an underlying Error given as the cause", () => {
    const underlying = new TypeError("Failed to fetch");
    const err = new CompilerLoadError("compiler unavailable", {
      cause: underlying,
    });
    expect(err.cause).toBeInstanceOf(TypeError);
    const cause = err.cause as TypeError;
    expect(cause.message).toBe("Failed to fetch");
    expect(cause.name).toBe("TypeError");
    // The wrapper keeps its own message and name; the cause does not leak in.
    expect(err.message).toBe("compiler unavailable");
    expect(err.name).toBe("CompilerLoadError");
    expect(String(err)).toBe("CompilerLoadError: compiler unavailable");
  });

  it("carries a plain-object cause with its fields", () => {
    const err = new CompilerLoadError("compiler unavailable", {
      cause: { status: 404, url: "/kmcmplib.wasm" },
    });
    expect(err.cause).toEqual({ status: 404, url: "/kmcmplib.wasm" });
  });

  it("carries a string cause", () => {
    const err = new CompilerLoadError("compiler unavailable", {
      cause: "offline",
    });
    expect(err.cause).toBe("offline");
  });

  it("keeps a null cause, which is distinct from no cause", () => {
    const err = new CompilerLoadError("boom", { cause: null });
    expect(err.cause).toBeNull();
    expect(err.cause).not.toBeUndefined();
  });

  it("keeps falsy causes other than undefined", () => {
    expect(new CompilerLoadError("boom", { cause: 0 }).cause).toBe(0);
    expect(new CompilerLoadError("boom", { cause: "" }).cause).toBe("");
    expect(new CompilerLoadError("boom", { cause: false }).cause).toBe(false);
  });

  it("can wrap another CompilerLoadError as its cause", () => {
    const inner = new CompilerLoadError("fetch failed", { cause: "offline" });
    const outer = new CompilerLoadError("init failed", { cause: inner });
    expect(outer.cause).toBeInstanceOf(CompilerLoadError);
    const cause = outer.cause as CompilerLoadError;
    expect(cause.message).toBe("fetch failed");
    expect(cause.cause).toBe("offline");
    expect(outer.message).toBe("init failed");
  });

  it("keeps instances independent: a later instance does not inherit an earlier cause", () => {
    const first = new CompilerLoadError("first", { cause: "network down" });
    const second = new CompilerLoadError("second");
    const third = new CompilerLoadError("third", { cause: "bad magic" });
    expect(first.cause).toBe("network down");
    expect(second.cause).toBeUndefined();
    expect(third.cause).toBe("bad magic");
    expect(first.message).toBe("first");
    expect(second.message).toBe("second");
    expect(third.message).toBe("third");
  });

  it("can be thrown and caught by class", () => {
    const fail = (): never => {
      throw new CompilerLoadError("compiler unavailable, please reload");
    };
    expect(fail).toThrow(CompilerLoadError);
    expect(fail).toThrow(Error);
    expect(fail).toThrow("compiler unavailable, please reload");
  });

  it("lets a catch block tell a load failure from another error and read its cause", () => {
    const classify = (run: () => void): string => {
      try {
        run();
        return "ok";
      } catch (e) {
        if (e instanceof CompilerLoadError) {
          return `load:${e.message}:${String(e.cause)}`;
        }
        return "other";
      }
    };
    expect(
      classify(() => {
        throw new CompilerLoadError("no wasm", { cause: "HTTP 503" });
      })
    ).toBe("load:no wasm:HTTP 503");
    expect(
      classify(() => {
        throw new CompilerLoadError("no wasm");
      })
    ).toBe("load:no wasm:undefined");
    expect(
      classify(() => {
        throw new Error("no wasm");
      })
    ).toBe("other");
    expect(classify(() => undefined)).toBe("ok");
  });

  it("rejects a promise with its name, message and cause intact", async () => {
    const init = (): Promise<void> =>
      Promise.reject(
        new CompilerLoadError("WebAssembly.instantiate failed", {
          cause: { code: "bad-magic" },
        })
      );
    await expect(init()).rejects.toBeInstanceOf(CompilerLoadError);
    await expect(init()).rejects.toMatchObject({
      name: "CompilerLoadError",
      message: "WebAssembly.instantiate failed",
      cause: { code: "bad-magic" },
    });
    await expect(init()).rejects.toThrow("WebAssembly.instantiate failed");
  });

  it("supports subclassing: a subclass instance is an instance of both classes", () => {
    class WasmFetchError extends CompilerLoadError {
      readonly kind: string = "fetch";
    }
    const err = new WasmFetchError("could not fetch /kmcmplib.wasm", {
      cause: "HTTP 404",
    });
    expect(err).toBeInstanceOf(WasmFetchError);
    expect(err).toBeInstanceOf(CompilerLoadError);
    expect(err).toBeInstanceOf(Error);
    expect(err.message).toBe("could not fetch /kmcmplib.wasm");
    expect(err.cause).toBe("HTTP 404");
    expect(err.kind).toBe("fetch");
    expect(err.name).toBe("CompilerLoadError");
    // A plain CompilerLoadError is not an instance of the subclass.
    expect(new CompilerLoadError("x") instanceof WasmFetchError).toBe(false);
  });
});

describe("GITHUB_OAUTH_CLIENTS", () => {
  it("lists exactly the two OAuth client discriminators, GitHub App first", () => {
    expect(Array.isArray(GITHUB_OAUTH_CLIENTS)).toBe(true);
    expect(GITHUB_OAUTH_CLIENTS).toHaveLength(2);
    expect(GITHUB_OAUTH_CLIENTS).toEqual(["github_app", "oauth_app"]);
    expect(GITHUB_OAUTH_CLIENTS[0]).toBe("github_app");
    expect(GITHUB_OAUTH_CLIENTS[1]).toBe("oauth_app");
  });

  it("holds only distinct string values", () => {
    const clients: readonly GitHubOAuthClient[] = GITHUB_OAUTH_CLIENTS;
    expect(clients.every((c) => typeof c === "string")).toBe(true);
    expect(new Set<string>(clients).size).toBe(2);
  });

  it("answers membership checks for wire values", () => {
    const known: readonly string[] = GITHUB_OAUTH_CLIENTS;
    expect(known.includes("github_app")).toBe(true);
    expect(known.includes("oauth_app")).toBe(true);
    expect(known.includes("GITHUB_APP")).toBe(false);
    expect(known.includes("github-app")).toBe(false);
    expect(known.includes("")).toBe(false);
    expect(known.indexOf("oauth_app")).toBe(1);
    expect(known.join(",")).toBe("github_app,oauth_app");
  });
});
