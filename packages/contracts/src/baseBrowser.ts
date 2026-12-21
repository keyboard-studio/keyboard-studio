import type { BaseKeyboard, KeymanPlatformTarget } from "./baseKeyboard";

export interface BaseBrowserService {
  listAll(): Promise<BaseKeyboard[]>;
  search(query: string, opts?: { script?: string; target?: KeymanPlatformTarget }): Promise<BaseKeyboard[]>;
  getById(id: string): Promise<BaseKeyboard | undefined>;
}
