# Agent Company

## When to use

The user wants several Agents to work for weeks as one organization, with a calendar, tickets, channels and budgets. For one Agent and one task, or a subagent or two, this is too much: use an ordinary conversation.

## How

- To create an organization, read the `company-setup` Skill. It asks the user one question at a time and ends at `penguin org create`.
- Inside one, `company-employee` is the protocol every employee follows. `company-ceo`, `company-hr` and `company-finance` add what those titles do.
- `company-research` is for a research organization, `company-mirror` for one whose employees stand in for real colleagues.

The model of an organization (principals, tickets, budgets, the board) is in [Company mode](../../../guides/company-mode.md).

## Limits

- Spending, anything irreversible and anything outside the shared workspace belong to the board: ask in the all-hands channel first.
- The server enforces only part of the rules. The rest hold because the employees follow these Skills.

## Extend

Change how one organization works in its handbook, not in the Skills: the server reinstalls this plugin on employees that fall behind the library, which replaces a Skill edited in place. A new title or a new kind of organization is a new Skill in `skills/` of this package.
