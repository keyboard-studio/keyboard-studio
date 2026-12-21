import { stripUndefined } from "./utils/charUtils";
import { defined } from "./utils/defined";

export interface CommunityRepresentative {
  name?: string;
  role?: string;
  email?: string;
}

export interface RequesterInfo {
  name?: string;
  contact?: string;
  affiliation?: string;
  relationToCommunity?: string;
}

export interface KeyboardProvenance {
  requester?: RequesterInfo;
  communityRep?: CommunityRepresentative;
  localizedName?: string;
  speakerCount?: string;
  regions?: string;
  languageStatus?: string;
  existingTools?: string;
  orthographyUrl?: string;
  communityInvolvement?: string;
  casingNotes?: string;
  additionalNotes?: string;
  textSampleRef?: string;
}

export type KeyboardProvenanceInit = KeyboardProvenance;

export function makeKeyboardProvenance(init: KeyboardProvenanceInit): KeyboardProvenance {
  return stripUndefined({
    ...init,
    ...defined({
      requester: init.requester && stripUndefined(init.requester),
      communityRep: init.communityRep && stripUndefined(init.communityRep),
    }),
  });
}
