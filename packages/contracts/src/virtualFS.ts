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
  const store = new Map<string, VirtualFSEntry>((entries ?? []).map((entry) => [entry.path, entry]));
  return {
    get(path) {
      return store.get(path);
    },
    set(path, content, isBinary = false) {
      const previous = store.get(path);
      store.set(path, { path, content, isBinary });
      return previous;
    },
    delete(path) {
      return store.delete(path);
    },
    list(prefix) {
      const paths = [...store.keys()];
      return prefix === undefined ? paths : paths.filter((path) => path.startsWith(prefix));
    },
    entries(prefix) {
      const all = [...store.values()];
      return prefix === undefined ? all : all.filter((entry) => entry.path.startsWith(prefix));
    },
  };
}
