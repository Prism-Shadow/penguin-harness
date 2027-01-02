# PRFC-0032 Persistent Goals

[中文版](PRFC-0032-persistent-goals.zh.md)

- Feature Name: `persistent-goals`
- Start Date: 2026-12-19
- Category: Harness / Agent

## Summary
[summary]: #summary

A persistent goal is a goal that outlives the run that started it. When all that is left is to wait for background work, the model declares the goal **resting**. The harness checks that such work is still running, ends the run, and starts no Task until some of it ends, a message arrives, or the goal's deadline passes. Messages the user sends along the way are kept in the goal's record, apart from the file the model edits, and restated whenever the goal speaks to the model, so a changed requirement survives context compaction. A limit on time or Tokens takes effect at the goal's next step, also in the middle of a round. A persistent goal ends in exactly one of six named ways, and nothing resumes it afterwards. The mode is opt-in: a goal started without it behaves as it does today.

## Motivation
[motivation]: #motivation

Goal mode ties a goal to one run. After each Task the goal's stop hook has two answers: continue now, or stop for good. That leaves three gaps.

**Waiting costs rounds.** An Agent starts a long evaluation as a background command. Its completion report will arrive on its own, but the goal cannot wait for it: the stop hook sends the next round at once. The model can only poll, which costs a model request each time, or reply that it is still waiting, which costs a round. Both spend the goal's budget. Background completion reports exist so that nobody has to poll. A goal cannot use them, because it has no state in which it is alive and not asking.

**A changed requirement is not part of the goal.** Later rounds restate the objective from the goal file. A message the user sends mid-goal lives only in the model's context. After a compaction it may be gone, and the goal goes back to pursuing the objective as first written.

**Endings are coarse.** `aborted` covers the user's stop, a failed request, the per-Task turn cap and the round cap. There is no time limit. A user who comes back to an ended goal cannot tell whether they stopped it, it broke, or it ran out of time.

The goals this affects are the ones whose wall-clock time is mostly waiting: training and evaluation jobs, builds, test suites, delegated subagents. For those, a user should be able to state a goal and a way to verify it, leave, ask a question or change a requirement at any time, see what the Agent is waiting for, and learn why it stopped.

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### Starting a persistent goal

A goal is started as persistent by an option on the goal, beside its token budget. A persistent goal may also carry a time limit. Everything else about starting a goal is unchanged.

### Resting

Background work is a command or a subagent that keeps running after the tool call that started it returned. Some background work **reports**: when it ends, its outcome arrives in the conversation by itself. Other background work is only polled: the model learns its state when it asks. While a persistent goal is live, all of it reports, since the goal goes on with nobody there to tell it.

A persistent goal is **resting** when the goal is live, no Task is running on its Session, and the goal is waiting for background work. The model asks for the rest: it sets the goal's status to `resting` and ends its turn. The harness then checks the request against what it knows about the Session's background work. If a command is still running, or a subagent that reports, the run ends and the goal rests. If there is neither, the request is refused and the next round says why. A goal that keeps ending its turns without acting while such work is running comes to rest as well.

While a goal rests, the chat page shows that it is resting and what it is waiting for. Reloading the page shows the same.

### Waking

Four things wake a resting goal:

- **Awaited work reports.** The report starts a Task, followed by a message from the goal that restates where things stand and names the work still running. This is a new round. Work that the user stopped reports as well, as stopped, and the goal does not do it again unasked.
- **Awaited work is lost.** It is gone without a report, with the environment it ran in, for example. A new round starts, and the goal is told that the outcome is unknown.
- **The user writes.** The message starts a Task, and the model answers it. If the awaited work is all still running when the Task ends, and the model has not withdrawn the rest or ended the goal, the goal returns to rest, and no round is counted. If some of it has ended meanwhile, the next round starts. A request that fails for good while the goal answers changes nothing about the rest. Any other message to the Session, such as a scheduled prompt, is answered the same way without becoming an update. What is done for it is not the goal's, and the goal's limits do not touch it.
- **The deadline arrives.** One wrap-up round runs and the goal ends.

Nothing else does. In particular, a resting goal is never woken to check whether it should still be resting.

### Updates

Every message from the user that reaches a live persistent goal is an **update**. The goal keeps updates word for word, in the order they were sent, in its own record, and restates them with the objective whenever the goal speaks to the model. A later update overrides an earlier one where they conflict. The record is outside the model's context, so compaction cannot remove an update. After a compaction in the middle of a round, the goal speaks to the running Task again.

### Limits and endings

A persistent goal has up to two limits: the token budget goals already have, and a time limit, which fixes a **deadline** when the goal starts. Time spent resting counts toward the deadline, and sending a message does not move it. When either limit is reached, the goal starts no new work. A limit takes effect at the goal's next step: a Task that is running is told to wrap up before its next model request, and a goal between two Tasks runs one wrap-up round. The wrap-up reports the evidence so far, what remains, and why the goal is stopping. A model that goes on regardless is cut off, and a call that holds up the Task at the deadline, waiting for the user's approval, is denied. So a goal nobody is watching ends at its deadline too, unless the server [restarts](#hot-updates-and-restarts) before it.

What has begun may finish, and nothing new begins. The host enforces this itself, under every approval mode, automatic approval included:

| Once a limit is reached | |
| --- | --- |
| goes on | Every command and subagent that is already running. One that ends before the goal has ended is reported to the wrap-up. |
| stays possible | Reading, writing and editing files, waiting for running work, stopping it, and the reply. |
| is refused | Every command, every new subagent, a message to a subagent, input to a running command, and any other tool that is not read-only. |

So an evaluation that is running can finish, and is reported if it does so before the goal has ended. The next candidate's cannot begin. The refusals end with the goal: what the user asks for after that runs as in any conversation. The [reference](#no-new-work-after-a-limit) has the exact rule.

The user can also stop a persistent goal at any time, including while it rests. A message sent while a round is running is an update and the goal goes on. Interrupting the round to send the message is a stop followed by a message: the goal ends as `cancelled`.

A persistent goal ends in one of six ways:

| Ending | Meaning |
| --- | --- |
| `complete` | The model verified the objective, updates included, against evidence. |
| `blocked` | The model cannot proceed without the user. |
| `budget_limited` | The token budget was reached. |
| `time_limited` | The deadline passed. |
| `cancelled` | The user stopped the goal. |
| `aborted` | A request failed for good while the goal was at work, the round cap or a Task's turn cap was hit, or the server went down while the goal was at work or resting on commands alone. |

The page keeps showing how a goal ended, and how long it ran, until the user writes again. What the user writes then is an ordinary message. The model can still go on with the objective if it is asked to, and an answer to a blocked goal does ask, but with no further rounds and outside the goal's limits.

Background work the goal started keeps running, but no longer reports. Work that was already in the background when the goal started is not the goal's: once the goal has ended, it reports as it would have without the goal.

### An example

A user starts a persistent goal with a one-hour limit: "Improve validation accuracy in at most two candidate attempts."

1. The Agent measures the baseline (80% accuracy, 1,000 tokens), starts candidate A's evaluation as a background command, sets the status to `resting` and ends its turn. The evaluation is running and will report, so the goal rests. The page reads "Resting · waiting for the evaluation of candidate A". No model request is made.
2. The user writes: "How is it going? Also add a constraint: the candidate must use no more tokens than the baseline." The message is recorded as an update. A Task answers the question. Candidate A is still running, so the goal rests again. The round counter has not moved.
3. Candidate A reports 85% accuracy and 1,200 tokens. The report starts a round, and the goal's message restates the objective and the update. The Agent rejects A because it uses more tokens than the baseline, starts candidate B in the background, and rests.
4. Candidate B reports 83% and 950 tokens. The Agent checks the saved result, keeps B, and sets the status to `complete`. Its final reply gives the evidence and the reason it stopped.

Suppose the context had been compacted between steps 2 and 3. The constraint would still be in the message that opens step 3.

Suppose instead the user had stopped the goal during step 3's rest. The goal ends as `cancelled` without a model request. Candidate B's evaluation keeps running and can be inspected or stopped from the background work list, but when it finishes nothing starts.

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### Goal lifetime and run lifetime

A goal that is not persistent lives inside one run: when the run ends, the goal has ended. A persistent goal separates the two. Its state is the goal's record, and the goal is live from its start until an ending is written there. Between those points it is either inside a run or resting.

Stop hooks are consulted after every Task of every run, whoever started the run. A resting goal therefore needs no run of its own to stay alive: the next Task on its Session ends at the same stop hook, which finds a live goal in the record and decides again.

### The record and the goal file

A persistent goal keeps apart what the harness knows from what the model may say.

- The **record** holds the objective, the updates, the start and the deadline, the budget, the round, the usage, what a rest waits for, when the goal's own work was started, and the ending. The goal plugin writes it, and the model is not asked to touch it.
- The **goal file** is the model's channel. It shows the model the goal's state, and the harness reads one thing back from it: the `status`.

Whatever else the model does to the goal file costs the goal nothing. A file that is broken, emptied, or written anew from the state the model was shown is restored from the record before the next Task, and the next working round says so if the status could not be read. The goal file is written only between Tasks, when no tool call of the model's can be editing it; what a running Task adds to the goal goes to the record alone. A goal whose record itself is gone cannot go on without its objective, and ends as `blocked`.

The host writes an ending into the record itself in two cases: when the plugin cannot be asked, because it was removed or its script fails, so that the user's stop and the deadline always hold; and in a [fork](#hot-updates-and-restarts) of the Session.

### Background work as the stop hook sees it

A stop hook is told the Session's live background work: for each command or subagent, what identifies it, a label a person can read, and whether it reports. The host supplies this from its registry of running work, which is the authority on what is alive. The Trace is not: it shows that work was started, but not that it has since been lost.

Work that the model started in the background, or that the user detached, reports, and so does a subagent that was still running when its foreground call stopped waiting. Two ends are silent otherwise: that of a command that was merely still running then, which the model has to poll, and that of a subagent's round the user stops, who knows of it. While a persistent goal is live the host has both reported. The goal goes on with nobody there, and an end nobody mentions, just before the model asks to rest, would leave it resting on whatever else happens to run.

**Awaited work** is the work a persistent goal rests on: every command still running on the Session, and every subagent whose round reports. A round the user started in a subagent's own conversation is the user's and does not count. The record holds the awaited work.

### The status protocol

The goal file's `status` field remains the only channel from the model to the goal. For a persistent goal the model may set it to:

- `complete` or `blocked`, as in any goal;
- `resting`, to say that it has nothing to do until background work reports;
- `active`, to withdraw a rest it no longer wants.

As in any goal, the model may claim `blocked` only once the same obstacle has stood for several rounds. A decision that is the user's needs no such wait. Work that was stopped on purpose is not done again unasked, and a goal that cannot be met without it asks the user and ends as `blocked` at once. A rest is no way to wait for an answer: it is granted on running work, which has nothing to do with the question.

All other values are the goal plugin's: the wrap-up state and the other four endings. In a wrap-up only `complete` and `blocked` still count. A value the model may not write is put back, and the next working round says so. For a goal that is not persistent, `resting` stays outside the protocol and is handled as any unknown value is today.

### The decision at the end of a Task

For a persistent goal the stop hook acts on the first case that matches:

1. The status is `complete` or `blocked`: the goal ends so.
2. The user stopped the Task: the goal ends as `cancelled`.
3. The Task was a wrap-up, or became one: the goal ends as `budget_limited` or `time_limited`, whichever limit caused it, and however the Task itself ended.
4. The Task was cut off in another way, by a server shutdown, a failed request or the per-Task turn cap: `aborted`. The run's record names a shutdown (`server_shutdown`) apart from the user's stop. Not so when the status is `resting` and the goal has something to wait for: there was nothing else left to do, and the goal goes on resting. What has ended the rest meanwhile, a report, a loss or the deadline, wakes it next.
5. The round cap is reached: `aborted`.
6. The deadline has passed or the budget is used up: one wrap-up round runs next.
7. Work the goal can [await](#background-work-as-the-stop-hook-sees-it) is running, and the status is `resting` or the goal has ended several rounds in a row without acting: the goal rests. The run ends, and the record names the awaited work. Not so after a Task that answered a message at rest, if some of the work the goal was resting on ended meanwhile: that rest is over.
8. Otherwise the next round starts. If the model asked to rest and no such work is running, the round's message says so. If work ended while the goal answered a message, the message names it, apart from what still runs. If work is running and the model did not ask to rest, the message lists it and says that resting is available.

Live work alone is not enough for a rest: a development server the Agent started on purpose is running too, but the Agent is not waiting for it to end, and only the model knows that. The exception in case 7 is a goal that shows it has nothing to do, round after round. For the same reason a goal does not go on resting on what is left of its work: the status has said `resting` since before the rest of it ended, and what is left may be such a server.

### Inside a running Task

One Task can run for hours, so a goal that is heard only between Tasks would meet its limits late and lose its context early. The host follows the Task that carries a persistent goal and, between two of its model requests, passes on what the goal plugin has to say:

- **A limit was reached.** The request in progress finishes, and so do the tool calls that have begun. From then on the host lets [no new work](#no-new-work-after-a-limit) begin. Before the next request the Task is told to wrap up, and what remains of it is the wrap-up. The Task may make a small, fixed number of further requests. After those the host stops it, and the goal still ends by the limit.
- **The context was compacted.** The message that opened the round, and the messages the user sent during it, are no longer in the context. Before its next request the Task is told the objective, all updates including those it has just received, how the goal works, and what still runs in the background. That holds whatever else happens at the same moment. When a limit is reached, the wrap-up is told all of it. When a message comes in just as the Task is over, so is the Task that goes on for it. When the provider refuses a request and a new context takes over, so is the turn that is sent again.

A Task that is about to end by itself is told nothing, because the stop hook decides at its end. Once a limit is reached, the running Task asks for no approval: a call that would need one is denied. If the deadline arrives while the Task waits for an approval, that call is denied too, because the answer might never come. A subagent's question stays open. It belongs to work that has begun, and a Task that waits for a subagent gives up by itself after a while.

A Task that answers somebody else's message during a rest is told of no limit and runs to its end. If a limit is reached meanwhile, the wrap-up round follows it. Once the Task [acts for the goal as well](#stopping-and-work-that-reports-late), the limits are its own.

### No new work after a limit

From the moment a limit is reached, the host checks each tool call of a Task that carries the goal. The check comes before the installed hooks and before any approval, so neither a hook that allows the call nor an approval mode that allows everything lets it through. It does not wait for the model to be told: when the deadline passes in the middle of a reply, the calls that follow in that reply are checked too. Tokens are counted as a reply ends, so the calls of the reply that uses up the budget are part of the request in progress.

A call that may start work is refused. The tool and its arguments tell which may:

- A tool whose permission level is read-only starts none, and neither do the file tools.
- Waiting for a command or a subagent that is running starts none, and neither does stopping it.
- Anything else may. That is every shell command, because its text does not tell a look at a result from the start of the next attempt; a message to a subagent and input to a command, even one that is running, because either can hand over the next attempt; and any other tool that is not read-only.

The refusal is the call's output. It names the limit and what is still possible, and is recorded like the answer of a pre-tool-use hook. The model is told the same with the wrap-up message, so it need not find out by trying.

The check covers the goal's own Session. A subagent that is running when the limit is reached goes on with what it was asked for, its own commands included. It is one piece of work, and its outcome may be the one the user is waiting for. Under an approval mode that asks, it still asks. The model or the user can stop it.

The core already consults the installed hooks ahead of each tool call. What it gains is that the host can pass a check of its own with a run, which is asked first.

### Re-entry

Before a Task starts on a Session whose persistent goal is resting, the host consults the goal plugin through the host-triggered flow that starts a goal. It tells the plugin why the Task is starting, which background work is still running, whether a report is queued, and, for a user message, the user's text. The plugin updates the record and answers with the goal's message, which the host sends behind the input that caused the wake.

| Cause | Task input | Goal afterwards |
| --- | --- | --- |
| Awaited work reported | The report, then the goal's message: objective, updates, elapsed time, deadline, usage, work still running | `active`; a new round |
| Awaited work is lost | The goal's message, which names the work and says its outcome is unknown | `active`; a new round |
| The user wrote | The user's message, then the goal's message: what the goal is waiting for, the objective, and all updates including this one | Still `resting`; no round counted |
| The deadline arrived | The wrap-up message | Wrapping up; the last round |

The message is composed when the wake happens, from the record as it is then, and a report that comes meanwhile follows it. If the deadline has passed by the time a report or a user message arrives, the plugin answers with the wrap-up message instead. Somebody else's message is answered all the same, and the wrap-up round follows.

A Task that answers the user during a rest ends at the stop hook like any other. With the status still `resting` and all the awaited work still running, the goal rests again. If some of it ended during the Task, with its report delivered there or without one, the next round starts, as it would have without the message.

A piece of awaited work is lost when it no longer runs, or no longer reports, and no report is queued. The host that watched it notices this at once, and wakes the goal, also when other awaited work is still running. If a message of the user's comes first, it is an update, and the new round answers it. A report that had reached a Task which then broke off is not lost: it goes out again with that turn, in front of the round. A server that starts anew has watched nothing. It finds a rest on commands alone, whose processes ended with the previous server, or a round whose run is gone. Such a goal reads as `aborted`, and the next re-entry ends it so; the Task that triggered re-entry then runs as an ordinary Task.

An unfinished turn that the user sends again brings no message of its own. With a goal at rest that a report can still wake, it goes on as it was, whoever's message it answers, and the goal adds nothing. Any other goal is over, or ends as `aborted` first, and the turn runs as an ordinary Task. It may be a round of that goal's, whose model counts on the next one, so the [word that the goal is over](#stopping-and-work-that-reports-late) goes with it and asks for that turn alone.

### Recording updates

A user's message reaches a live persistent goal in one of three ways:

- Sent while the goal rests, it is recorded during re-entry, before the Task makes its first request.
- Sent while a Task is running, it is delivered as steering. The goal plugin reads it from the Trace when that Task ends, or earlier, whenever the goal speaks to the Task. A Task that never came to its end, for the server was killed, is read when the goal is woken next.
- Sent between two Tasks of a run, when there is no Task to steer, it is held and handed to the next one as steering. It does not wait behind the whole goal. The same goes for a message that a Task took but never delivered, because it was just giving up its context. If the run ends first, it is a message to a goal at rest, or an ordinary message.

A message that the user queues to follow the run, instead of sending it into the run, waits for the run to end, as it does today. It then reaches the goal at rest, or is an ordinary message if the goal is over.

In each case the text is appended to the record's updates verbatim, with leading marker blocks removed and a note in place of an image or an audio clip. Every message the goal sends afterwards restates the updates in order, states that a later update overrides an earlier one where they conflict, and states that a question already answered is background and need not be answered again.

### Time and usage

The start time and the deadline are absolute instants in the record. Elapsed time is wall-clock time since the start, rest included. Neither a user message nor a compaction changes the deadline.

Usage is counted as goal mode counts it: uncached input plus output Tokens of the main Session. Tasks that answer the user during a rest count toward it, and so does the wrap-up round. A Task that answers somebody else's message counts from where it turns to the goal, if it does. Subagents' own usage is not counted, and neither is anything the awaited work itself consumes.

Limits are checked at every step: between the requests of a running Task, at the end of each Task, at each re-entry, and by a timer at the deadline. Actual use can exceed a limit by the request in progress and the wrap-up, whose length is bounded.

### Stopping, and work that reports late

The user's stop is an action on the goal. While a Task is running it interrupts the Task, and the stop hook ends the goal as `cancelled`. Between two Tasks of a run, as the goal comes to rest, or while it rests, there is no Task to interrupt: the goal plugin ends the goal as `cancelled` through the host-triggered flow, and no model request is made. The existing stop of a running Task has the same result on a persistent goal. Starting another goal on the Session is a stop of the goal that is live there; a start that is refused leaves that goal as it was.

Ending a persistent goal, in any of the six ways, does not stop background work. It stops the goal's **own work** from reporting: commands and subagent rounds started since the goal began, and commands that report only because the goal was live, become polled-only work, and reports already queued from them are discarded. The work stays in the Session's background work list, where the user can read its output or stop it. A persistent goal that starts while it runs has it report again, and can rest on it.

Work that was to report before the goal began is not the goal's, and neither is work started by a Task that answered somebody else's message meanwhile, such as a schedule's prompt. Once a report the goal waits for reaches that Task, or the user writes into it, it acts for the goal as well, and what it starts from then on is the goal's. While the goal is live, such a report wakes a rest like any other. Once the goal has ended, the report still arrives, and starts an ordinary Task.

The model may not know by then that the goal is over. When the user stopped the goal, or its run broke off, no Task was left to say so. When the user answers a blocked goal, or asks for more after a limit, the goal seems to go on. Unless the goal is complete, the next Task therefore carries one message from the goal plugin, whether a message, a report or an unfinished turn sent again starts it. It says that the goal has ended and no round follows any more, that the objective is to be continued only if the user asks for that, as an answer to a blocked goal does, and that the work the goal started no longer reports. Without it, a model could go on with a goal the user has cancelled, wait for a result that will not come, or end its turn and count on a round that never starts. If the context was compacted or the model switched after the goal last spoke, the message also gives the objective, the updates and the work that still runs, for the model would have nothing to go on with otherwise. A Task that breaks off before the model has answered sends the message again with its turn. If the context has been replaced by then, as when the user moves to another model in an outage, it is given once more, with all of that.

An outcome is announced once. The Session's report queue already delivers each report to exactly one Task. One further rule closes the remaining path: a poll that sees the end takes the report's place, and withdraws one that is still queued. A model that polls again later is answered again, because it asked. Nothing is remembered per piece of work, because one piece of work can report more than once: a subagent that is sent a follow-up reports again under the same id, and that report is a new outcome.

### What a host shows

A host derives a goal's progress from the record, from the running Task's usage, and from whether a run carries the goal. From these it shows the objective, the state (working in round n, resting and on what, wrapping up, or the ending), elapsed time against the deadline, and Tokens used against the budget. A page that followed the goal and a page that was just loaded are given the same state, so they cannot disagree.

The server holds no goal record of its own. What it keeps in memory about a goal, such as the state it last read and a deadline timer, can be rebuilt from the record.

### Hot updates and restarts

A hot update carries Agent state across generations ([PRFC-0015](./PRFC-0015-agent-state.md#guide-level-explanation)), and what the host knows of a goal is part of that state. A resting goal goes on resting, and the new generation re-arms its deadline, or meets it if it has passed meanwhile. A round in progress finishes in the generation that started it, and the new one answers for the goal from then on: for the user's messages, the stop, and the rest that follows. A swap on the incompatible path disposes Session environments, and a server restart ends every background process. An awaited command is then lost, and a goal that rested on commands alone ends as `aborted` at its next re-entry, as described under [Re-entry](#re-entry). An awaited subagent is not lost: when the Session next loads, the harness recovers the subagent's outcome from its Trace (its last answer, or that it was cut off) and queues it as a report, which ends the rest like any other. Until then the host reads the rest as one that can still end, and a deadline that passes is met when the Session loads. The subagents of goals that have already ended are left out of this recovery: they fell silent with their goal, and the record keeps when such work was started, also after another goal has taken the goal's place. One that the model has sent a message since the goal's end is recovered, because its report was promised again.

A fork of the Session does not take a live goal along. The goal goes on in the Session it was started in and reads `aborted` in the copy. The two share a Workspace, and a goal running in both would work against itself.

A change of the Project's models or of the Agent's plugins otherwise moves an idle Session to a new runtime. While a goal rests on running work, the Session stays on the runtime that work lives in, and the change reaches it once the goal has ended. Until then the goal, and its answers to the user, use the settings the Session was loaded with.

### What does not change

- Ordinary chat. A Session that never ran a persistent goal takes none of the paths above. What every Session gets are the three additions to the core, below, the rule that a poll takes the report's place, and that a message still queued goes along when a refused turn is sent again.
- Background work from before a goal. Once the goal has ended, it reports, or waits to be polled, as it would have without the goal.
- Goals that are not persistent: their statuses, their endings and the meaning of the user's stop.
- Approvals and the sandbox ([PRFC-0009](./PRFC-0009-sandbox.md#summary)). Every Task of a persistent goal runs under the Session's existing policy. An approval nobody is present to answer waits as it does today, but does not hold up a Task past the goal's deadline.
- The core's ignorance of goals. The three additions to the core are general: stop hooks learn about the Session's background work; a host can have every end of background work reported, or take back reports by since when they have been owed; and a host can pass a check of its own for the tool calls of a run. The goal's state machine, messages and record stay in the goal plugin.

## Invariants
[invariants]: #invariants

### Resting makes no model request

> However long a persistent goal [rests](#resting), no Task runs on its Session on the goal's behalf, so the rest makes no model request and counts no round.

Rest is the absence of a run, not a Task that waits. That is what makes the property structural: there is no loop to idle and no tool call to time out, so a model cannot spend Tokens by waiting badly. Break this and the mode loses its purpose, which is that waiting is free.

### A rest always has an end

> A persistent goal [rests](#the-decision-at-the-end-of-a-task) only on running [work](#background-work-as-the-stop-hook-sees-it) that will report its end, and a rest that loses its work wakes the goal or, after a restart, ends it as `aborted` at its next [re-entry](#re-entry).

The model asks to rest; the harness grants it only against work it knows is running, makes that work report, and notices when it is lost. Break this and a goal can rest on work that ends in silence, is already gone, or was never started, and stay resting until its deadline, or forever if it has none.

### A limit is met at the next step

> Once a persistent goal has reached a [limit](#limits-and-endings), it makes no request beyond the [wrap-up](#inside-a-running-task), whose length is bounded whatever the model does.

A limit is the user's reason to leave the goal alone. Break this and a round that never ends, or a model that ignores what it is told, spends without bound, and the limit only decides what the ending is called.

### Nothing new starts after a limit

> Once a persistent goal has reached a [limit](#limits-and-endings), the host refuses every tool call of its Tasks that [may start work](#no-new-work-after-a-limit), whatever the approval mode, and whether or not the model has been told.

The message at the limit asks; this makes sure. Break this and a goal left alone under automatic approval begins its next attempt after the deadline, and leaves running just what the limit was set to prevent.

### The goal takes only a status from the model

> Of everything the model writes to the [goal file](#the-record-and-the-goal-file), a persistent goal takes only the [status](#the-status-protocol) it asks for; the objective, the updates, the limits and the usage are read from the record, where only the goal plugin writes them.

The model edits the goal file by hand, and a careless edit is an ordinary mistake. Break this and one such edit erases the user's requirements, or the deadline, without anyone noticing.

### Updates outlive the context

> Every message from the user that reaches a live persistent goal is kept verbatim and in order as an [update](#recording-updates), every later message of the live goal restates it, and a running Task whose context was compacted is told it again before its next request, a wrap-up included.

The goal's record, not the conversation, is where a changed requirement lives. Break this and compaction decides which of the user's requirements still apply.

### A report is consumed once

> Each outcome of [awaited work](#background-work-as-the-stop-hook-sees-it) is announced to the model once: by a report, or by the poll that sees the end and takes the report's place, never by both.

A model that polls again asks for the outcome, and gets it. A second announcement looks to it like a second event, and the reasonable response to a second "candidate A finished" is to act on it again. Break this and a goal can repeat a decision it has already made.

### An ended goal stays ended

> Once a persistent goal has [ended](#limits-and-endings), no report, timer or message resumes it, and the work it started [no longer reports](#stopping-and-work-that-reports-late).

The user must be able to trust the ending they see. Break this and a goal the user cancelled an hour ago starts spending again when its evaluation finishes.

### Persistence grants nothing

> Every Task of a persistent goal runs under the approval and sandbox policy its Session already has; resting, waking and limits never let it do more.

Running unattended is the reason a user needs the policy to hold. Break this and choosing the mode becomes a security decision.

## Drawbacks
[drawbacks]: #drawbacks

- **Rest depends on the model asking for it.** A model that ends its turn without setting `resting` gets another round, which tells it that resting is available. A few such rounds can pass before the goal rests by itself, and each is a model request the design could not avoid. A model that polls in every round never gets there, because only rounds without a tool call count.
- **A model can rest on the wrong work.** If it declares a rest while the only work running is a long-lived service, the goal waits until the user sets it right, the service stops, or the deadline passes. The wait costs nothing, the page shows what the goal is waiting for, and a message that opens a round after a rest says what another rest would wait for, but nothing detects the mistake.
- **A report can cost a round too many.** When awaited work ends while the goal answers a message, the next round starts even if the model has dealt with the report in its answer. The harness cannot tell that from a report that went unnoticed.
- **A rest on a command does not survive a restart.** Background commands die with the server process, so a goal that rested on nothing else ends as `aborted`. A rest on a subagent survives, and resumes only once its Session loads again.
- **Updates only grow.** They are kept verbatim and restated in every goal message. A long goal with many messages pays for them in every round.
- **A wrap-up cannot run a command**, not even to list a directory or copy an artifact. It has the file tools, and what they cannot do stays undone. To let harmless commands through, the harness would need a list of them, and a shell makes such a list easy to walk past.
- **Ending a goal silences its work.** A user who cancels a goal and later wants the evaluation's result has to read it from the background work list.
- **The usage figure leaves out subagents**, as it does for every goal. A persistent goal that delegates heavily under-reports.
- **The host layer learns more about goals.** It routes wakes through the goal plugin, follows the Task that carries the goal, arms a deadline timer and offers a stop for a resting goal. The core stays unaware, but the server and the Web App are not.
- **The goal speaks more.** A Task that is compacted several times is told the goal each time, and every telling costs Tokens.

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

**Rest between runs, not inside one.** A wait tool that blocks inside a Task keeps the Session running for hours. Every hot update would then have to carry or stop that Task, a page reload would show a tool call in progress and nothing else, and a restart would lose the wait together with the turn around it. Ending the run costs none of that and reuses the path by which a background report already starts a Task on an idle Session.

**The model declares, the harness verifies.** Entering rest whenever reporting work is live needs no cooperation from the model, but it changes what ending a turn means. Goal mode tells the model that ending a turn does not end the goal, and models end turns freely. With a development server running, any such turn would put the goal to sleep for good. Whether the Agent is waiting is something only the model knows. Whether the wait can end is something only the harness knows. The design asks each for the fact it has.

**Heard inside a Task, not only between Tasks.** Checking limits when a Task ends is simpler, and it is what a goal that is not persistent does. A persistent goal's Task may run for hours on its own, so a limit that waits for its end is not one the user can rely on. Stopping the Task at the limit would be exact, but it would also throw away the summary the user comes back for. The design tells the Task first and stops it second.

**The host refuses; it does not only ask.** The message at the limit tells the model to start nothing new. A model that starts the next attempt all the same meets nothing else in its way under automatic approval. Cutting the Task off at the limit would prevent that too, but would lose the reply. Taking the tools out of the request would change its prefix, so the last requests would find nothing in the provider's cache. A refusal costs one request and tells the model why.

**A record apart from the file the model edits.** One file for both is simpler, and is what goal mode has. A model that rewrites the file from the part it was shown then erases the rest, and with updates and a deadline in it there is much more to lose.

**Verbatim updates, not a maintained summary.** Letting the model keep a running statement of its constraints is shorter, but the model then decides what the user meant, and a test cannot tell a dropped constraint from a rephrased one. Verbatim text can be checked exactly.

**Liveness from the host, not from the Trace.** A stop hook could work out pending work from the Trace: started and not yet reported. It would be wrong exactly when it matters, after work was lost without a report.

**The goal's own work goes by time, not by what it awaited.** A rest awaits every piece of work that runs, because the harness cannot tell which one the model means. Silencing the awaited work at the goal's end would therefore silence what the user had started before the goal as well. Since when a report has been owed is a fact the core has, and it tells the two apart without asking the model.

**No goal record in the server.** Deadline timers and the awaited work could live in server state. The goal's record already holds them, and a second copy would have to be kept in agreement with the first across restarts and hot updates.

**Not doing this** leaves goal mode usable only for work that never waits. Users who need to wait either keep typing "continue" or let the goal poll, which costs rounds and Tokens in proportion to how long the work takes.

## Prior art
[prior-art]: #prior-art

- **Codex goals.** A goal is a durable record owned by the host. The model may only mark it complete, blocked or paused, through a tool of its own. The host accounts time and Tokens at every step, and when the budget is crossed it tells the running turn to start nothing new and wrap up. A continuation prompt asks the model to treat a wait as verified only when a live handle confirms it. This RFC takes over the host-owned record and the limit that reaches a running turn, adds an end for a turn that ignores it, and moves the verification of a wait from the prompt to the harness.
- **Codex persistent mode.** The model sleeps inside one long turn through a tool that ends early on new input, the app shows the sleep as resting, and a deadline counts waiting time, lets a step in progress finish, and is not extended by steering. This RFC keeps those deadline rules and the user-facing state, and replaces the in-turn sleep for the reasons given above.
- **Durable workflow engines.** A workflow that awaits a timer or a signal holds no worker while it waits, and is replayed from its recorded state when the event arrives. A resting goal is the same idea with the goal's record as the recorded state.

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- Whether a persistent goal without a time limit should get a default one. A resting goal costs nothing, but one that rests on the wrong work has no other bound.
- Whether a goal that ends as `complete` should silence its own work, or only goals that end otherwise.
- Whether updates need a size bound, and what replaces the oldest ones if so.
- Whether the user's stop should end a goal that is not persistent as `cancelled` as well. This RFC leaves those goals as they are.
- Whether a persistent goal's usage should include its subagents.
- Whether `blocked` should let a persistent goal wait for the user's answer instead of ending it.

## Future possibilities
[future-possibilities]: #future-possibilities

- **Timed check-ins.** A rest that also ends after an interval, for work that reports nowhere and has to be polled.
- **Rest on a command that survives a restart.** If background commands could be re-attached after a restart, a rest on one could survive too, as a rest on a subagent already does.
- **A deferred continuation in the stop hook contract.** "Continue when background work reports" could become a third answer beside continue and stop, which would give the same behavior to hosts other than the server.
- **The CLI.** The same record and hooks serve a terminal host; what is missing there is the wake routing and the display.
- **Provider-native persistence.** Where a provider offers long-running reasoning with its own clock and deadline, a persistent goal could delegate the time accounting inside a round to it.

---

## Changes

### v1.0.0

- Initial version
