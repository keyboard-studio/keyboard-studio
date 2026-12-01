# Domain Docs

How the engineering skills should consume this repo's domain documentation when exploring the codebase.

This is a **single-context** repo, but it doesn't use the default `CONTEXT.md` name: the glossary
already lives under `docs/design-notes/`. Wherever a skill says `CONTEXT.md`, read the glossary
below instead.

## Before exploring, read these

- **The glossary** — [docs/design-notes/keyboard-vocabulary-glossary.md](../design-notes/keyboard-vocabulary-glossary.md).
  Search it for the term you need rather than reading it end to end. CLAUDE.md's "Conventions"
  section summarises the load-bearing split (copied keyboard vs base keyboard; `start*` vs
  `base*` identifiers).
- **[docs/adr/README.md](../adr/README.md)** — the ADR index. Read the index, not every ADR; open
  an ADR only when its one-line summary touches the area you're about to work in.

This is the glossary for now. When a larger extracted glossary lands, repoint this section (and
the Domain docs line in CLAUDE.md) at it.

## Where authority lives

When sources disagree, the precedence-by-topic table in
[.specify/memory/constitution.md](../../.specify/memory/constitution.md) decides. A recorded ADR
beats spec text. [spec.md](../../spec.md) and [docs/spec-signoff.md](../spec-signoff.md) are
historical and govern nothing — cite them for *why*, not for *what*.

## Use the glossary's vocabulary

When your output names a domain concept (in an issue title, a refactor proposal, a hypothesis, a test name), use the term as the glossary defines it. Don't drift to synonyms the glossary explicitly avoids — in particular, never call the copied keyboard the "base keyboard".

If the concept you need isn't in the glossary yet, that's a signal — either you're inventing language the project doesn't use (reconsider) or there's a real gap. `/domain-modeling` adds the term to the existing glossary; it does not create a separate `CONTEXT.md`.

## Flag ADR conflicts

If your output contradicts an existing ADR, surface it explicitly rather than silently overriding:

> _Contradicts ADR-0002 (touch grid renders the last key stretched) — but worth reopening because…_

A new ADR lands with its row in the `docs/adr/README.md` index in the same PR.
