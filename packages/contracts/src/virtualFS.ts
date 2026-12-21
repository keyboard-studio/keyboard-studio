export interface VirtualFSEntry {
  path: string;
  content: Uint8Array | string;
  isBinary: boolean;
}

export interface VirtualFS {
  get(path: string): VirtualFSEntry | undefined;
  // Returns the entry it replaced, if any.
  set(path: string, content: Uint8Array | string, isBinary?: boolean): VirtualFSEntry | undefined;
  delete(path: string): boolean;
  list(prefix?: string): string[];
  entries(prefix?: string): VirtualFSEntry[];
}

export function createVirtualFS(entries?: VirtualFSEntry[]): VirtualFS {
  const store = new Map<string, VirtualFSEntry>();
  for (const entry of entries ?? []) store.set(entry.path, entry);
  const under = (prefix = "") => [...store.values()].filter((entry) => entry.path.startsWith(prefix));
  return {
    get: (path) => store.get(path),
    set(path, content, isBinary = false) {
      const previous = store.get(path);
      store.set(path, { path, content, isBinary });
      return previous;
    },
    delete: (path) => store.delete(path),
    list: (prefix) => under(prefix).map((entry) => entry.path),
    entries: under,
  };
}
