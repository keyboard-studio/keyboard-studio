import type { VirtualFS } from "./virtualFS";
import type { CompileResult } from "./compileResult";

export class CompilerLoadError extends Error {
  override readonly name = "CompilerLoadError";
  override readonly cause?: unknown;

  constructor(message: string, options?: { cause?: unknown }) {
    super(message);
    if (options?.cause !== undefined) this.cause = options.cause;
    // Keeps instanceof working when the class is compiled down to ES5.
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export interface CompilerService {
  // Idempotent; concurrent calls share one load.
  init(): Promise<void>;
  isReady(): boolean;
  compile(fs: VirtualFS, keyboardId: string): Promise<CompileResult>;
}
