# Issue tracker: GitHub

Issues and PRDs for this repo live as GitHub issues on `keyboard-studio/keyboard-studio`. Use the
`gh` CLI for all operations.

## Conventions

- **Create an issue**: `gh issue create --title "..." --body "..."`. Use a heredoc for multi-line bodies.
- **Read an issue**: `gh issue view <number> --comments`, filtering comments by `jq` and also fetching labels.
- **List issues**: `gh issue list --state open --json number,title,body,labels,comments --jq '[.[] | {number, title, body, labels: [.labels[].name], comments: [.comments[].body]}]'` with appropriate `--label` and `--state` filters.
- **Comment on an issue**: `gh issue comment <number> --body "..."`
- **Apply / remove labels**: `gh issue edit <number> --add-label "..."` / `--remove-label "..."`
- **Close**: `gh issue close <number> --comment "..."`

Infer the repo from `git remote -v` — `gh` does this automatically when run inside a clone.

### Repo-specific rules

- **Titles** follow `<prefix>(<area>): <description>` — prefixes and areas are listed under
  "Commit and issue title style" in [CLAUDE.md](../../CLAUDE.md). A reported defect is
  `bug(...)`; `fix(...)` is for the PR or commit that closes it, never an issue title.
- **Closing via a PR**: before writing `closes #N` or `refs #N`, reconcile the issue's
  acceptance-criteria checkboxes against what shipped — load the `issue-closure` skill. Never
  check a box you haven't verified.
- **No issue numbers in shipped code or comments** — cross-link from commit messages and PR
  bodies instead.

## Pull requests as a triage surface

**PRs as a request surface: no.** _(Set to `yes` if this repo treats external PRs as feature requests; `/triage` reads this flag.)_

PR review here belongs to `/km-triage`, which reviews every open PR and applies its own labels
(`ready-to-merge`, `review-needed`, `needs-rebase`, `triage-skip`). Don't run PRs through the
issue triage states below, and don't apply those PR labels to issues.

When set to `yes`, PRs run through the same labels and states as issues, using the `gh pr` equivalents:

- **Read a PR**: `gh pr view <number> --comments` and `gh pr diff <number>` for the diff.
- **List external PRs for triage**: `gh pr list --state open --json number,title,body,labels,author,authorAssociation,comments` then keep only `authorAssociation` of `CONTRIBUTOR`, `FIRST_TIME_CONTRIBUTOR`, or `NONE` (drop `OWNER`/`MEMBER`/`COLLABORATOR`).
- **Comment / label / close**: `gh pr comment`, `gh pr edit --add-label`/`--remove-label`, `gh pr close`.

GitHub shares one number space across issues and PRs, so a bare `#42` may be either — resolve with `gh pr view 42` and fall back to `gh issue view 42`.

## When a skill says "publish to the issue tracker"

Create a GitHub issue.

## When a skill says "fetch the relevant ticket"

Run `gh issue view <number> --comments`.
