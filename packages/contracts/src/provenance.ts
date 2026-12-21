// see spec.md section 8 step 3 (Phase A intake) / section 12 (output — PR body + package metadata)
// — KeyboardProvenance data type
// The survey (§8) computes the discovery axes and fills pattern slots; none of those questions
// shape the `.kmn`, so they were never modeled.
// The studio MUST NOT block a phase exit or the submit button on any provenance field (contrast
// the gating Layer-A/Layer-C criteria, §10). Provenance is serialized into the GitHub PR body and
// the package metadata at output time (§12) for attribution and contact; it is NOT written into
// the `.kmn` source.

import { stripUndefined } from "./utils/charUtils";

/** @see spec.md §8 step 3 */
export interface CommunityRepresentative {
  name?: string;
  role?: string;
  email?: string;
}

/**
 * Identity of the person requesting the keyboard and their relationship to the language community
 * (request form §2).
 * @see spec.md §8 step 3
 */
export interface RequesterInfo {
  name?: string;
  contact?: string;
  affiliation?: string;
  relationToCommunity?: string;
}

/**
 * Folds the legacy request form's §1 (language sociolinguistics), §2 (requester identity), and the
 * §4 reference fields (orthography link, existing tools, community involvement, notes) into a
 * single typed bag. Persisted to the PR body / package metadata at output (§12), never into the
 * `.kmn`.
 * @see spec.md §8 step 3 (Phase A intake)
 * @see spec.md §12 (output — PR body + package metadata)
 */
export interface KeyboardProvenance {
  /** Requester identity + relationship to the community (request form §2). */
  requester?: RequesterInfo;
  /** Language community representative contact (request form §1). */
  communityRep?: CommunityRepresentative;
  /** Localized language name / autonym (request form §1 "Localized Name"). */
  localizedName?: string;
  /** Request form §1. */
  speakerCount?: string;
  regions?: string;
  /** Request form §1. */
  languageStatus?: string;
  /**
   * Existing text-entry tools the community already uses (request form §4 "Existing Writing
   * Tools").
   */
  existingTools?: string;
  /** Link to an orthography description for the language (request form §4). */
  orthographyUrl?: string;
  /**
   * How the community should be involved in testing/validating the keyboard (request form §4
   * "Community Involvement").
   */
  communityInvolvement?: string;
  /**
   * Free-text casing rules supplied by the requester (request form §4). The `&CasedKeys` store
   * itself is derived automatically per Three-group routing and §14 Decision 2; this note is
   * captured for the reviewer when the casing behavior is non-default.
   */
  casingNotes?: string;
  /** Any other considerations the requester flagged (request form §4). */
  additionalNotes?: string;
  /**
   * Pointer/reference to a text sample the requester pasted for Phase B character discovery (§8
   * step 4) — one of several discovery methods, not the only one (see {@link
   * CharacterDiscoveryService}). The sample seeds the character inventory; word prediction /
   * wordlists remain out of scope (§16).
   */
  textSampleRef?: string;
}

export type KeyboardProvenanceInit = KeyboardProvenance;

/**
 * @see spec.md §8 step 3
 * @see spec.md §12
 */
export function makeKeyboardProvenance(
  init: KeyboardProvenanceInit
): KeyboardProvenance {
  const provenance = { ...init };
  if (provenance.requester !== undefined) {
    provenance.requester = stripUndefined(provenance.requester);
  }
  if (provenance.communityRep !== undefined) {
    provenance.communityRep = stripUndefined(provenance.communityRep);
  }
  return stripUndefined(provenance);
}
