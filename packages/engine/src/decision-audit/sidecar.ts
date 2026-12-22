// specs/053-decision-audit FR-019, FR-020, FR-021 (research D-07): ../output/sidecar.ts keeps
// everything under STUDIO_METADATA_PREFIX out of the pull-request commit.

import type { DecisionRecord, VirtualFS } from "@keyboard-studio/contracts";
import { STUDIO_METADATA_PREFIX } from "../output/sidecar.js";
import { serializeDecisionRecord } from "./record.js";

export { STUDIO_METADATA_PREFIX };

export const DECISION_RECORD_VFS_PATH = `${STUDIO_METADATA_PREFIX}decision-record.json` as const;

export function addDecisionRecordSidecar(vfs: VirtualFS, record: DecisionRecord): VirtualFS {
  vfs.set(DECISION_RECORD_VFS_PATH, serializeDecisionRecord(record), false);
  return vfs;
}
