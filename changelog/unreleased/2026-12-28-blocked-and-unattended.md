# Goals stop as soon as they are blocked, and an unattended refusal says so

- **Date:** 2026-12-28
- **Type:** fix
- **Scope:** `core`, `library/session`, `plugins`, `docs`
- **PR:** [#2576](https://github.com/Prism-Shadow/penguin-harness/pull/2576)

[中文版](2026-12-28-blocked-and-unattended.zh.md)

A goal that only the user can move forward now ends in the round it gets stuck, and a tool call refused because nobody watches the Session no longer reads as a refusal by the user.

## Goal mode

- The model sets `blocked` at once when nothing useful is left to do before the user, or something outside its control, changes the situation. Before, the same blocker had to repeat for three rounds.
- Work that is hard, slow or unclear is not blocked: the model tries other ways first. Waiting for its own background work is not blocked either.
- Each round message says which round it is and after which round the goal is cut off (100).
- The completion audit is unchanged.

## Unattended refusals

- A call that needs a person in a Session nobody watches (an organization's desk and ticket sessions) gets its own `aborted` output, saying that no one has seen or decided on it. The call is still refused at once, and `approval_decision` still records `deny`.
- `ApproveFn` may answer `"unattended"` for this case. Callbacks that return `"allow"` or `"deny"` need no change. A run without a callback gives the same output.
- The `company-employee` skill no longer corrects the old text.
- The `company-employee` skill also says correctly how skills are updated: the server only logs that an update exists, and a person installs it.
