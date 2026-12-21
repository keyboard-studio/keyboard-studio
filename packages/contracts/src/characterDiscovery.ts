import type { BaseKeyboard } from "./baseKeyboard";
import type { LinguistInventory } from "./linguistInventory";

export type DiscoveryMethod = "manual" | "text-sample" | "linguist" | "picker";

export interface InventoryChar {
  char: string;
  count?: number;
  inBaseOutput: boolean;
  method?: DiscoveryMethod;
}

export interface CharacterDiscoveryService {
  harvestFromText(sample: string, base: BaseKeyboard): Promise<InventoryChar[]>;
  synthesizeInventory(languageName: string, bcp47: string, orthographyUrl?: string): Promise<LinguistInventory>;
  pickerCandidates(base: BaseKeyboard, bcp47?: string): Promise<InventoryChar[]>;
}
