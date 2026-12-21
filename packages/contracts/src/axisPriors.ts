// see spec.md §7.2 — script-class default-fill prior.

import type { Scale, ScriptClass } from "./axes";
import { AxisPriorTableSchema } from "./schemas";
import data from "../data/axis-priors.json" with { type: "json" };

export type AxisPriorCell = ReturnType<typeof AxisPriorTableSchema.parse>[ScriptClass][Scale];

export type AxisPriorTable = Record<ScriptClass, Record<Scale, AxisPriorCell>>;

/**
 * The script-class default-fill prior (spec §7.2), parsed at module-init time so a malformed
 * record throws at load.
 * @see spec.md §7.2
 */
export const AXIS_PRIORS: AxisPriorTable = AxisPriorTableSchema.parse(
  data,
) as AxisPriorTable;
