# Coding standards

How code in this repo is written, and what checks it. Reviewers (`km-qc`, `/code-review`) review
against this file.

There are two kinds of standard here:

- **Mechanical**: a check enforces it. Each line names the check in backticks: `depcruise:<rule>`
  (a rule in [.dependency-cruiser.cjs](.dependency-cruiser.cjs)), `eslint:<name>` (a rule or
  selector group in [eslint.config.mjs](eslint.config.mjs)), `pnpm:<script>` (a script in
  [package.json](package.json)), or `check:<path>` (a test or file that enforces it). Reviewers
  skip these: the check already ran.
- **Judgement**: no check can decide it. These are what a reviewer is for.

`pnpm run standards-lint` keeps this file and the checks in step: it fails when a reference here
names a rule or script that doesn't exist, and when a dependency-cruiser rule or a `pnpm lint`
step isn't listed here. **A new mechanical rule lands with its line in this file** — a new
ESLint block too, which the lint can't detect on its own. When a
reviewer catches the same mistake twice, turn it into a check if it's mechanical, or a judgement
line here if it isn't.

Architecture invariants (the codec spine, the working-copy model, validator layering, the VFS)
are the constitution's Articles and the invariants in [CLAUDE.md](CLAUDE.md). This file lists the
checks that hold them in place, not the reasoning.

## Package and layer boundaries

- No runtime import cycles (type-only cycles are fine). `depcruise:no-circular`
- `contracts` imports no other workspace package. `depcruise:contracts-is-the-dependency-root`
- The engine never imports the studio. `depcruise:engine-not-to-studio`
- Layer C lint never imports the engine. `depcruise:lint-not-to-engine`
- Only the top-level codec modules import the vendored parser in `codec/ng`.
  `depcruise:codec-ng-internal`
- Engine subpaths loaded by the browser never reach the Node keyboard loader.
  `depcruise:context-tolerance-browser-safe`, `depcruise:caps-browser-safe`
- Studio layers:
  - `ui/` primitives are a leaf. `depcruise:ui-is-a-leaf`
  - `editors/` never import `dashboard/`. `depcruise:editors-no-dashboard`
  - `steps/` is a descriptor layer: no `dashboard/`, `stores/`, `lib/`, `components/`.
    `depcruise:steps-layer`
  - `dashboard/` reaches editors through steps, not directly. `depcruise:dashboard-layer`
  - `decisions/` and `criteria/` cores read no store; their hosts pass data down.
    `depcruise:decisions-layer`, `depcruise:criteria-layer`
  - `StudioShell` and `StepHost` render editors only through the step manifest.
    `depcruise:renderer-no-direct-editor-import`
- Survey question modules are pure descriptors. The only working-copy write path is `mutate()`
  applied by the reducer. `depcruise:question-modules-no-bypass-mutate-seam`
- Gallery decision modules import no store, and gallery renderer trees call no store write
  action: they report changes through `onChange`. `depcruise:gallery-modules-no-store-writes`,
  `eslint:galleryWriteBanRule`, `check:packages/studio/src/decisions/galleryWriteAudit.test.ts`
- Product code never imports the headless scripted author or the LDML export test tooling.
  `depcruise:product-not-to-headless-author`, `depcruise:ldml-testing-not-in-product`
- Only the language chooser imports `@ethnolib/find-language`.
  `depcruise:ethnolib-only-in-language-chooser`
- Code reachable from `/api` imports `@keyboard-studio/*` packages as types only.
  `check:api/bundle-safety.test.ts`
- The engine's main entry is only a list of `export * from "./<area>/public.js"` lines; each
  area's `public.ts` names exactly what it makes public, and a new export goes there.
  `check:packages/engine/src/public-surface.test.ts`

## TypeScript

- Strict typecheck passes everywhere. `pnpm:typecheck`
- The typescript-eslint recommended set passes, and intentionally unused bindings start with
  `_`. `eslint:@typescript-eslint/no-unused-vars`
- A zod schema changes in the same commit as the contract type it mirrors.
  `check:packages/contracts/src/schemas.ts` (compile-time drift guards)
- Rule shapes are read and built only through the accessors in
  [rule-shape.ts](packages/contracts/src/rule-shape.ts). `eslint:ruleShapeSelectors`
- No `console.*` in shipped code; diagnostics go through `devLog`. `eslint:no-console`
- *Judgement:* no `any` or `@ts-ignore` without a comment saying why.
- *Judgement:* errors are handled at system boundaries (parsing input, network, storage) and
  not swallowed elsewhere. A `catch` that can't say what it is catching is too broad. The
  codec's `parse()` is deliberately never wrapped: a starting point it can't parse fails the
  scaffold (Constitution Art II).

## React and the studio

- Hooks follow the rules of hooks. `eslint:react-hooks/rules-of-hooks`
- Step ids come from `STEP_IDS` in `steps/stepIds.ts`, which must list the same ids the
  manifest derives; a list keyed by step is typed from `StepId`, never a new string union, and
  a step's flags are set on its declaration (ADR 0004).
  `check:packages/studio/src/steps/manifest.test.ts`
- A step's Back / Continue / Skip / Done live in the footer, published with
  `usePublishStepNav`, never as buttons in the step body. `eslint:stepNavSelectors`,
  `pnpm:test:step-nav-lint`
- Shipped JSX passes the jsx-a11y recommended set; house rules are in
  [docs/accessibility.md](docs/accessibility.md). `eslint:jsx-a11y`
- No hard-coded hex/rgb/hsl colours in studio code; use the theme tokens. `pnpm:token-lint`
- UI strings are localized, and a new string lands with its French. `pnpm:i18n-catalog-lint`,
  `eslint:lingui/no-unlocalized-strings` (warning only)
- *Judgement:* i18n message ids follow `area ( "." segment )+` and are renamed only when the
  meaning changes ([packages/studio/CLAUDE.md](packages/studio/CLAUDE.md)).
- *Judgement:* the validation cycle has one 300 ms debounce (decision D3). A new timer that
  produces diagnostics folds into it; persistence and sync timers are outside D3.

## Content and data

- Content records, the facet index, adaptation catalogs and content i18n catalogs validate
  against their schemas. `pnpm:facet-lint`, `pnpm:facet-index-lint`,
  `pnpm:adaptation-catalog-lint`, `pnpm:content-i18n-freshness`, `pnpm:content-i18n-lint`
- Every server-side personal-data surface is named in the processing record.
  `pnpm:check:privacy-record`
- Two spec folders never share a number. `pnpm:spec-number-lint`
- KM crew files stay consistent. `pnpm:crew-lint`
- Every name on the engine's public surface has a production caller outside the engine
  package; test-only and same-package use do not justify a root export, and there is no
  allowlist. `pnpm:public-surface-lint`
- *Judgement:* generated files (prebuild codegen, recognizer rules, locale catalogs written by
  extract) are regenerated, never hand-edited.
- *Judgement:* a keyboard referenced for the first time gets its row in
  [docs/keyboard-index.md](docs/keyboard-index.md) in the same change.

## Tests

- No tautological assertions, and no hard-coded survey question-order snapshots.
  `pnpm:test-antipattern-lint`
- *Judgement:* tests exercise behaviour through a module's interface, not its internals. A test
  that must reach past the interface is a sign the module has the wrong shape.
- *Judgement:* a bug fix with a recurring shape carries a pattern audit (the `sweep-pattern`
  skill) in its PR; `km-qc` blocks without one.

## Naming and comments

- *Judgement:* Keyman's vocabulary, in code as in prose. The starting-point family is `start*`;
  the OS-layout family is `base*`. The copied keyboard is never called the base keyboard. Terms
  come from [the glossary](docs/design-notes/keyboard-vocabulary-glossary.md); a new term is
  added there in the same change.
- *Judgement:* comments say why, not what. No GitHub issue numbers in shipped code or comments;
  link issues from commits and PR bodies.
- *Judgement:* new code reads like the code around it: same naming, idioms and comment density.

## Decisions

- *Judgement:* a change that contradicts an accepted ADR in [docs/adr/](docs/adr/README.md) is
  blocked until a superseding ADR lands with it.
