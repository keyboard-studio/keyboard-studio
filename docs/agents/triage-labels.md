# Triage Labels

The skills speak in terms of five canonical triage roles. This file maps those roles to the actual label strings used in this repo's issue tracker.

| Label in mattpocock/skills | Label in our tracker | Meaning                                  |
| -------------------------- | -------------------- | ---------------------------------------- |
| `needs-triage`             | `needs-triage`       | Maintainer needs to evaluate this issue  |
| `needs-info`               | `question`           | Waiting on reporter for more information |
| `ready-for-agent`          | `ready-for-agent`    | Fully specified, ready for an AFK agent  |
| `ready-for-human`          | `ready-for-human`    | Requires human implementation            |
| `wontfix`                  | `wontfix`            | Will not be actioned                     |

When a skill mentions a role (e.g. "apply the AFK-ready triage label"), use the corresponding label string from this table.

Edit the right-hand column to match whatever vocabulary you actually use.

## Labels not yet created

`question` and `wontfix` already exist on GitHub. The other three don't; create them once:

```
gh label create needs-triage    --color fbca04 --description "Triage: maintainer needs to evaluate"
gh label create ready-for-agent --color 0e8a16 --description "Triage: fully specified, ready for an AFK agent"
gh label create ready-for-human --color 1d76db --description "Triage: needs human implementation"
```

## Labels these skills must not apply

The PR labels owned by `/km-triage` — `ready-to-merge`, `review-needed`, `needs-rebase`,
`triage-skip` — are a separate vocabulary for pull requests. Area labels (`engine`, `studio`,
`contracts`, ...) and priority labels (`P0`–`P3`) are set by maintainers, not by triage.
