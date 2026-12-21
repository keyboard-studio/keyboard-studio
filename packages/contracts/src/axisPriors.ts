import type { Scale, ScriptClass } from "./axes";
import { AxisPriorTableSchema } from "./schemas";
import data from "../data/axis-priors.json" with { type: "json" };

export type AxisPriorCell = ReturnType<typeof AxisPriorTableSchema.parse>[ScriptClass][Scale];
export type AxisPriorTable = Record<ScriptClass, Record<Scale, AxisPriorCell>>;

export const AXIS_PRIORS: AxisPriorTable = AxisPriorTableSchema.parse(data) as AxisPriorTable;
