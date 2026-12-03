# Implementation Plan: [FEATURE]

**Branch**: `[###-feature-name]` | **Date**: [DATE] | **Spec**: [link]

**Input**: Feature specification from `/specs/[###-feature-name]/spec.md`

**Note**: This template is filled in by the `/speckit-plan` command. See `.specify/templates/plan-template.md` for the execution workflow.

## Summary

[Extract from feature spec: primary requirement + technical approach from research]

## Technical Context

<!--
  ACTION REQUIRED: Replace the content in this section with the technical details
  for the project. The structure here is presented in advisory capacity to guide
  the iteration process.
-->

**Language/Version**: [e.g., Python 3.11, Swift 5.9, Rust 1.75 or NEEDS CLARIFICATION]

**Primary Dependencies**: [e.g., FastAPI, UIKit, LLVM or NEEDS CLARIFICATION]

**Storage**: [if applicable, e.g., PostgreSQL, CoreData, files or N/A]

**Testing**: [e.g., pytest, XCTest, cargo test or NEEDS CLARIFICATION]

**Target Platform**: [e.g., Linux server, iOS 15+, WASM or NEEDS CLARIFICATION]

**Project Type**: [e.g., library/cli/web-service/mobile-app/compiler/desktop-app or NEEDS CLARIFICATION]

**Performance Goals**: [domain-specific, e.g., 1000 req/s, 10k lines/sec, 60 fps or NEEDS CLARIFICATION]

**Constraints**: [domain-specific, e.g., <200ms p95, <100MB memory, offline-capable or NEEDS CLARIFICATION]

**Scale/Scope**: [domain-specific, e.g., 10k users, 1M LOC, 50 screens or NEEDS CLARIFICATION]

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

[Gates determined based on constitution file]

## Decisions & Vocabulary Check (Constitution: Precedence, product rulings)

*GATE: answered in every plan. Read [docs/adr/README.md](../../docs/adr/README.md)
(the index) and the glossaries it lists, then open only the ADRs whose
one-line summary touches this feature.*

1. **ADRs this plan relies on or touches**: list them, or write exactly —
   *ADRs: none touched.*
2. **Contradictions**: for each listed ADR, does the plan do what it
   rules out? If yes, STOP. Either change the plan, or write a superseding
   ADR (it lands in this feature's PR) and name it here. Silence is not an
   answer.
3. **New cross-cutting rulings**: any clarification answer or design choice
   in this feature that binds more than this feature becomes a new ADR in
   this PR. Name it, or write *New rulings: none.*
4. **Vocabulary**: new or changed domain terms (user-facing or code
   identifiers) are added to the glossary in this PR. Terms that conflict
   with an existing glossary entry are resolved, not used side by side.

## Personal Data Check (Constitution Article XII, spec 100)

*GATE: answered in every plan, briefly or at length. "None" is a complete
answer; silence is not.*

Does this feature create a server-side store, send personal data to a new
recipient, collect a new category of personal data, or add telemetry of
any kind?

- **If none**: write exactly — *Personal data: none — no new store,
  recipient, category, or telemetry.* — and stop here.
- **If any**: name, before tasks are generated —
  1. the processing-record rows created or changed
     (`docs/privacy/processing-record.md`),
  2. the retention rule for any new store (a period, a criterion, or
     "until the user deletes it" — chosen, not defaulted),
  3. the privacy-notice diff, if the change is user-visible,
  4. the DSAR search-map and erasure-map changes (specs 097/098),
  5. for telemetry: the spec 101 assessment reference (lawful basis,
     consent posture, processor) — no assessment, no events.

## Project Structure

### Documentation (this feature)

```text
specs/[###-feature]/
├── plan.md              # This file (/speckit-plan command output)
├── research.md          # Phase 0 output (/speckit-plan command)
├── data-model.md        # Phase 1 output (/speckit-plan command)
├── quickstart.md        # Phase 1 output (/speckit-plan command)
├── contracts/           # Phase 1 output (/speckit-plan command)
└── tasks.md             # Phase 2 output (/speckit-tasks command - NOT created by /speckit-plan)
```

### Source Code (repository root)
<!--
  ACTION REQUIRED: Replace the placeholder tree below with the concrete layout
  for this feature. Delete unused options and expand the chosen structure with
  real paths (e.g., apps/admin, packages/something). The delivered plan must
  not include Option labels.
-->

```text
# [REMOVE IF UNUSED] Option 1: Single project (DEFAULT)
src/
├── models/
├── services/
├── cli/
└── lib/

tests/
├── contract/
├── integration/
└── unit/

# [REMOVE IF UNUSED] Option 2: Web application (when "frontend" + "backend" detected)
backend/
├── src/
│   ├── models/
│   ├── services/
│   └── api/
└── tests/

frontend/
├── src/
│   ├── components/
│   ├── pages/
│   └── services/
└── tests/

# [REMOVE IF UNUSED] Option 3: Mobile + API (when "iOS/Android" detected)
api/
└── [same as backend above]

ios/ or android/
└── [platform-specific structure: feature modules, UI flows, platform tests]
```

**Structure Decision**: [Document the selected structure and reference the real
directories captured above]

## Complexity Tracking

> **Fill ONLY if Constitution Check has violations that must be justified**

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| [e.g., 4th project] | [current need] | [why 3 projects insufficient] |
| [e.g., Repository pattern] | [specific problem] | [why direct DB access insufficient] |
