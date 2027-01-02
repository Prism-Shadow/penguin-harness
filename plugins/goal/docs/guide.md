# Goal Mode

## When to use

The user gives an objective that takes many rounds and can be checked ("make all tests pass"), and wants the Agent to go on until it is met.

## How

A person starts a goal: **+ › Goal mode** or `/goal` in the message box, or `/goal[:<budget>] <objective>` in `penguin chat`. For an objective that mostly waits for background work, they can turn on **Persistent** there. From a shell you can start one too, which exits with 0 only when the goal is complete:

```bash
penguin run --goal 500k -m "<objective>"
```

Inside a goal, each round's message names the goal file. Do the work, and set `status` in that file to `complete` or `blocked` only when it is true. In a persistent goal there is also `resting`, for when all that is left is to wait: end the turn then, and do not poll. The whole protocol is in [Goal Mode](../../../guides/goal-mode.md).

## Limits

- `status` is the only field of the goal file you may change.
- Without a budget a goal has no Token limit. Suggest one for open-ended work.
- The Agent's hooks must be on, and the plugin installed on it.

## Extend

The loop is a hook package: `start.mjs` writes the first round, `stop.mjs` decides after each Task whether to go on. A different loop (another stopping rule, another protocol) is a hook package of your own: see `agent-initialization` (Agent Development).
