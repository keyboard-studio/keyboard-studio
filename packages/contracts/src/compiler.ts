// see spec.md section 4 / section 8 step 11 — compiler service (kmcmplib WASM)

import type { VirtualFS } from "./virtualFS";
import type { CompileResult } from "./compileResult";

/**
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
 * The live-preview pane debounces all edit events to a single 300 ms timer before calling
 * `compile()` (Decision 3, §14); this service does NOT debounce internally — the caller is
 * responsible.
 * @see spec.md §4 (compiler service entry)
 * @see spec.md §8 step 11 (live preview debounce)
 */
export interface CompilerService {
  /** @see spec.md §4 */
  init(): Promise<void>;

  isReady(): boolean;

  /**
   * Diagnostics in the result are {@link CompilerDiagnostic} (Layer A only) and supersede any
   * conflicting TS-check findings for the same location (Decision 3, §14).
   * @see spec.md §4
   * @see spec.md §8 step 11
   */
  compile(fs: VirtualFS, keyboardId: string): Promise<CompileResult>;
}
