// see spec.md section 12 - output artifacts and glossary entry "virtual FS"

export interface VirtualFSEntry {
  /** POSIX-style path relative to the keyboard root (e.g. "source/tyv.kmn"). */
  path: string;
  content: Uint8Array | string;
  isBinary: boolean;
}

/**
 * Direct serialization is intentionally NOT on this interface — see #97. Callers that want a zip
 * must go through `OutputService.toZip`, which is the safe path that honors criteria SS1 (no
 * compiled artifacts in PRs, spec §12).
 * **Working-copy spine (spec §8 + §12 v1.3.0).** The `VirtualFS` is one half of the session's
 * persistent working copy (the other half is the `KeyboardIR`). It is NOT written to disk during
 * authoring; serialization occurs only at output (spec §12).
 */
export interface VirtualFS {
  get(path: string): VirtualFSEntry | undefined;
  /** Returns the entry previously at `path`, if any. */
  set(
    path: string,
    content: Uint8Array | string,
    isBinary?: boolean
  ): VirtualFSEntry | undefined;
  delete(path: string): boolean;
  list(prefix?: string): string[];
  entries(prefix?: string): VirtualFSEntry[];
}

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
