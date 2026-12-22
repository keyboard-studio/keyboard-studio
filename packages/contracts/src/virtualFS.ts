// see spec.md section 12 - output artifacts and glossary entry "virtual FS"

export interface VirtualFSEntry {
  /** POSIX-style path relative to the keyboard root (e.g. "source/tyv.kmn"). */
  path: string;
  content: Uint8Array | string;
  isBinary: boolean;
}

/**
 * In-memory virtual filesystem. The studio's source-of-truth for keyboard source files during
 * authoring; serialized to a zip ONLY through {@link OutputService.toZip} (which strips compiled
 * artifacts before delegating to a free serializer). Direct serialization is intentionally NOT on
 * this interface — see #97. Callers that want a zip must go through `OutputService.toZip`, which is
 * the safe path that honors criteria SS1 (no compiled artifacts in PRs, spec §12).
 *
 * **Working-copy spine (spec §8 + §12 v1.3.0).** The `VirtualFS` is one half of the session's
 * persistent working copy (the other half is the `KeyboardIR`). It is instantiated at keyboard
 * selection (Track 1 `instantiateFromStart`: new keyboard, identity reset; Track 2 `instantiateFromExisting`: adapt an
 * existing keyboard, identity preserved) and mutated by every subsequent authoring step. It is NOT
 * written to disk during authoring; serialization occurs only at output (spec §12). Assignments and
 * carve deletions are applied as re-projected layers at render time; they do not destructively
 * rewrite the underlying IR entries stored here.
 */
export interface VirtualFS {
  get(path: string): VirtualFSEntry | undefined;
  /**
   * Set or overwrite an entry at `path`. Returns the previous entry if `path` already existed (so
   * callers can tell user-edited-existing from user-created-new), or `undefined` for a fresh path.
   * Mirrors `delete`'s did-it-exist signal for symmetry.
   */
  set(
    path: string,
    content: Uint8Array | string,
    isBinary?: boolean
  ): VirtualFSEntry | undefined;
  delete(path: string): boolean;
  list(prefix?: string): string[];
  /**
   * Entry snapshots filtered by prefix: equivalent to `list(prefix).map((p) => get(p)!)` but in one
   * call, without the non-null assertion, and O(n) rather than O(n²) for callers that iterate every
   * entry (e.g. `OutputService.toZip` walking the tree). Omitted prefix: all entries. Order is
   * unspecified.
   */
  entries(prefix?: string): VirtualFSEntry[];
}

/**
 * Create a minimal in-memory {@link VirtualFS} pre-populated with the given entries. Shared by the
 * real engine and mock services so they stay in sync.
 */
export function createVirtualFS(entries?: VirtualFSEntry[]): VirtualFS {
  const store = new Map<string, VirtualFSEntry>((entries ?? []).map((e) => [e.path, e]));
  const under = (prefix?: string) => (path: string) =>
    prefix === undefined || path.startsWith(prefix);
  return {
    get: (path) => store.get(path),
    set(path, content, isBinary = false) {
      const previous = store.get(path);
      store.set(path, { path, content, isBinary });
      return previous;
    },
    delete: (path) => store.delete(path),
    list: (prefix) => [...store.keys()].filter(under(prefix)),
    entries: (prefix) => [...store.values()].filter((e) => under(prefix)(e.path)),
  };
}
