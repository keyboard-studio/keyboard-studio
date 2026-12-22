// see spec.md section 4 / section 8 step 11 — compiler service (kmcmplib WASM)

import type { VirtualFS } from "./virtualFS";
import type { CompileResult } from "./compileResult";

/**
 * Thrown by `CompilerService.init` (and propagated through the first `compile` call) when the WASM
 * binary cannot be fetched or instantiated. UI consumers should catch it and surface a "compiler
 * unavailable, please reload" message; `cause` carries the underlying network /
 * WebAssembly.instantiate error.
 * @see spec.md §4
 * @see #95
 */
export class CompilerLoadError extends Error {
  override readonly name = "CompilerLoadError";
  override readonly cause?: unknown;

  constructor(message: string, options?: { cause?: unknown }) {
    super(message);
    if (options?.cause !== undefined) {
      this.cause = options.cause;
    }
    // Keeps `instanceof` working under the class-fields downlevel target.
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/**
 * The compiler is loaded once at startup and kept warm; warm calls target 100–300 ms wall-clock
 * (see `CompileResult.compileMs` filtered on `isWarmCompile === true`). `compile()` operates on the
 * virtual FS rather than raw source so multi-file keyboards (`.kmn` + `.keyman-touch-layout` +
 * `.kvks`) compile in one consistent snapshot.
 * The live-preview pane debounces all edit events to a single 300 ms timer before calling
 * `compile()` (Decision 3, §14); this service does NOT debounce internally — the caller is
 * responsible.
 * @see spec.md §4 (compiler service entry)
 * @see spec.md §8 step 11 (live preview debounce)
 */
export interface CompilerService {
  /**
   * Begin loading the kmcmplib WASM binary. Idempotent: concurrent / repeat calls return the same
   * promise until the load completes (success or failure). Call it at app startup, BEFORE the user
   * types: otherwise the first `compile` pays the cold-start cost (1-3 seconds) and blows past the
   * 300 ms debounce target.
   * @throws {@link CompilerLoadError} on fetch / instantiate failure.
   * @see spec.md §4
   */
  init(): Promise<void>;

  /**
   * Synchronous "is the WASM binary loaded?": true after a successful `init`; false before it, while
   * it is in flight, or after a failed load. Lets the live-preview pane show a "loading compiler…"
   * spinner.
   */
  isReady(): boolean;

  /**
   * Compiles `source/<keyboardId>.kmn` (snake_case stem, e.g. "basic_kbdus") from the given FS
   * snapshot, producing `.kmx`, `.kvk` and `.js` artifacts as URLs (browser blob URLs or Node
   * file:// / data: URIs depending on the host). If `init` has not completed it is awaited
   * internally, but the result then has `isWarmCompile: false` and a `compileMs` including the
   * cold start; callers wanting the 300 ms target should `init()` at startup and wait for
   * `isReady()`. MUST NOT mutate the provided `VirtualFS`; it reads only.
   * @throws {@link CompilerLoadError} if `init()` was never called and the implicit load fails.
   * Diagnostics in the result are {@link CompilerDiagnostic} (Layer A only) and supersede any
   * conflicting TS-check findings for the same location (Decision 3, §14).
   * @see spec.md §4
   * @see spec.md §8 step 11
   */
  compile(fs: VirtualFS, keyboardId: string): Promise<CompileResult>;
}
