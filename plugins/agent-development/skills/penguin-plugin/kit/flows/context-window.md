# Context window

Never let the window fill or shrink without the person seeing it.

## Guidelines

- Show how full the window is beside the composer: orange from 80%, red at the compaction limit.
- Leave a line where the context was compacted, with its size before and after.
- List what the compaction dropped, so the person knows what to give back.
- Let the person pin files and instructions that must survive a compaction.

## Do and don’t

**Do**

The person sees the window filling while there’s still room.
**Don’t**

The first sign is an error, after the turn is lost.
**Do**

The person sees the `pnpm test` output is gone.
**Don’t**

Nothing says what the agent no longer sees.
**Do**

`AGENTS.md` comes through word for word, so the agent still runs `pnpm test`.
**Don’t**

`AGENTS.md` was summarized, and the agent now runs `yarn test`.

## Related

- [Context](../context.md)
- [Compaction](../compaction.md)
- [Trace](../trace.md)
- [Sub-agents](../flows/subagents.md)

## Full rules

The page shows the essentials; these are the complete rules, states, copy and references, for agents and reviewers.

### Summary

A model sees a fixed number of tokens. A long session fills that window, and something must give: the harness compacts the conversation into a summary, or the next turn fails. The person should see the window filling while there is still room, see where a compaction happened and what it cost, and be able to keep the things that must not be summarized.

**Use when**

- A session can run long enough to reach the model’s context window.
- The harness compacts, trims tool results or drops files from the context on its own.

**Don’t use when**

- You are showing spend, not space: cost belongs with the run’s usage (see [Context](../context.md) for the breakdown).
- The person picks a model by its window size: that is the model selector’s description.

### Components used

- [Context](../context.md): the meter beside the composer. It turns orange at 80% (`CONTEXT_WARNING`) and red at 95% (`CONTEXT_DANGER`), and opens to the input, output, reasoning and cache breakdown.
- [Compaction](../compaction.md): the line a compaction leaves, with the size before and after, opening to what was pinned, kept, summarized and dropped.
- [Trace](../trace.md): the line sits among the turn’s other lines.
- [Toast](../toast.md): Undo after unpinning.

### States

| State | Trigger | On screen | Ends when |
|---|---|---|---|
| Not measured | No usage reported yet | The meter shows “–” | The first `RUN_FINISHED` whose `metadata` carries usage |
| Calm | Under 80% | The meter, neutral | 80% is crossed |
| Filling | 80% to 95% | The meter turns orange; beside it, the point where it compacts (“Compacts at 95%”) | The person compacts, or 95% is crossed |
| Compacting | The harness starts a compaction (a `STEP_STARTED` or an `ACTIVITY_SNAPSHOT` of its own type) | A Compaction line, running, with no figures; the composer stays usable | The summary is ready |
| Compacted | The compaction finished | The Compaction line with before → after, closed; the meter drops | The next compaction |
| Failed | The compaction errored | “Couldn’t compact the context”; the context is unchanged | The person retries, or starts a new session |

AG-UI has no compaction event: report it as a step or an activity, and send the before and after counts with it.

### Behaviour rules

The meter:

1. Show the meter beside the composer whenever a session is open, with the percentage of the window used.
2. Turn it orange at 80% and red at 95%. Never use color below 80%.
3. From 80%, say what happens next beside the meter: the point where it compacts, or that the next turn may fail if the harness doesn’t compact.
4. Base the meter on what the next request will send, not on what has been spent.

The compaction:

5. Leave one Compaction line in the conversation where the compaction happened, never only a toast.
6. Show the size before and after on the line once it is done.
7. Keep the line closed. It opens to four groups in this order: pinned, kept, summarized, dropped. Leave out an empty group.
8. Name each item by what the person would recognise: a file path, a tool call with its command, “the first 40 turns”. Give each its size.
9. If the compaction fails, say so and keep the context as it was. Never drop parts silently instead.

Pinning:

10. Let the person pin a file, an instruction or a message. A pinned part is sent word for word after every compaction.
11. Pin the project’s instruction files (`AGENTS.md`, `CLAUDE.md`) by default, and show them under Pinned.
12. Show the pinned total in the meter’s breakdown. If pinned parts alone pass 50% of the window, say so when the person pins.
13. Unpinning applies from the next compaction and offers Undo in a toast.

### Copy

| Moment | en | zh |
|---|---|---|
| Meter, filling | Compacts at 95% | 达到 95% 时压缩 |
| Meter, no compaction | The next turn may not fit | 下一轮可能放不下 |
| Running | Compacting the context | 正在压缩上下文 |
| Done | Compacted the context {before} → {after} tokens | 已压缩上下文 {before} → {after} Token |
| Failed | Couldn’t compact the context | 上下文压缩失败 |
| Groups | Pinned / Kept / Summarized / Dropped | 已固定 / 原样保留 / 已概括 / 已丢弃 |
| Pin | Pin to context | 固定到上下文 |
| Unpinned | Unpinned {name} · Undo | 已取消固定 {name} · 撤销 |
