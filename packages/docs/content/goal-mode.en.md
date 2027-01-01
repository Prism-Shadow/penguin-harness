---
title: Goal Mode
description: Give an agent an objective and let it keep working until the goal is complete, blocked, or out of Token budget.
---

Goal mode lets you give an agent an objective instead of a single message. The harness keeps running Tasks on the same Session, round after round, until the goal is complete, blocked, or out of Token budget. The model cannot end a goal by simply replying: it has to claim completion, or a real impasse, through the protocol described in [How a goal runs](#how-a-goal-runs).

- To start a goal from the Web App, the CLI, or the API, see [Start a goal](#start-a-goal).
- To see what happens in each round and how a goal ends, see [How a goal runs](#how-a-goal-runs).
- To cap what a goal can spend, see [Token budget](#token-budget).
- To end a goal early, see [Stop a goal](#stop-a-goal).
- To read a goal's progress from the API, see [Check a goal's state](#check-a-goals-state).
- To keep a goal live while it waits for background work, see [Persistent goals](#persistent-goals).

## Start a goal

**Before you begin**

- The agent has the `goal` plugin installed. An agent can install it from the plugin library, or from the composer when you pick goal mode.
- The agent's hooks are on: **Enable hooks** on the **Hooks** sub-page of the agent's **Plugins** tab. Hooks are on unless the Project owner switched them off.

Without the plugin, or with hooks off, the agent cannot start a goal. The Web App and the API report `409 goal_plugin_not_installed` instead of running a Task that would simply end.

### From the Web App

1. In the composer, open the `+` menu and select **Goal mode**, or type `/goal`.
2. Optional: on the goal chip, select the budget (it reads **Budget unlimited**), enter a **Token budget** such as `500k` or `2m`, and select **Save budget**. Leave it blank for no limit.
3. Write your objective as the message and send it.

Skills you select in the composer are added to the first round's message as a `[use_skills]` block, exactly like a normal send. While the goal runs, a banner above the composer shows the objective, the round, the Tokens used against the budget, and the goal's status.

### From CLI chat

In `penguin chat`, enter:

```
/goal[:<budget>] <objective>
```

For example:

```
/goal:500k make all tests pass
```

### From a one-shot run

```
penguin run --goal [budget] -m "<objective>"
```

The command exits with code 0 only when the goal completes.

### From the Server API

Send `POST /api/sessions/:id/tasks` with the body `{ input, goal: { budget } }`. Omit `budget`, or set it to `-1`, for no limit.

## The goal file

A goal's state lives in a file at `<agent_dir>/scratchpad/<session_id>/GOAL.json`, next to the model's `PLAN.md`. The file is created when the goal starts, and the stop hook rewrites it after every round.

```json
{
  "objective": "make all tests pass",
  "status": "active",
  "budget": 500000,
  "round": 3,
  "tokens_used": 123456
}
```

| Field | Written by | Meaning |
| --- | --- | --- |
| `objective` | The start script | The text every later round re-injects. |
| `status` | The model, or the hook | `complete` and `blocked` are the model's: they are its only way to talk back to the loop, and `status` is the only field it may touch. `active`, `wrapping_up` (the wrap-up round after the budget runs out), `budget_limited` and `aborted` are the hook's. |
| `budget` | The start script | The Token budget for the whole goal. `-1` means no limit. |
| `round` | The hook, every round | The round in progress. Once the status is terminal, the number of rounds that ran. |
| `tokens_used` | The hook, every round | Uncached input plus output Tokens the main Session has used so far, read from the Trace. |
| `ended` | The hook, at the end | `true` once the hook has acted on a terminal status. This tells a goal that this run just ended apart from one an earlier run ended; the hook stays silent about the latter. |

The file always holds the goal's current state, and the Web server restores the chat page's goal banner straight from it. For a persistent goal, both are true of its record instead.

A [persistent goal](#persistent-goals) keeps two files. `GOAL.record.json` is the harness's own record: the objective, the `updates` you sent, `started_at` and `deadline`, the counts, and the background work a rest is `awaiting`. `GOAL.json` shows the model the goal's state, and `status` is the only thing read back from it: besides `complete` and `blocked` the model may write `resting`, or `active` to withdraw a rest. If the model breaks or rewrites `GOAL.json`, the goal loses nothing: the file is restored before the next round, which says so if the status could not be read.

> [!NOTE]
> For a goal that is not persistent, a broken file stops the goal instead of looping forever. A file that no longer parses stops the goal as `blocked` and is renamed to `GOAL.json.broken`. A `status` value outside the protocol also counts as `blocked`.

## How a goal runs

Each round starts with a protocol message: plain user text stamped `sender: "harness"`, with no marker block. The stamp alone marks it as sent by the harness. In the Web App it appears as a compact collapsed card, **Injected by the harness**, in the same form as background notices; expand the card to read the full text.

Round 1 sends your own message first, exactly as you wrote it, with its text, images, audio clips and skill-invocation blocks. The protocol message follows it and points back at your message as the objective. Later rounds restate the objective from the goal file.

The protocol message embeds the `GOAL.json` the hook has just written, including the round, the Tokens used and the budget, so the model sees exactly the file it is asked to edit. It also sets the working rules:

- Verify completion against evidence before claiming it.
- Do not shrink the objective to an easier subset.
- Record key progress in `PLAN.md`, so it survives context compaction.

When the Task ends, the stop hook reads the Trace and the goal file, and acts on the first case that matches:

1. **The file says `complete`.** The goal is done.
2. **The file says `blocked`.** The model's final reply says what it needs from you. The rules require the same blocking condition to persist for three consecutive rounds before the model may claim `blocked`, so a passing obstacle does not end the goal.
3. **The Task was cut off**: an `abort` event from a user stop, a last request that failed for good, or the per-Task `max_turns` notice. A compaction stands for the requests inside it: one that handed off because its summary request failed is no failure, while one that failed or was stopped is. The goal ends as `aborted`. The model never got to write the file, and another round would hit the same cutoff.
4. **The wrap-up round just ran.** The goal ends as `budget_limited`.
5. **100 rounds have run.** The goal ends as `aborted`. This backstop catches a goal with no budget, or a very large one, whose model never writes the file.
6. **The budget is used up.** One wrap-up round runs next.
7. **Otherwise**, the next round starts.

### Images and audio in an objective

Describe the objective in text. You can include images in round 1, along with WAV or MP3 clips if the model supports audio input. Later rounds repeat only the objective text.

Goal mode does not accept ordinary file attachments.

## Token budget

The budget counts **uncached input plus output** Tokens. After each round, the hook adds that round's usage, read from the Trace, to `tokens_used`. Subagent Sessions have their own Traces and are not counted.

The count estimates spend; it is not a bill. Cache reads also cost money, but only a small fraction of the uncached input price. Leaving them out keeps the number a fair approximation without per-model price tables.

The budget is checked between rounds (a [persistent goal](#limits) also checks it inside one). When it runs out, the goal is not cut off mid-thought. One final wrap-up round runs instead: the model summarizes its progress, lists the remaining work, and leaves a clear next step, and it must not claim `complete` just because the budget ran out. The hook then ends the goal as `budget_limited`. A truthful `complete` written during the wrap-up round still counts.

> [!NOTE]
> Unless the goal is persistent, a round already running is never cut short, so actual spend can exceed the budget by up to one round, plus the wrap-up round.

With no budget, the goal runs until the model claims `complete` or `blocked`. That depends on the model reporting those two states honestly, with a hard stop after 100 rounds.

## Stop a goal

Stopping the current Task ends the whole goal:

- In the Web App, use the regular stop button.
- In the CLI, press Ctrl-C.

Your interruption outranks the hook. After a cutoff, no `continue` ever runs, and the goal ends as `aborted` (a [persistent goal](#how-a-persistent-goal-ends) as `cancelled`); the goal file records that too.

## Check a goal's state

Send `GET /api/sessions/:id/goal`. The server reads the Session's `GOAL.json` and returns `{ goal: { objective, status, budget, used, rounds } }`, or `{ goal: null }` when the Session has never run a goal.

A goal lives only as long as its run. If the file shows a goal the hook has not ended but the Session is not running, a crash or a killed process left it behind, and it reads as `aborted`. A [persistent goal](#persistent-goals) is answered from its own record. It also lives between runs, where it reads `resting`, and its answer carries `persistent`: when it started, its deadline, when it ended, the limit it reached, and what a rest waits for.

While a goal runs, live progress arrives on the Session's SSE channel as `goal_started`, `goal_round` and `goal_finished` events. A persistent goal publishes `goal_state` events instead, each with the same body as `GET /goal`.

Deleting the Session deletes its scratchpad, and `GOAL.json` with it.

## Persistent goals

A persistent goal is for an objective whose time is mostly spent waiting: a training or evaluation job, a build, a test suite, a subagent. An ordinary goal can only poll such work, and every poll is a model request and a round. A persistent goal **rests** instead: it stays live with no Task running and makes no model request until some of the work ends, you write, or its deadline arrives.

### Start a persistent goal

- **In the Web App:** on the goal chip, open the budget, turn on **Persistent**, and optionally enter a **Time limit** such as `2h` or `45m`. Leave it blank for no deadline.
- **From the Server API:** send `POST /api/sessions/:id/tasks` with `{ input, goal: { budget, persistent: true, timeLimit } }`, where `timeLimit` is in seconds.

The time limit fixes a deadline when the goal starts. Time spent resting counts, and sending a message does not move it.

Persistent goals need version `2027.01.01.1` or later of the goal plugin's hook package. On an agent with an older one, starting a persistent goal is refused with `409 goal_plugin_outdated`: update the plugin first.

### Resting

When all that is left is to wait for background work, the model sets the goal file's `status` to `resting` and ends its turn. The goal rests if a command of the Session is still running, or a subagent whose round reports its end. A command that merely outlived its foreground window counts too: it would normally end in silence, but while a persistent goal is live it [reports](/tools#background-completion-reports) like any other. So does a subagent that an earlier goal left at work. If there is neither, the rest is refused and the next round says why. If there is such work and the model did not ask to rest, the next round lists it, and after three rounds in a row without a tool call the goal rests by itself.

While the goal rests, the goal line above the composer reads **resting**, names the work it is waiting for, and shows the time used against the limit. A page reload shows the same.

Four things wake a resting goal:

- **Some of the work ends.** Its report starts a new round. If you stopped it, the report says so, and the model does not do it again unasked: it goes on without it, or asks you and ends the goal as `blocked`. With the report comes a message that restates the objective, your updates, the time and the Tokens used, and names the work that is still running, which is what another rest would wait for.
- **Some of the work is lost** without a report, for example with the environment it ran in. A new round starts, and the goal is told that the outcome is unknown.
- **You write.** A Task answers your message. If the work is still running when it ends, the goal rests again unless the model decides otherwise, and no round is counted. If some of the work has ended by then, the next round starts. If a request of that Task fails for good, the goal rests on, and your message goes out again with the next Task, or when you select **Retry**. A scheduled prompt is answered the same way, but is not kept as an [update](#your-messages).
- **The deadline arrives.** One wrap-up round runs.

### Your messages

Every message you send while the goal is live is kept word for word as an **update**, whether it arrives during a round, between two rounds or during a rest. One you [queue](/chat#steer-queue-or-interrupt), or send from a connected chat app, waits as usual until the run has ended: by then the goal rests or is over. Every later round restates all updates in order. When the context is compacted in the middle of a round, the running Task is told the objective and the updates again before its next request, also when that is the wrap-up, so a requirement you add is not lost with the context. A later update overrides an earlier one where they conflict. An attached image or audio clip is only noted in the update, not repeated.

### Limits

A limit takes effect at the next step, not at the end of the round. When the deadline passes or the Token budget is used up while a Task runs, the request in progress and the tool calls that have begun still finish. Before the next request the model is told to stop starting work and to sum up: the evidence so far, what remains, and why the goal is stopping. If it goes on regardless, the Task is cut off after ten more requests. When a limit is reached between Tasks, one wrap-up round runs under the same rule.

Nothing new begins once a limit is reached, whatever the Session's approval mode:

- Commands and subagents that are already running may finish. One that ends before the goal has ended still reports.
- The model can read and write files, wait for what runs, or stop it.
- Every call that may start work is refused, and its output says why: every command, every new subagent, a message to a subagent, input to a running command, and any other tool that is not read-only.

A running evaluation can therefore finish, but the next one cannot begin. Once the goal has ended, you can ask for it in an ordinary message.

If the deadline passes while a Task of the goal waits for your approval, that tool call is denied, and the Task asks for no further approval. A goal left alone overnight therefore still ends at its deadline, as long as the server keeps running. A subagent still asks, and its question stays open until you answer.

A Task that answers a scheduled prompt while the goal rests is under none of these limits, and its Tokens do not count toward the budget. If a limit is reached meanwhile, the wrap-up round follows that Task. Once a report the goal is waiting for, or a message of yours, reaches the Task, it is the goal's as well, limits included.

### How a persistent goal ends

| Ending | Meaning |
| --- | --- |
| `complete` | The model verified the objective, updates included, against evidence. |
| `blocked` | The model cannot proceed without you. |
| `budget_limited` | The Token budget was used up. |
| `time_limited` | The deadline passed. |
| `cancelled` | You stopped the goal. |
| `aborted` | A request failed for good while the goal was at work, the round cap or a Task's turn cap was hit, or the server went down while the goal was at work or resting on commands alone. |

The goal line then shows the ending and how long the goal ran. It stays there, after a page reload too, until you send the next message.

Nothing resumes a goal that has ended. You can still ask the model to go on, as an answer to a `blocked` goal does. It then works as in any conversation, with no further rounds and outside the goal's limits. **Retry** on a round that failed or that you stopped does not bring the goal back either: the model goes on with that turn alone. Unless the goal ended as `complete`, a note with your next message, with the turn you retry, or with the next report tells the model so. If the context was compacted or the model switched before that, the note repeats the objective and the updates. To have the rest done as a goal, start a new one.

To stop a persistent goal, use the stop button on the goal line. It works while the goal rests too, and makes no model request. The composer's regular stop interrupts a running round, and the goal ends as `cancelled` as well. So does [**Interrupt**](/chat#steer-queue-or-interrupt): your message then runs as an ordinary Task. Starting another goal on the Session stops a persistent goal that is resting there, also as `cancelled`.

When a persistent goal ends, in any of these ways, the background work it started keeps running but no longer reports, and its reports already queued are dropped, so nothing the goal leaves behind can start a Task. Read the output, or stop the work, from the background work list. If you start another persistent goal meanwhile, what still runs reports to that one.

Work that was already in the background when the goal started is not the goal's, and neither is work that a scheduled task's prompt starts while the goal rests, up to where a report the goal is waiting for, or a message of yours, reaches the same Task. Its report wakes a resting goal like any other, and still arrives once the goal has ended, starting an ordinary Task.

A [fork](/chat#fork-a-conversation) of the chat does not take the goal along. The goal goes on in the chat it was started in, and reads `aborted` in the copy.

> [!NOTE]
> A rest on background commands alone does not survive a server restart: the commands end with the server, the goal reads `aborted`, and your next message runs as an ordinary Task. A rest on a subagent does: when the Session next loads, the subagent's outcome is recovered from its Trace (its last answer, or that the restart cut it off) and reaches the goal like any other report. A deadline that passes before that is met then.

A change of the Project's models or credentials, or of the agent's plugins, does not disturb a resting goal. It reaches the Session once the goal has ended, so to use new credentials sooner, stop the goal and start it again.

## How it works

### The goal plugin

Goal mode is not built into the core. The `goal` plugin is a [hook package](/skills#hook-packages) with two entry scripts:

- `start.mjs` is its host-triggered [`user_prompt` hook](/agent-loop#user-prompt-hooks), marked `"trigger": "host"`: it runs when a goal starts, never on an ordinary prompt. It writes the goal file and answers with round 1's protocol message as its expansion `context`.
- `stop.mjs` is a [stop hook](/agent-loop#stop-hooks). After every Task it reads the Session's Trace and answers `continue` with the next round's message, or `stop`.

For a persistent goal, the stop hook also reads the Session's live background work from its input (`background_work`) to decide whether a rest can be granted, and its `stop` answer for a rest carries `status: resting`, which is not an ending. Everything the server has to ask the plugin outside the stop hook goes through the same host-triggered `user_prompt` command that starts a goal, with an `action` beside the prompt: `wake`, `cancel` and `abandon` (the run that carried the goal is gone) between Tasks, `ended` before the next Task after a goal that did not end as `complete`, and `limit`, `cut_off` and `restate` (the context was compacted) while a Task runs. What the plugin answers during a Task reaches the model as a `[user_steering]` message stamped `sender: "harness"`.

Nothing in the core SDK knows what a goal is. The loop that consults hooks is generic.

### Starting a goal

The server asks the Session to run the goal package's host-triggered `user_prompt` command through `Session.runUserPromptHook("goal", prompt, { budget })`: the installed `agent_state/hooks/goal/start.mjs`, which receives `{ hook: "user_prompt", session_id, trace_path, scratchpad_dir, prompt, budget }` on stdin. The server then starts the goal run with your message exactly as typed, followed by the `{ context }` the script prints, stamped `sender: "harness"`. The stop hook takes it from there.

In the SDK, a goal is therefore a plain `session.run` on an agent with the plugin installed. You start it by writing the goal file the same way: call `Session.runUserPromptHook("goal", …)`, or run the script directly.

The prompt that starts a goal is still a prompt you submitted, so other packages' `user_prompt` hooks run on it as on any other. Their contexts follow the goal's protocol message, and none of them counts as a round: a round starts only with round 1's protocol message or with the input a stop hook's `continue` injects.

### Counting and recording

For each round, the hook adds `request.total − cache_read` from every `token_usage` record since the round's harness-injected input, or, for a persistent goal, since the Task began.

Every answer the stop hook gives is recorded as a `hook` event (`name: goal`) on the stream and in the Trace. Its `output` carries the file's state: `status`, `round`, `tokens_used` and `budget`. Terminal statuses are written to the file as well, so the file and the last event agree.

### Server state

The Web server keeps no goal table. The goal endpoint reads the Session's `GOAL.json` directly, or a persistent goal's record. The SSE events are derived from the stream: the round inputs and the goal hook's events. For a persistent goal the server remembers what the record last said, and keeps a timer for the deadline. Both can be rebuilt from the record: after a hot update the new version sets the timer again, and after a restart it is set when the goal is next woken.
