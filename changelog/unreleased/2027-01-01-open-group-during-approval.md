# A work group opened during an approval stays open

- **Date:** 2027-01-01
- **Type:** fix
- **Scope:** `ui`, `web`
- **PR:** [#2632](https://github.com/Prism-Shadow/penguin-harness/pull/2632)

[中文版](2027-01-01-open-group-during-approval.zh.md)

In the Standard and Expanded displays, a step waiting for approval holds its group open. Every press on the group's head meanwhile counted as closing it, so the group folded at the end of the run even after the reader had closed and opened it again, and took an open tool row with it. Each press now switches between open and closed, and the group keeps the last choice.
