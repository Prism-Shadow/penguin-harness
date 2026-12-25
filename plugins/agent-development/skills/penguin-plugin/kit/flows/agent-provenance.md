# Who did what

Mark everything the agent wrote, so nobody takes it for the person’s own work.

1. The agent’s name and model
2. What it is doing now
3. Who changed each file
4. The commit names the agent

## Guidelines

- Put the agent’s name and model on every reply it writes.
- While the agent works, say in one line what it is doing now.
- Mark each changed file with who changed it: the agent, the person, or both.
- When the agent commits or posts for the person, sign it as the agent.

## Do and don’t

**Do**

The reply says which agent and model wrote it.
**Don’t**

The agent’s reply looks like the person’s own message.
**Do**

The person sees which files they changed, which the agent did, and which both did.
**Don’t**

Nothing marks whose edit is whose, so undoing the agent also undid the person’s `client.ts`.
**Do**

The history names the agent beside the person who committed.
**Don’t**

The commit reads as the person’s own, so the review asks them about it.

## Related

- [Message](../message.md)
- [Changes](../changes.md)
- [Status](../status.md)
- [Review and undo](../flows/review-and-undo.md)

## Full rules

The page shows the essentials; these are the complete rules, states, copy and references, for agents and reviewers.

### Summary

Everything an agent writes carries its name: its replies, the files it changed, and the commits it made. The person can always tell the agent’s work from their own, before and after it is committed.

**Use when**

- An agent writes text, edits files or makes commits that sit next to the person’s own work.
- Several agents, or an agent and a person, work in the same session or branch.

**Don’t use when**

- The agent only answers questions and changes nothing: a reply’s byline is enough, see [Message](../message.md).
- You need to show what each call did: see [Tool calls](../flows/tool-calls.md).

### Components used

- [Message](../message.md) and Bubble: the reply, with the agent’s byline (name and model).
- [Status](../status.md): what the agent is doing now.
- [Changes](../changes.md): changed files, each marked Agent or You.
- [Badge](../badge.md): the Agent / You mark.

### States

What the person sees in each state, keyed to the [AG-UI events](https://docs.ag-ui.com/concepts/events) that drive it.

| State | AG-UI events | On screen | Ends when |
|---|---|---|---|
| Replying | `TEXT_MESSAGE_START`, `TEXT_MESSAGE_CONTENT` | The reply under the agent’s byline | `TEXT_MESSAGE_END` |
| Working | `STEP_STARTED`, `TOOL_CALL_START` | A status line under the byline: what it does now | `STEP_FINISHED` |
| Files changed | `TOOL_CALL_RESULT` of a write | The file appears in Changes, marked Agent | The person edits it too: marked Agent and You |
| Committed | `TOOL_CALL_RESULT` of a commit | The commit, with a `Co-authored-by` trailer naming the agent and model | – |

### Behaviour rules

1. Put the agent’s name and model on every reply it writes. A sub-agent uses its own name. Agent names are not translated.
2. While it works, show what it does now, in words, under that name.
3. Mark each changed file by who changed it: Agent, You, or both. Keep the mark until the change is committed or undone.
4. When the agent commits, add a `Co-authored-by` trailer with the agent’s name and model. Never commit as the person alone.
5. Text the agent wrote into the person’s own fields (a PR description, an issue) says so in a line at the end.
6. Never present the agent’s output as the person’s: no first person on their behalf, no unmarked drafts sent from their account.
7. Mark the agent with its name and an icon, never with a colour or a glow: colour is for status.

### Copy

| Moment | en | zh |
|---|---|---|
| Byline (name, then the model in muted text) | Fixer  Claude Opus 5.5 | Fixer  Claude Opus 5.5 |
| Working | Running `pnpm test src/auth` | 正在运行 `pnpm test src/auth` |
| File mark | Agent / You | Agent / 你 |
| Changed files | 3 files changed | 改动了 3 个文件 |
| Commit trailer | `Co-authored-by: Fixer (Claude Opus 5.5) <agent@penguin.ooo>` | 同左，不翻译 |
| Written by the agent | Written by Fixer. | 由 Fixer 撰写。 |
