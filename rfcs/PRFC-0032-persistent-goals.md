# PRFC-0032 Persistent Goals

[中文版](PRFC-0032-persistent-goals.zh.md)

- Feature Name: `persistent-goals`
- Start Date: 2026-12-19
- Category: Harness / Agent

## Summary
[summary]: #summary

A persistent goal is a goal that outlives the run that started it. When all that is left is to wait for background work, the model declares the goal **resting**. The harness checks that the awaited work can still report, ends the run, and starts no Task until that work reports, the user writes, or the goal's deadline arrives. Messages the user sends along the way are kept in the goal's record and restated each time the goal is re-entered, so a changed requirement survives context compaction. A persistent goal ends in exactly one of six named ways, and nothing resumes it afterwards. The mode is opt-in: a goal started without it behaves as it does today.

## Motivation
[motivation]: #motivation

Goal mode ties a goal to one run. After each Task the goal's stop hook has two answers: continue now, or stop for good. That leaves three gaps.

**Waiting costs rounds.** An Agent starts a long evaluation as a background command. Its completion report will arrive on its own, but the goal cannot wait for it: the stop hook sends the next round at once. The model can only poll, or reply that it is still waiting, and each of those is a model request and a round counted against the goal's budget and round cap. Background completion reports exist so that nobody has to poll. A goal cannot use them, because it has no state in which it is alive and not asking.

**A changed requirement is not part of the goal.** Later rounds restate the objective from the goal file. A message the user sends mid-goal lives only in the model's context. After a compaction it may be gone, and the goal goes back to pursuing the objective as first written.

**Endings are coarse.** `aborted` covers the user's stop, a failed request, the per-Task turn cap and the round cap. There is no time limit. A user who comes back to an ended goal cannot tell whether they stopped it, it broke, or it ran out of time.

The goals this affects are the ones whose wall-clock time is mostly waiting: training and evaluation jobs, builds, test suites, delegated subagents. For those, a user should be able to state a goal and a way to verify it, leave, ask a question or change a requirement at any time, see what the Agent is waiting for, and learn why it stopped.

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### Starting a persistent goal

A goal is started as persistent by an option on the goal, beside its token budget. A persistent goal may also carry a time limit. Everything else about starting a goal is unchanged.

### Resting

Background work is a command or a subagent that keeps running after the tool call that started it returned. Some background work **reports**: when it ends, its outcome arrives in the conversation by itself. Other background work is only polled: the model learns its state when it asks.

A persistent goal is **resting** when the goal is live, no Task is running on its Session, and the goal is waiting for reporting background work. The model asks for the rest: it sets the goal's status to `resting` and ends its turn. The harness then checks the request against what it knows about the Session's background work. If at least one piece of reporting work is still running, the run ends and the goal rests. If nothing running will report, the request is refused and the next round says why.

While a goal rests, the chat page shows that it is resting and what it is waiting for. Reloading the page shows the same.

### Waking

Three things wake a resting goal:

- **Awaited work reports.** The report starts a Task, followed by a message from the goal that restates where things stand. This is a new round.
- **The user writes.** The message starts a Task, and the model answers it. If the awaited work is still running when the Task ends, the goal returns to rest, and no round is counted.
- **The deadline arrives.** One wrap-up round runs and the goal ends.

Nothing else does. In particular, a resting goal is never woken to check whether it should still be resting.

### Updates

Every message the user sends while a persistent goal is live is an **update**. The goal keeps updates word for word, in the order they were sent, in its own record, and restates them with the objective whenever the goal speaks to the model. A later update overrides an earlier one where they conflict. The record is outside the model's context, so compaction cannot remove an update.

### Limits and endings

A persistent goal has up to two limits: the token budget goals already have, and a time limit, which fixes a **deadline** when the goal starts. Time spent resting counts toward the deadline, and sending a message does not move it. When either limit is reached, the goal starts no new work: one wrap-up round reports the evidence so far, what remains, and why the goal is stopping.

The user can also stop a persistent goal at any time, including while it rests. A message sent while a round is running is an update and the goal goes on. Interrupting the round to send the message is a stop followed by a message: the goal ends as `cancelled`.

A persistent goal ends in one of six ways:

| Ending | Meaning |
| --- | --- |
| `complete` | The model verified the objective, updates included, against evidence. |
| `blocked` | The model cannot proceed without the user. |
| `budget_limited` | The token budget was reached. |
| `time_limited` | The deadline passed. |
| `cancelled` | The user stopped the goal. |
| `aborted` | A request failed for good, a cap was hit, the server shut down during a round, or the awaited work was lost. |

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

A goal that is not persistent lives inside one run: when the run ends, the goal has ended. A persistent goal separates the two. Its state is the goal file, and the goal is live from its start until an ending is written there. Between those points it is either inside a run or resting.

Stop hooks are consulted after every Task of every run, whoever started the run. A resting goal therefore needs no run of its own to stay alive: the next Task on its Session ends at the same stop hook, which finds a live goal in the goal file and decides again.

### Background work as the stop hook sees it

A stop hook is told the Session's live background work: for each command or subagent, what identifies it, a label a person can read, and whether it reports. The host supplies this from its registry of running work, which is the authority on what is alive. The Trace is not: it shows that work was started, but not that it has since been lost.

Work that the model started in the background, or that the user detached, reports. Work that was merely still running when a foreground call stopped waiting for it is polled only, and its exit produces no report.

**Awaited work** is the reporting background work live on the Session when a persistent goal rests. The goal file records it.

### The status protocol

The goal file's `status` field remains the only channel from the model to the goal. For a persistent goal the model may set it to:

- `complete` or `blocked`, as in any goal;
- `resting`, to say that it has nothing to do until background work reports;
- `active`, to withdraw a rest it no longer wants.

All other values are the goal plugin's: the wrap-up state and the six endings. For a goal that is not persistent, `resting` stays outside the protocol and is handled as any unknown value is today.

### The decision at the end of a Task

For a persistent goal the stop hook acts on the first case that matches:

1. The status is `complete` or `blocked`: the goal ends so.
2. The Task was cut off. By the user's stop, the goal ends as `cancelled`. By a server shutdown, a failed request or the per-Task turn cap, it ends as `aborted`; the run's record names a shutdown (`server_shutdown`) apart from the user's stop.
3. The wrap-up round just ran: the goal ends as `budget_limited` or `time_limited`, whichever limit caused the wrap-up.
4. The round cap is reached: `aborted`.
5. The deadline has passed or the budget is used up: one wrap-up round runs next.
6. The status is `resting` and at least one piece of reporting work is live: the goal rests. The run ends, and the goal file records the awaited work.
7. Otherwise the next round starts. If the model asked to rest and nothing live will report, the round's message says so. If reporting work is live and the model did not ask to rest, the message lists that work and says that resting is available.

Case 6 is the only way into rest. The model's request alone is not enough, and live work alone is not enough: a development server the Agent started on purpose reports when it exits, but the Agent is not waiting for it to exit, and only the model knows that.

### Re-entry

Before a Task starts on a Session whose persistent goal is resting, the host consults the goal plugin through the host-triggered flow that starts a goal. It tells the plugin why the Task is starting, whether the awaited work is still able to report, and, for a user message, the user's text. The plugin updates the goal file and answers with the goal's message, which the host sends behind the input that caused the wake.

| Cause | Task input | Goal afterwards |
| --- | --- | --- |
| Awaited work reported | The report, then the goal's message: objective, updates, elapsed time, deadline, usage | `active`; a new round |
| The user wrote | The user's message, then the goal's message: what the goal is waiting for, and all updates including this one | Still `resting`; no round counted |
| The deadline arrived | The wrap-up message | Wrapping up; the last round |

The message is composed when the wake happens, from the goal file as it is then. If the deadline has passed by the time a report or a user message arrives, the plugin answers with the wrap-up message instead.

A Task that answers the user during a rest ends at the stop hook like any other. With the status still `resting` and awaited work still live, the goal rests again. If the awaited work ended during the Task, its report was delivered inside the Task, nothing is left to wait for, and the next round starts.

A rest whose awaited work can no longer report, and has no report pending, cannot be ended by a report. Re-entry detects this and ends the goal as `aborted`; the Task that triggered re-entry then runs as an ordinary Task. This is what happens to a goal that was resting on a background command when the server restarted or its Session's environment was disposed.

### Recording updates

There are two ways a user's message reaches a live persistent goal, and each is recorded by the party that sees it first:

- A message sent while the goal rests is recorded during re-entry, before the Task makes its first request.
- A message sent while a Task is running is delivered as steering. The stop hook reads it from the Trace when that Task ends.

Either way the text is appended to the goal file's updates verbatim, with leading marker blocks removed. Every message the goal sends afterwards restates the updates in order, states that a later update overrides an earlier one where they conflict, and states that a question already answered is background and need not be answered again.

### Time and usage

The start time and the deadline are absolute instants in the goal file. Elapsed time is wall-clock time since the start, rest included. Neither a user message nor a compaction changes the deadline.

Usage is counted as goal mode counts it: uncached input plus output Tokens of the main Session. Tasks that answer the user during a rest count toward it, and so does the wrap-up round. Subagents' own usage is not counted, and neither is anything the awaited work itself consumes.

Limits are checked at the end of each Task and at each re-entry. A Task already running is never cut short, so actual use can exceed a limit by up to one round plus the wrap-up round.

### Stopping, and work that reports late

The user's stop is an action on the goal. While a Task is running it interrupts the Task, and the stop hook ends the goal as `cancelled`. While the goal rests there is no Task to interrupt: the goal plugin ends the goal as `cancelled` through the host-triggered flow, and no model request is made. The existing stop of a running Task has the same result on a persistent goal. Starting another goal on the Session is a stop of the goal that is live there.

Ending a persistent goal, in any of the six ways, does not stop background work. It stops that work from reporting: the reporting work still live when the goal ends becomes polled-only work, and reports already queued for the Session are discarded, whether the work that sent them is still running or has just ended. The work stays in the Session's background work list, where the user can read its output or stop it.

A report is consumed once. The Session's report queue already delivers each report to exactly one Task. One further rule closes the remaining path: an exit that the model observes by polling produces no report. Nothing is remembered per piece of work, because one piece of work can report more than once: a subagent that is sent a follow-up reports again under the same id, and that report is a new outcome.

### What a host shows

A host derives a goal's progress from the goal hook's records on the Session's stream, whichever run they appear in, and from the goal file. From these it shows the objective, the state (working in round n, resting and on what, wrapping up, or the ending), elapsed time against the deadline, and Tokens used against the budget. After a reload it restores the same from the goal file, from whether the Session is running, and from whether the awaited work is live.

The server holds no goal record of its own. Anything a host keeps in memory about a goal, such as a deadline timer, is derived from the goal file and can be rebuilt from it.

### Hot updates and restarts

A resting goal has no running Task, so a hot update that carries Agent state across generations ([PRFC-0015](./PRFC-0015-agent-state.md#guide-level-explanation)) has nothing of the goal to carry: the Session is idle, its background work continues, and the new generation re-arms the deadline from the goal file. A swap on the incompatible path disposes Session environments, and a server restart ends every background process. An awaited command is then lost, and the goal ends as `aborted` at its next re-entry, as described under [Re-entry](#re-entry). An awaited subagent is not: when the Session next loads, the harness recovers the subagent's outcome from its Trace (its last answer, or that it was cut off) and queues it as a report, which ends the rest like any other. Until then the host reads the rest as one that can still end.

### What does not change

- Ordinary chat. A Session without a live persistent goal takes none of the paths above.
- Goals that are not persistent: their statuses, their endings, the meaning of the user's stop, and how background reports reach the Session.
- Approvals and the sandbox ([PRFC-0009](./PRFC-0009-sandbox.md#summary)). Every Task of a persistent goal runs under the Session's existing policy. An approval nobody is present to answer waits as it does today.
- The core's ignorance of goals. The two additions to the core are general: stop hooks learn about the Session's background work, and a host can stop named background work from reporting. The goal's state machine, messages and record stay in the goal plugin.

## Invariants
[invariants]: #invariants

### Resting makes no model request

> However long a persistent goal [rests](#resting), no Task runs on its Session on the goal's behalf, so the rest makes no model request and counts no round.

Rest is the absence of a run, not a Task that waits. That is what makes the property structural: there is no loop to idle and no tool call to time out, so a model cannot spend Tokens by waiting badly. Break this and the mode loses its purpose, which is that waiting is free.

### A rest can always be ended by a report

> A persistent goal [rests](#the-decision-at-the-end-of-a-task) only while some [awaited work](#background-work-as-the-stop-hook-sees-it) is still able to report, and a rest that has lost that ability ends as `aborted` at its next [re-entry](#re-entry).

The model asks to rest; the harness grants it only against live work it knows will report, and checks again whenever the goal is touched. Break this and a goal can rest on work that was polled-only, already gone, or never started, and stay resting until its deadline, or forever if it has none.

### Updates outlive the context

> Every message the user sends while a persistent goal is live is kept verbatim and in order as an [update](#recording-updates), and every later message from the goal restates it, whatever has happened to the model's context.

The goal's record, not the conversation, is where a changed requirement lives. Break this and compaction decides which of the user's requirements still apply.

### A report is consumed once

> Each outcome of [awaited work](#background-work-as-the-stop-hook-sees-it) reaches the model through one channel, once: as a report or as the result of a poll, never both and never twice.

A second delivery looks to the model like a second event, and the reasonable response to a second "candidate A finished" is to act on it again. Break this and a goal can repeat a decision it has already made.

### An ended goal stays ended

> Once a persistent goal has [ended](#limits-and-endings), no report, timer or message resumes it, and the work it was awaiting [no longer reports](#stopping-and-work-that-reports-late).

The user must be able to trust the ending they see. Break this and a goal the user cancelled an hour ago starts spending again when its evaluation finishes.

### Persistence grants nothing

> Every Task of a persistent goal runs under the approval and sandbox policy its Session already has; resting, waking and limits change when a Task starts and never what it may do.

Running unattended is the reason a user needs the policy to hold. Break this and choosing the mode becomes a security decision.

## Drawbacks
[drawbacks]: #drawbacks

- **Rest depends on the model asking for it.** A model that ends its turn without setting `resting` gets another round, which tells it that resting is available. That round is a model request the design could not avoid.
- **A model can rest on the wrong work.** If it declares a rest while the only reporting work is a long-lived service, the goal waits until the user writes, stops the service, or the deadline passes. The wait costs nothing and the page shows what the goal is waiting for, but nothing detects the mistake.
- **A rest on a command does not survive a restart.** Background commands die with the server process, so the goal ends as `aborted`. A rest on a subagent survives, and resumes only once its Session loads again.
- **Updates only grow.** They are kept verbatim and restated in every goal message. A long goal with many messages pays for them in every round.
- **Ending a goal silences its work.** A user who cancels a goal and later wants the evaluation's result has to read it from the background work list.
- **The usage figure leaves out subagents**, as it does for every goal. A persistent goal that delegates heavily under-reports.
- **The host layer learns more about goals.** It routes wakes through the goal plugin, arms a deadline timer and offers a stop for a resting goal. The core stays unaware, but the server and the Web App are not.

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

**Rest between runs, not inside one.** A wait tool that blocks inside a Task keeps the Session running for hours. Every hot update would then have to carry or stop that Task, a page reload would show a tool call in progress and nothing else, and a restart would lose the wait together with the turn around it. Ending the run costs none of that and reuses the path by which a background report already starts a Task on an idle Session.

**The model declares, the harness verifies.** Entering rest whenever reporting work is live needs no cooperation from the model, but it changes what ending a turn means. Goal mode tells the model that ending a turn does not end the goal, and models end turns freely. With a development server running, any such turn would put the goal to sleep for good. Whether the Agent is waiting is something only the model knows. Whether the wait can end is something only the harness knows. The design asks each for the fact it has.

**Verbatim updates, not a maintained summary.** Letting the model keep a running statement of its constraints is shorter, but the model then decides what the user meant, and a test cannot tell a dropped constraint from a rephrased one. Verbatim text can be checked exactly.

**Liveness from the host, not from the Trace.** A stop hook could work out pending work from the Trace: started and not yet reported. It would be wrong exactly when it matters, after work was lost without a report.

**No goal record in the server.** Deadline timers and the awaited work could live in server state. The goal file already holds them, and a second copy would have to be kept in agreement with the first across restarts and hot updates.

**Not doing this** leaves goal mode usable only for work that never waits. Users who need to wait either keep typing "continue" or let the goal poll, which costs rounds and Tokens in proportion to how long the work takes.

## Prior art
[prior-art]: #prior-art

- **Codex goals.** A goal is a durable record owned by the host. The model may only mark it complete, blocked or paused, the host accounts time and Tokens, and a continuation prompt asks the model to treat a wait as verified only when a live handle confirms it. Goal mode here already follows that shape. This RFC moves the verification from the prompt to the harness.
- **Codex persistent mode.** The model sleeps inside one long turn through a tool that ends early on new input, the app shows the sleep as resting, and a deadline counts waiting time, lets a step in progress finish, and is not extended by steering. This RFC keeps those deadline rules and the user-facing state, and replaces the in-turn sleep for the reasons given above.
- **Durable workflow engines.** A workflow that awaits a timer or a signal holds no worker while it waits, and is replayed from its recorded state when the event arrives. A resting goal is the same idea with the goal file as the recorded state.

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- Whether a persistent goal without a time limit should get a default one. A resting goal costs nothing, but one that rests on the wrong work has no other bound.
- Whether a goal that ends as `complete` should silence its awaited work, or only goals that end otherwise.
- Whether updates need a size bound, and what replaces the oldest ones if so.
- Whether the user's stop should end a goal that is not persistent as `cancelled` as well. This RFC leaves those goals as they are.
- Whether a persistent goal's usage should include its subagents.

## Future possibilities
[future-possibilities]: #future-possibilities

- **Timed check-ins.** A rest that also ends after an interval, for work that reports nowhere and has to be polled.
- **Rest on a command that survives a restart.** If background commands could be re-attached after a restart, a rest on one could survive too, as a rest on a subagent already does.
- **A deferred continuation in the stop hook contract.** "Continue when background work reports" could become a third answer beside continue and stop, which would give the same behavior to hosts other than the server.
- **The CLI.** The same goal file and hooks serve a terminal host; what is missing there is the wake routing and the display.
- **Provider-native persistence.** Where a provider offers long-running reasoning with its own clock and deadline, a persistent goal could delegate the time accounting inside a round to it.

---

## Changes

### v1.0.0

- Initial version
