import type { Pattern } from "./pattern";
import type { BaseKeyboard } from "./baseKeyboard";
import type { DiscoveryAxisVector } from "./axes";
import type { PatternMatch } from "./patternMatch";

export interface PatternLibraryService {
  listAll(): Promise<Pattern[]>;
  getById(id: string): Promise<Pattern | undefined>;
  filterFor(base: BaseKeyboard, axes?: DiscoveryAxisVector): Promise<PatternMatch[]>;
}
