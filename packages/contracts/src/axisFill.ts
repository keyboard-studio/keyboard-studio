import type { DiscoveryAxisVector } from "./axes";

export type AxisFillSource = "script-class-prior" | "import-derived";

export interface AxisFill {
  axis: keyof DiscoveryAxisVector;
  value: DiscoveryAxisVector[keyof DiscoveryAxisVector];
  source: AxisFillSource;
}
