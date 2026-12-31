# Write down the design principles for coding agents

- **Date:** 2026-12-28
- **Type:** process
- **Scope:** `.agents/skills`
- **PR:** [#2579](https://github.com/Prism-Shadow/penguin-harness/pull/2579)

[中文版](2026-12-28-decision-rules.zh.md)

The `penguin-harness-dev` Skill has two new references for the coding agents that work on this repository:

- `reference/principles.md`: 12 principles to choose by, each with the side to take when two good things disagree and an example of what goes against it. For each of the 26 components it adds the one rule that decides most, what must never happen, and the tests that check it. What nobody measures yet is marked.
- `reference/scenarios.md`: the five scenarios to measure a change with, and the steps from an idea to keeping, changing or dropping it.

`SKILL.md` says when an agent decides alone and when it asks the owner.
