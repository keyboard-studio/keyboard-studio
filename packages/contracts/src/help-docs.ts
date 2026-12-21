// Help-docs answers captured during Phase F authoring (spec 061, data-model.md).

/** A field absent or blank renders as no section at all. Comments name the survey question ids. */
export interface HelpDocsAnswers {
  /** pf_welcome_paragraph. The one required field (FR-001). */
  description: string;
  /** pf_usage_tip_1, pf_usage_tip_2 (only these two are reachable, research D-11). */
  usageTips: string[];
  credits?: string; // pf_credits
  contactInfo?: string; // pf_contact_info
  /** pf_project_url line 1, then line 2. */
  projectHomeUrl?: string;
  projectHelpUrl?: string;
  /** Legacy pf_doc_language answer: no longer written or rendered, still accepted so old drafts load. */
  docLanguage?: "english" | "target" | "bilingual";
  /** BCP 47 tags of the help prose (one, or two for a bilingual page); the first is `<html lang>`. */
  docLanguageTags?: string[];

  // Opt-in "additional detail" battery (FR-011/FR-014), in the order of research D-10.
  designRationale?: string; // pf_design_rationale
  fontGuidance?: string; // pf_font_guidance
  canonicalOrder?: string; // pf_canonical_order (non-roman scripts only)
  scriptGlossary?: string; // pf_script_glossary
  exampleWords?: string; // pf_example_words
  scopeVariety?: string; // pf_scope_variety
  provenanceBasis?: string; // pf_provenance_basis
  troubleshooting?: string; // pf_troubleshooting
  knownLimitations?: string; // pf_known_limitations
  relatedKeyboards?: string; // pf_related_keyboards
  furtherReading?: string; // pf_further_reading
}
