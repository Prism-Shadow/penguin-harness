---
title: The Agent Loop
description: How session.run drives Tasks and turns: approval flow, concurrent tool execution, hooks, mid-run steering, automatic reconnect, and compaction.
---

The SDK's single execution entry point is `session.run(newMessages, opts?)`. The input is the list of new records, called the Prompt. The return value is an async generator that streams [AMSP records](/amsp-records). One `run` call drives one complete Task, which ends when the model produces a final answer with no tool calls. A [stop hook](#stop-hooks) can ask for more, in which case the same `run` call drives several Tasks in a row.

This page shows the `context_engine`'s overall flow first, then breaks down each stage. The message-level observable timeline and the ordering guarantees are covered on [Message Flow & Ordering](/message-flow). Source: `packages/core/src/engine/context-engine.ts`.

## The loop at a glance

The diagram traces one `run` call from entry to return.

```text
session.run(newMessages, { approve, signal })
  │  carry-over from a previous interrupt? → prepend to this run's input
  │  the user's own Prompt? → user_prompt hooks; each context follows it
  ▼
┌── turn loop (≤ max_turns; default -1 = no cap) ───────────────┐
│                                                               │
│  request_begin                                                │
│  LLM.streamGenerate(newMessages)                              │
│    ├─ streams partial_* fragments + complete msgs             │
│    ├─ for each complete tool_call:                            │
│    │     pre_tool_use hooks (if installed), then              │
│    │     approve(toolCall) ──deny──► synthetic aborted output │
│    │          │allow           (approvals sequential;         │
│    │          ▼                 decision audited)             │
│    │     Environment.executeTool ──► runs concurrently,       │
│    │                                 output streams back      │
│    └─ LLMOutcome:                                             │
│         retryable ──► reconnect within the turn               │
│          (≤5 fruitless, with [turn_retried]; tools not rerun) │
│         fatal ──► keep carry-over, run returns (no abort)     │
│  token_usage + request_end (at LLM-stream end; not waiting    │
│                              for tools)                       │
│                                                               │
│  tool outputs reordered to original call order ──► next turn  │
│  no tool_call this turn? ──► Task ends                        │
│  compaction trigger (context/turns)? ──► summarize/discard    │
│                                          + Trace rotation     │
└───────────────────────────────────────────────────────────────┘
  │
  ▼
stop hooks (each answer → a `hook` event; the first `continue` ──► its input
becomes the next Task's user message, same run) ── no continue? ──► run returns

signal fires (any point) ──► emit abort + build carry-over ──► run returns
```

Every message and event flows to two destinations at once: streamed live to the Human, and written to the [Trace](/sessions-and-traces).

## Inputs and outputs

```ts
const agent = await createAgent({ agentId: "default_agent" });
const session = await agent.createSession({ workspaceDir: process.cwd() });

for await (const output of session.run([userText("Clean up the CSV files under data/")], {
  approve: async (toolCall) => "allow",
  signal: abortController.signal,
})) {
  // output: partial_* fragments, complete model_msg, event_msg
}
```

```ts
interface RunOptions {
  signal?: AbortSignal;       // interrupt (e.g. Ctrl-C)
  approve?: ApproveFn;        // per-tool approval; denies everything when omitted (conservative default)
  preToolUse?: PreToolUseFn;  // pre-tool-use hook consult, called before approve for each complete tool_call
  userPrompt?: UserPromptFn;  // user-prompt hook consult, called once with the Prompt before the first request
}
```

The Session fills in `preToolUse` and `userPrompt` itself from the agent's installed hook packages (see [Pre-tool-use hooks](#pre-tool-use-hooks) and [User-prompt hooks](#user-prompt-hooks)).

The generator's return value says how the run ended: `null` when it ran to completion, otherwise a `RunCutoff`:

```ts
interface RunCutoff {
  kind: "abort" | "llm_failure" | "compaction_failure" | "max_turns";
  errorCode?: ErrorCode;
  errorMessage?: string;
}
```

`compaction_failure` has one cause: mid-Task, the next context could not be opened at all, so the context the compaction was closing stays in place and the turn's pending input is carry-over. That holds for a refused request's hand-off too (see [A refused request hands off](#a-refused-request-hands-off)); one that opens the next context is no cutoff. A summary that cannot be had never ends a run (see [When no summary can be had](#when-no-summary-can-be-had)).

## Lifecycle of a turn

A Task consists of consecutive Requests, also called turns. Each turn proceeds as follows:

1. The engine emits `request_begin`.
2. The LLM streams back `partial_*` fragments, followed by complete messages.
3. Every complete `tool_call` is first offered to the installed `pre_tool_use` hooks, then triggers exactly one `approve` callback, unless a hook already decided. The decision is recorded as an `approval_decision` event.
4. Approved calls run concurrently in the Environment. The approvals themselves happen one at a time. Tool outputs stream out in completion order.
5. When the LLM stream ends, a completed request (or one cut off at its output cap) emits its final `token_usage`, and `request_end(status)` follows at once. This happens **without waiting for tools**: a tool that is still running may emit output after `request_end`. A request that did not complete emits no `token_usage`.
6. Once the whole batch of tool calls is terminal, the tool results are **reordered to the original call order** and become the next turn's input. The next Request never fires before that.

The Task ends when a turn produces no `tool_call`.

A denial produces a synthetic `aborted` tool output that the model reacts to. The output text depends on what denied the call:

| Denial source | Tool output the model receives |
| --- | --- |
| The approval callback | `Tool call denied by user.` |
| The [command policy](/configuration#command-policy)'s `forbidden` decision (see [ApproveFn](/interfaces#approvefn)) | `Tool call denied by policy.` |
| A `pre_tool_use` hook | `Tool call denied by the <name> hook: <reason>.` |

## Interruption and carry-over

When `signal` fires, the engine emits an `abort` event and returns immediately. It also constructs carry-over content for the next `run` call. A request that ends `fatal` builds the same carry-over but emits no `abort` event (see [Automatic reconnect](#automatic-reconnect)).

What the carry-over contains depends on how far the turn had got:

| Case | When | Carry-over |
| --- | --- | --- |
| A | The model's output had completed: the turn's `tool_call`s were committed | Tool results are re-sent as structured `tool_call_output`s; a call interrupted while it ran has its own `aborted` result, holding the output so far and the interruption note. Calls that got no result get an `[interrupted: tool aborted by user]` placeholder, keeping `tool_call`/output pairing strictly intact. |
| B | The model's output was incomplete | The whole turn is flattened into one `[turn_aborted]` user text carrying whatever partial output existed. |

An interruption that lands before the Request is issued keeps the input as-is as carry-over, without flattening it, so multimodal input is not lost.

Carry-over enters the model context only. It is never written to the Trace, which records only what actually happened.

## Hooks

A **hook** is a function the Session runs at a fixed point of the loop. Three points exist today:

| Hook point | When it runs | Section |
| --- | --- | --- |
| `stop` | The moment a Task ends: the model's final reply with no tool call, or a cutoff — user abort, LLM failure, or the `max_turns` cap | [Stop hooks](#stop-hooks) |
| `pre_tool_use` | Before each tool call's approval | [Pre-tool-use hooks](#pre-tool-use-hooks) |
| `user_prompt` | Every time the user submits a prompt, before the Task's first request | [User-prompt hooks](#user-prompt-hooks) |

The hooks a Session consults are the hook packages installed in the agent's `agent_state/hooks/` directory, whether a [plugin](/skills#hook-packages) shipped them or someone wrote them there by hand, the agent included. Like Skills, they are read from disk, together with the `hooks.enabled` switch, each time a model context opens: when the Session is created, after each compaction, and on resume. The new context's hooks replace the old ones whole, so a package written during a conversation is consulted from the next context on. SDK embedders can also register in-process functions through `SessionConfig.hooks.stop` / `.preToolUse` / `.userPrompt`.

An installed hook is a plain Node script, run as a subprocess the way Claude Code runs its command hooks. The subprocess runs under the Session's [sandbox](/settings#sandbox) exactly as a command does: same policy, same backend. A sandbox that cannot confine it fails the hook, with a reason that starts `hook failed: sandbox:`, and the script never runs unconfined. The script is told only where to look; it derives everything else from the Trace: Token usage, turn counts, how the Task ended, and its own state file. A non-zero exit is a failure, and the tail of stderr becomes the reason. A timeout kills the script; the timeout comes from the manifest's `timeout` field and defaults to 60 s.

### Stop hooks

```text
stdin   { "hook": "stop", "session_id": "…", "trace_path": "/abs/…/<session>_001.jsonl", "modes": [] }
        // plus "wake": true when the hook is asked again after its `wake_after_s`
stdout  nothing = no opinion; otherwise
        { "decision": "continue" | "stop",   // continue: `input` becomes the next Task's user message
          "input": "…",
          "reason": "one line for people",
          "output": { "…": scalars },        // the hook's own record
          "subagent": { "prompt": "…", "agent_id": "…" },    // ask for a detached background subagent
          "calls_only": true,                         // with "continue": the next Task ends with its first tool calls
          "hold_notices": [{ "notices": ["<id>", …], "until": ["<id>", …] }],   // deliver these completion notices together
          "subagent_workspace": "/abs/…",    // with continue: where the next Task's subagents work
          "wake_after_s": 60 }               // ask me again if the Session is still idle by then
exit    non-zero = failure (stderr's tail becomes the reason); a timeout (default 60 s) kills it
```

`trace_path` is the Trace file being written, which is the current context segment. A compaction rotates it to a new file. The field is absent for a Session without a Trace.

The rules:

- Hooks run in registration order after every Task.
- Every non-empty answer is recorded as one [`hook` event](/amsp-records#eventmsg) with the fields `hook`, `name` (the package name), `decision`, `reason` and `output`. The event is streamed and written to the Trace. The injected input is not in the event; it is the user message that follows it.
- The first `continue` wins. Its input is stamped [`sender: "harness"`](/amsp-records#modelmsg-complete-payloads) and yielded onto the stream, and it drives the next Task inside the same `run` call. A plain run never yields its own input; hosts render the injected one from the stream, and the stamp — not the text — is what says the harness sent it. With no `continue`, the call returns.
- After a cutoff, or once the signal is aborted, a `continue` is recorded but never run. A user's interruption outranks every hook.
- A `subagent` answer makes the Session spawn a detached background child Session. It runs the same agent, or the `agent_id` from the answer, and its first user message is the prompt. The child inherits the run's approval callback. Its stream is dropped; its own Trace is the record. Its Session id is recorded on the event as `output.session_id`.
- `max_seconds` and `max_tokens` limit the subagent of a `subagent` answer: past either the child is stopped. Tokens count as input that was not in the cache, plus output.
- `subagent.only`, an object with `command`, `read_dirs`, `write_dirs` and an optional `sealed_dirs`, holds that subagent to one command and some folders. The harness decides each of its tool calls before the approval does: `exec_command` runs one call of the command with plain arguments, `read_file` reads below `read_dirs`, `edit_file` and `write_file` write below `write_dirs` but not below `sealed_dirs`, and every other tool is refused. What passes takes the conversation's approval mode as usual. What the command does itself is not limited. If the object is incomplete, the subagent does not start. The limits hold for the run the hook started, not for one a user starts in that Session later.
- `output.notice` is one line for the user. The Web App shows it in the conversation at the place of the answer. `output.hooks_changed` says what each hook a background agent changed does, one a line; the app shows it as one line that opens the agent's hooks.
- `calls_only` is for a turn that has something to start and nothing to say. The next Task ends once the tools its first reply called have run: the model is not asked again, and their outputs reach it with its next request. Steering that arrives meanwhile is answered as usual, and a first reply without a tool call ends the Task as ever. The `hook` event carries `output.calls_only`, so a host knows beforehand: the Web App shows no row for such a Task while it only starts subagents.
- `hold_notices` is for a flow that runs several background tasks and can go on only when some of them are over. The ids are those a completion notice carries (`subagent_id`, `process_id`). Each entry is a group of its own: the Session keeps its `notices` back until every task in its `until` has settled, then delivers them together, in one turn. Other tasks' notices come through as usual. A hold stands until the hooks run again after the next Task, and ends early when no background work is left that could report. When the user stops one of its subagents by hand, the group is delivered at once, with a notice of `status: stopped` for that subagent. An answer with nothing but a hold leaves no event.
- Notices a hook kept back open a Task of their own: they join neither a running Task nor the notice of another task. That hook is asked **before** the model, with `"notices": true` on stdin and the notices already in the Trace. The `input` of a `continue` goes to the model behind them, in the same request; with `stop` the model is not asked, and the notices reach it with its next request; without an answer the model gets them as they are. After a restart nothing is held any more, and a recovered notice goes to the model.
- `subagent_workspace` goes with a `continue`: the subagents that the next Task starts with `run_subagent` work in this folder instead of the Session's Workspace. It must be an existing folder inside the Session's scratchpad, judged by its real path, so neither `..` nor a symlink leads out of it. With any other folder the `continue` is recorded with the reason and not run. The setting ends with that Task. The subagents keep the sandbox policy, the approvals and the permissions they would have had; what the sandbox opens as the Workspace is that folder. The agent's Memory of the Session's Workspace goes with them.
- `wake_after_s` asks the Session to consult this hook again after that many seconds, with `"wake": true` on stdin. It is for a flow that waits for something and has to notice when nothing happens any more. The hook is asked only while the Session is idle: a message or a background report starts a Task, and every hook is asked at its end anyway. A `continue` starts a Task; any other answer leaves no Task and asks no model, and an answer that carries only `wake_after_s` is not recorded. The Session keeps the wait between 10 seconds and 1 hour, and after 20 such asks in a row with nothing else in between it asks no more until a message or a background report comes. The wish is kept in the Session's scratchpad: after a server restart the hook is asked once the Session is opened again.
- A hook that fails — it crashes, prints something that is not JSON, or times out — is recorded with the error as its `reason` and treated as having no opinion. It never takes the run down.

Two hook packages ship in the plugin library:

- [Goal mode](/goal-mode): its stop hook reads the goal file, decides, and hands back the next round's protocol message.
- The **`continual-learning`** plugin (not preinstalled): it fires when the Task that just ended ran more than 30 completed turns and the agent has at least one installed Skill. It condenses that Task into an excerpt — user and assistant text, tool calls with their arguments, and tool outputs, each clipped, with no thinking or images — and answers with a `subagent` request. The request's prompt names the skills directory and the Skills the Task invoked, and asks the child to fold the durable findings into the relevant `SKILL.md` files, or to change nothing.

The continual-learning window is the Task itself: its records in the Trace, starting from its input message. If a compaction rotates the Trace file mid-Task, the window is what the new file holds. A Task therefore triggers the hook at most once, at its end, and short Tasks never do.

### Pre-tool-use hooks

A hook package can also name `pre_tool_use` commands: they appear in its `hooks.json`, generated from the plugin's `hooks.pre_tool_use`. The engine consults them once per complete tool call, **before** the approval callback. They use the same subprocess contract, with the call itself inline:

```text
stdin   { "hook": "pre_tool_use", "session_id", "trace_path", "modes",
          "tool_name": "exec_command", "tool_call_id": "…", "arguments": "<raw argument JSON>" }
stdout  nothing = no opinion; otherwise
        { "decision": "allow" | "deny",   // deny: refuse the call; allow: approve it without asking
          "reason": "one line for people",
          "output": { "…": scalars } }    // the hook's own record
```

The rules mirror the stop point's: every non-empty answer is one `hook` event, the first decision wins, and a crash, non-JSON output or timeout is recorded and treated as no opinion. Three rules are specific to this point:

- A **deny** refuses the call without consulting the approval callback. The model reads the refusal as the tool's output, with the hook's name and `reason` included.
- An **allow** approves the call without asking the host. The [command policy](/configuration#command-policy) still outranks it: hook packages live in agent-writable state, while the policy is Project-owned security config, so a policy-vetoed call stays `forbidden` no matter what a hook answers. A deny can only ever narrow what would have run.
- The scripts run **on the hot path**: one consult per tool call, before anything executes. Keep them fast, and set a tight `timeout` in the manifest.

No built-in plugin ships one. The point exists for custom guards: a project-specific sandbox rule, an audit log, or an allowlist that skips the approval prompt for known-safe calls.

### User-prompt hooks

The third point, `user_prompt`, runs **every time the user submits a prompt**, that is, for a `run` whose input carries text of the user's own: a user text whose `sender` is absent or `"user"`. Input someone else wrote does not fire it: a `server` input such as a scheduled task or a company-mode trigger, a subagent's `parent_agent` input, a stop hook's continuation, a background-task report, or mid-run steering. The engine consults the hooks once, after the Prompt is written to the Trace and before the Task's first request. Packages run in name order, and each package's commands in manifest order.

```text
stdin   { "hook": "user_prompt", "session_id", "trace_path", "scratchpad_dir", "modes", "prompt" }
stdout  nothing = nothing to add; otherwise
        { "context": "<text sent right behind the user's message>" }
exit    non-zero = failure (stderr's tail becomes the reason); a timeout (default 60 s) kills it
```

`prompt` is the user's text with its leading marker blocks, such as `[use_skills]`, stripped; several texts are joined with newlines. `trace_path` is absent for a Session without a Trace.

Each non-empty `context` becomes a user text stamped [`sender: "harness"`](/amsp-records#modelmsg-complete-payloads), right behind the user's own message and in hook order. It is yielded onto the stream, written to the Trace right behind the Prompt, and sent with the Prompt in the Task's first request; hosts render it as a compact collapsed card. That message is the record: a hook that succeeds leaves no `hook` event. A hook that fails — it exits non-zero, prints something that is not JSON, times out, or throws — is recorded at the same position as a `hook` event with `hook: "user_prompt"` and the error as its `reason`, and treated as having nothing to add. It never takes the run down.

The scripts run on the hot path of every prompt. Keep them fast, set a tight `timeout` in the manifest, and keep the context short: the model reads it with every prompt.

**Host-triggered commands.** A `user_prompt` command can carry `"trigger": "host"` in `hooks.json`; the default is `"prompt"`. Such a command stays out of the consult above and runs only when a host starts the package's own flow by name, through `Session.runUserPromptHook(name, prompt, extras)`. The Session supplies its own id, Trace path and scratchpad directory, and the host's `extras` join the stdin fields. The call returns the hook's answer, `{}` for an empty one, or `null` when the package is not installed or has no host-triggered command. The host then sends the `context` itself, stamped `sender: "harness"` right behind the user's message, as ordinary Task input; this path records no `hook` event either. An in-process `UserPromptHook` takes the same optional `trigger` field.

Conversation modes are one shipped `host` use. A plugin whose card sets `composerMode` appears as a switch in the composer's **Conversation modes** menu on every Agent that has its hook package. Which modes are on is kept on the Session; with each message a person sends, the Server runs the commands of those modes on the user's words through `runUserPromptHook` and sends their contexts right behind the message, in the order of their names. The `plan` plugin's Plan mode and the `evolve` plugin's [Self-Evolution Mode](/self-evolution-mode) are modes. A queued or interrupting message carries its contexts with it; a steered one carries none.

Every hook's stdin, at all three points, has `modes`: the names of the modes that are on. A package that is a mode is consulted while it is switched off too, so its `stop` and `pre_tool_use` commands check for their own name before they act. The list is fixed when a run starts, so one run is told one list. A subagent is told none.

`own_machine` is `true` on stdin when the files of the OS account the harness runs under belong to the person the run is for; otherwise the field is absent. The server sets it for a run a signed-in person started, and only while it has a single account. Check it in a hook that reads the user's files outside the Workspace.

[Goal mode](/goal-mode) is the other: the goal plugin's `start.mjs` is marked `"trigger": "host"`. The Server runs it through `runUserPromptHook` for `goal: { budget }`, with `budget` added to its stdin; the script writes `GOAL.json` and answers with round 1's protocol message. The prompt that starts a goal is still a prompt the user submitted, so other packages' `user_prompt` hooks run on it as usual, and their contexts follow the goal's protocol message.

## Mid-run steering

While a Task is running, the host can queue a user message with `session.steer(input)`. The input is a list of records, the same shape `run` takes a Prompt in. Steering does not interrupt the loop. At the next input assembly, the engine delivers the queued input as part of that turn.

### How a steering message is delivered

- The engine wraps the input's user text in a **standalone user text message** delimited by `[user_steering]…[/user_steering]`.
- The message is sent alongside that turn's tool outputs. When the turn produced no tool calls, the steering message is sent alone as the continuation input; the Task keeps going instead of ending.

### Text and images in a steering message

- The input's user text becomes the body of the `[user_steering]` block.
- Its images fold into `[attached image: <path>]` lines **inside** the block, exactly as a Prompt's images do, so an image with no caption is a complete steering message. The block must stay the whole text; otherwise the message would lose its steering identity and read as a new Task.
- On a model with vision, the image messages follow the block as references to the saved files.

### Delivery guarantees

- Steering is real user input: it is written to the Trace like any Prompt, yielded to the output stream, and replayed as ordinary turn input on resume. Tool outputs are never rewritten.
- The queue is drained at **every** input assembly, including right after a mid-run compaction. Steering that arrives during the compaction request is delivered, never swallowed.
- Queued background-task completion notices are delivered at the same assembly points, ahead of the steering, so the user's own words come last.
- The queue is discarded only when the run exits, abort included.

### The steering API

| Call | Effect | Return value |
| --- | --- | --- |
| `session.steer(input)` | Queues the input while a Task is running | `false` when no Task is running; hosts then submit a normal task |
| `session.unsteer(input)` | Withdraws a queued input before it is delivered | `false` once the input was delivered or the run exited |

## Input images

Every input image is written to the Session scratchpad as `upload-<8hex>.<ext>` and named by an `[attached image: <path>]` line at the end of the user text, whatever the model. The Agent can find it again by path: read it with `read_file`, crop it, or hand it to a subagent. The Web App restores the thumbnail from the path.

On a model without vision that line is all the model gets, and it views the file with `read_file`. On a model with vision the image message stays too, right after the text that carries the line, but its `image_url` becomes `penguin-file:<file name>`: a reference to the file, not a second copy of the bytes. `GenerativeModel` reads and encodes the file when it assembles the request, memoized per file (path, mtime and size), so the same image goes out as the same bytes on every request and the prompt cache holds. A file that is gone by then is sent as one line saying so, and the run continues. The Trace records only the reference; a Trace written before this keeps its inline `data:` images, which still render and still send.

The conversion is one function, bound once per Session; it is the only layer that knows both the scratchpad and the model's capability:

| Input | Applied at |
| --- | --- |
| Prompt (`run`) | run entry, before Trace and title material |
| Steering (`steer`) | delivery, at the turn boundary — queuing must stay synchronous, and a queue discarded on abort would otherwise leave orphan files |

Goal mode adds no rule of its own. Images attached to a goal ride round 1 with the user's message and fold like a Prompt's images; later rounds re-inject the objective text only. See [Goal mode](/goal-mode).

## Automatic reconnect

Only a `retryable` LLM failure triggers an in-run reconnect; a `fatal` one ends the run at once.

### Retryable and fatal failures

The `retryable` class is deliberately wide. It covers:

- transport drops and idle timeouts;
- `408`, `429` and `5xx` responses;
- malformed or truncated responses, such as a response JSON parse failure or a cleanly truncated stream;
- every error the classifier cannot place.

The fatal detector is a deterministic allowlist. A gateway that phrases a transient fault its own way — `Upstream HTTP/2 stream failed`, say — therefore keeps its retries. The concrete cause of a retryable failure rides on the request's `error_code` (`timeout`, `network` or `malformed`) and `error_message`.

A `fatal` failure stops the run at once, without retrying. It covers:

- the provider refusing the request as sent, HTTP `400`, `413`, `415` or `422` (`rejected`), for instance invalid parameters or a prompt longer than the model takes; on a context that has already completed a turn this one hands off instead (see [A refused request hands off](#a-refused-request-hands-off));
- any other definitive provider `4xx`, such as `402` (balance), `403` (permission) or `404` (no such model) (`denied`): the provider will not serve this account or model. `401` is `auth`, and `408` and `429` are retried;
- a credential failure (`auth`);
- a deterministic client-side rejection, such as fast mode on a model without a fast tier (`unsupported`);
- input that cannot be assembled into a request (`invalid_input`).

An identical request can only fail the same way, so the ladder would only delay the actionable error.

A response that arrives whole but stops at its output cap (`finish_reason` `length`) ends `retryable` with `error_code: "output_truncated"`; one that ends on a finish reason the client does not map (`unknown`) ends `retryable` coded `malformed`. Neither is committed: the LLM interface takes the turn back out of MMSP's history. Both are still metered: the provider billed the attempt and reported its usage, so its `token_usage` goes out, though it counts as no Session turn. The engine retries them on the same ladder, by the same rules as any other retryable failure, and the retry's `[request_error]` line names the cause, so the model can answer in a shorter way.

One refusal is retried anyway: a `rejected` request whose input carries images. Providers word such refusals too many ways to match reliably, so the engine takes any refusal of an image-bearing input as a rejection of the images (`image_rejected`): it replaces each image with a fixed note saying the request was rejected while it carried the image (the provider's error reaches the model through the retry's `[request_error]` line, see below), records that attempt as `retryable` with `retry_in_ms: 0`, and sends the cleaned input at once. The cleaned input stays the turn's input, so an interruption or the next message never resends the image. Resuming the Session applies the same replacement. A refusal of an input with no image, refused again after the replacement included, is answered by a hand-off when its context has completed a turn, and is fatal otherwise: a refused image already in the committed history is beyond the reach of a retry. A `denied` request never retries without its images.

### A refused request hands off

A request the provider refuses as sent (`rejected`) on a context that has already completed a turn does not end the run. That context's prefix was accepted before, so what changed is the history that grew or the input being sent, and the same carry-over would be refused on every later run: typically the context has outgrown the model's real window, because the model's `context_window` is configured larger than the provider serves. The harness's own token count cannot tell, which is why recognition is the HTTP status alone, never the provider's wording. The engine closes the context with no compaction request, since it can make none, and opens the next one with the [hand-off note](#when-no-summary-can-be-had):

- The refused attempt is recorded as a retried one: `request_end` `retryable`, `error_code: "rejected"`, `retry_in_ms: 0`.
- A compaction span with no request in it follows: `compaction_begin` (reason `context`, mode `summarize`), then `compaction_end` `completed` with `error_code: "rejected"`, the provider's `error_message` and no `attempt`.
- The note quotes the provider's error and asks the model not to rebuild the same input but to read large files and outputs in parts, so a model that produced one oversized output does not produce it again.
- The refused turn is sent again behind the note, as the same turn: it does not count toward `max_turns`, and its attempts keep counting toward the ceiling of 10. Only its text rides along (the Prompt, steering, notices); its tool outputs pair with calls of the closed context and are dropped, and the note quotes the last turn's outputs instead.

It hands off only when the refusal is `rejected`, the context has completed a turn, the Session can open a context (an SDK embedder that wired no compaction ends the run as before), and the run has taken fewer than 3 such hand-offs. The threshold and `compaction.mode` play no part: with the threshold switched off, and in `discard` mode, a refusal still hands off, since the note costs no model call and the alternative is a Session no request can be made on. A resumed context counts its completed turns from the Trace, so a replayed history the provider refuses is handed off too.

It never hands off on `denied`, `auth`, `unsupported`, `invalid_input` or a `retryable` failure; on the first request of a context (a fresh Session, or the request right after any compaction, hand-off or model switch), so a second refusal in a row ends the run with the provider's error; or on a fourth refusal in one run. An input holding images takes the image rule first; refused again without them, it hands off. A compaction's own requests have their ladder instead (see [When no summary can be had](#when-no-summary-can-be-had)). When the next context cannot be opened, the span ends `fatal`, the context is kept and the run ends with `compaction_failure`, as for any compaction.

What you see: one retry line ("[Retried]: attempt 2/10 sent (the provider rejected the request, HTTP 400)"), no error, a **Compacted** row whose status mark names the refusal first and then says too little room was left for compaction, and a notice above the composer that leads with the provider's own words, with **Details** for the whole message, then gives the fix, with **Open agent settings**; the CLI's completion line says the same, and the cost center records an expected `context_refused` row. The fix is one of two numbers: correct the model's context window, or lower the agent's compaction threshold (see [When the provider refuses a request](/configuration#when-the-provider-refuses-a-request)).

### How a turn is retried

On a reconnect, the engine re-sends the original input plus a `[turn_retried]` block carrying the previous partial output. The block carries the accumulated output into every retry. Tools are never re-executed. The block ends with one `[request_error code=…]…[/request_error]` line quoting the latest failure's error code and message as they came. It is rebuilt on every attempt, so a turn retried five times still carries one such line, and the model can read why the request failed instead of being handed the same input again with no word of it. A `[turn_aborted]` block built after a failed request carries the same single line, so the next message or a Retry tells the model why the turn is being sent again.

### The backoff ladder

The default limits and waits:

| Property | Value |
| --- | --- |
| Consecutive fruitless reconnects allowed | 5 |
| Backoff base | 2 s |
| Backoff cap | 30 s |
| Wait sequence | 2 s, 4 s, 8 s, 16 s, 30 s |
| Total patience | ≈ 60 s |
| Absolute ceiling per turn | 10 attempts |

There is one shared schedule for every retryable failure. It is sized so that transient provider failures such as restarts and rate limits get a real recovery window, and so every planned wait clears the Web App's 2 s countdown floor and stays visible.

An attempt that **received content** before dropping — a `terminated: other side closed (UND_ERR_SOCKET)` mid-response, say — had a working connection and a model writing into it. Its failure restarts the ladder at 2 s instead of climbing it, because two socket drops in one turn should not add up to a reason to give up. The bound on that reset is the separate absolute ceiling of 10 attempts per turn, which an endpoint that streams a little and drops every time reaches, as does a response that keeps stopping at its output cap. `attempt` keeps counting every attempt and never rewinds when the ladder resets.

### When the run gives up

A run gives up in two cases: a `fatal` failure, and a `retryable` failure whose retries ran out. In both, the run ends without an `abort` event, because `abort` marks only a user interruption or the turn cap. The `request_end` is the terminal record, and the turn's pending state is kept as carry-over for the next run.

- A `fatal` failure's terminal `request_end` carries status `fatal` with `error_code` and `error_message`.
- When the retries run out, the terminal `request_end` is `retryable`, with `attempt` and the error pair but no `retry_in_ms`. The retry input — the original input plus its `[turn_retried]` block — is kept as carry-over.

Only the model reference is fixed at Session creation. Credentials are read from the current Project config when the Session loads, so after a credential failure the user updates the model's API key and sends again.

### Retry status and user controls

Each failure that will be retried announces the planned wait on its `request_end` as `retry_in_ms`, using the same formula as the sleep. Every failure stamps `attempt`, the authoritative 1-based ordinal of the request within its retry run; the CLI and the Web App display it verbatim. The wait is visible by design: a retry the user cannot see is a stalled session with no explanation and no way out.

The Web App renders the wait as one line, "Retrying in 23 s (attempt 3/10)": a live countdown to the next attempt out of the engine's ceiling of attempts per turn, with the cause and the provider's message behind a circled "?", and two controls:

| Control | Effect |
| --- | --- |
| **Retry now** | Skips the remaining wait via `Session.skipReconnectWait`; the attempt counter is unchanged |
| **Stop retrying** | The ordinary abort; the engine's abort-during-backoff path ends the turn |

The CLI prints its own `[retry]` line.

### Retries for compaction requests

A compaction request is an ordinary LLM request with a budget of its own. Transport-class failures retry on the same backoff ladder, up to `compactionMaxReconnects` (by default the same 5 as a turn), counted across the whole compaction: received content never resets it. Nothing else is sent again as it was: a committed response that is not the summary is answered and asked again as a tool round (see [The compaction request](#the-compaction-request)), while a response stopped at its output cap, a refusal, or a spent ladder ends the compaction with a hand-off note instead (see [When no summary can be had](#when-no-summary-can-be-had)).

Tool errors are never retried. They are fed back to the model as `tool_call_output`, and the model decides what to do next.

## Compaction

Compaction does more than shorten the history: **every compaction rotates in a brand-new model context**. Once it completes, the agent's entire runtime configuration is reassembled from the Agent State as it is at that moment, exactly like a new Session's first context, and the Trace starts a new file. One Trace file always equals one model context.

An edit made to the agent's configuration mid-conversation therefore takes effect after the next compaction. There is one exception: the `compaction` section itself, which the engine re-reads at every compaction checkpoint and applies to the running conversation at once.

### Settings, triggers and modes

Compaction settings are filled in from `system_config.yaml` by the composition layer:

```ts
interface CompactionSettings {
  maxContextLength: number;   // context-token threshold (last token_usage's request.total); <=0 disables
  maxSessionTurns: number;    // cumulative Session turn threshold (counted across Tasks); <=0 = unlimited
  mode: "summarize" | "discard";
  prompt: string;             // the Prompt used by summarize compaction
  maxRounds?: number;         // how many times the harness asks again before the summary; absent or <=0 = none
  reminder?: string;          // sent behind the tool outputs when it asks again; blank = no line
  handoffNote?: string;       // the hand-off note's template; blank = the quoted data alone
}
```

Three triggers exist, recorded as `compaction_begin.reason`:

| reason | Condition |
| --- | --- |
| `context` | the last turn's `token_usage.request.total` ≥ the effective context threshold |
| `turns` | Session turn count ≥ `maxSessionTurns` (default -1 = unlimited) |
| `manual` | the user runs `/compact` or calls `session.compact()`, or switches the model inside the Session (the switch compacts on the current model first) |

A refused request's hand-off is recorded with reason `context` too, but it is no trigger of these settings: it happens whatever they say, threshold off and `discard` mode included (see [A refused request hands off](#a-refused-request-hands-off)).

The effective context threshold for the `context` trigger is the smaller of `maxContextLength` (default 256000) and the model's `context_window` minus a reserve: an eighth of the window, at least 8192 and at most 32768 tokens. The reserve is the room a compaction needs under the window for the triggering turn's pending outputs, the Prompt, the summary it writes and a margin. A 32k local vLLM therefore compacts at 24,576 and a 200k-window model at 175,000, while a window of 288,768 or more fires at the configured 256000. An entry without a usable `context_window` — unset, or below 4096 — derives from an assumed 128000 window, i.e. 112,000.

Two modes exist:

| Mode | Behavior |
| --- | --- |
| `summarize` (default) | Appends the compaction Prompt to the old context, lets the model write hand-off files in a few tool rounds the harness counts, extracts the `[summary]` (or, when none can be had, writes a hand-off note), wraps it as a `[context_summary]` user text, and continues in a fresh model context |
| `discard` | Drops the old context. Mid-Task it waits until the Task ends, since dropping the context would lose the Task |

System markers are written as `[tag]…[/tag]`. The earlier angle-bracket form (`<summary>`, `<context_summary>`, …) is still recognized when reading old Traces and old persisted compaction prompts.

Summary extraction applies a tolerance ladder:

1. The first non-empty `[summary]` tag pair wins.
2. When every pair is empty, the text left after stripping the tags is used instead. This rescues models that write the body after the closing tag.
3. With no tags at all, the whole output is used verbatim.

Compaction rotates the [Trace file](/sessions-and-traces) (`_002`, `_003`, …); one Trace file always equals one complete model context. `compactability()` probes feasibility before `session.compact()` (`ok | unsupported | empty | just_compacted`).

### Assembling the new context

The new context is **assembled from the Agent State as it is at that moment**, exactly as a new Session's first context is. It takes:

- `system_config.yaml` in full: the prompt template with its section prompts and toggles, the builtin tool entries and MCP Servers, the compaction settings, `max_turns`, and the model defaults;
- `AGENTS.md`;
- the vault;
- the installed Skills' metadata;
- the installed hook packages, with the `hooks.enabled` switch;
- the Memory indexes;
- the schedule roster;
- the Environment's date.

An edit made during the old context — by the model working on its own configuration, or by hand in the agent settings — therefore takes effect at the next compaction rather than the next Session.

### Runtime parameter tiers

Runtime parameters fall into three tiers:

| Tier | Parameters | Rule |
| --- | --- | --- |
| Strict | The system prompt, the toolset (MCP included), the model reference | Never change inside a running context. They shape the request prefix, and a context's prefix is fixed from open to close, so the provider's prompt cache stays valid across the whole Trace file. |
| Soft | The thinking level | A purely per-request parameter, changeable mid-context and never recorded in the Trace, at the cost of the provider's cached messages. |
| Unrestricted | The approval mode; the `compaction` section (`max_context_length`, `max_session_turns`, `mode`, `prompt`, `max_rounds`, `reminder`, `handoff_note`) | Re-read per decision or per compaction checkpoint. Changes apply at once and never touch the request. |

- Every LLM request takes the Session's pinned thinking level: the Web App's in-chat picker, or the CLI's `--thinking` / `/thinking`. Unpinned, it takes the agent config default read when the context opened. The pickers advise compacting first because a mid-context change costs the provider's cached messages.
- The approval mode is re-read from the database per decision, so an edit applies immediately.
- The engine re-reads the `compaction` section from `system_config.yaml` at every compaction checkpoint: after each request reports its Token usage, and on a manual `/compact`. The read is cached by the file's mtime, so lowering an agent's threshold applies to conversations already running instead of waiting for a rotation. A read that fails keeps the settings already in force rather than failing the run. A compaction runs on the section read at the checkpoint that started it; an edit saved while it runs applies from the next one, and a refused request's hand-off reads the section first.
- Compaction settings never belonged to the request prefix: they decide when a context ends, not what it looks like.
- The vault, a tool's `r`/`rw` permission, and the Project's command policy never reach the model. They are read once per context, on the same rotation schedule as the strict tier.

### Re-equipping the Environment

The Environment is re-equipped at a rotation:

- The vault's values go straight into the command environment of every command spawned from then on. Processes already running keep the environment they were started with.
- MCP Servers are cached by config. An entry that did not change keeps its live connection and discovered tools; a removed or changed one is closed. Only new, changed, or previously failed ones connect, and the wait streams as the same `mcp_connect_begin` / `mcp_connect_end` pair the first run brackets it with, followed by the new `tool_list_ready`.

The rotated Trace file opens with the `session_meta` recording the prompt this context runs with, then the connect pair (if any) and the toolset record.

What stays fixed for the Session's lifetime is the Session itself: its id, Workspace and origin. The model entry (credentials, window and per-model annotations included) is per context: an ordinary rotation keeps the current entry, and an in-session model switch resolves the target entry from the Project config on disk (see [Sessions & Traces](/sessions-and-traces#in-session-model-switch)).

The next context is opened before the compaction is declared complete, so the Trace never records a completed compaction for a context that does not exist. An Agent State that cannot be assembled — a config that no longer parses — no longer ends the run on a rotation that keeps the model: the next context opens on the configuration already in force, the same system prompt and toolset on a fresh model object. A line goes to stderr, and the file is tried again at the next rotation. A model switch has no configuration in force on its target, so there the compaction ends `fatal` and the Session stays on its model. When no next context can be opened at all, for instance because no model client can be built, the compaction ends `fatal` the same way and the old context stays current. A new Session, and a resume that finds a context closed by a completed compaction (see [Sessions & Traces](/sessions-and-traces)), have no configuration in force to fall back on and still fail with the error.

### The compaction request

The compaction request keeps the Session's toolset **unchanged**. The request prefix, tool list included, stays byte-identical to ordinary turns, so the provider's prompt cache remains valid at the moment the context is largest.

Each committed response is one of two things, the summary or not:

| The response holds | It is |
| --- | --- |
| No tool calls | The summary, by the extraction ladder above, unless that extracts nothing |
| Tool calls and a closed, non-empty summary inside its tag | The summary. Its calls are answered — run, or refused — and nothing more is sent |
| Anything else | Not the summary. Its text is a preamble nobody adopts, and the harness asks again (see below) |

Committed history is only ever appended to, so every request of a compaction extends the one before it and the prompt cache holds. A request the provider rejects while its input holds images is sent once more with the images replaced, as a turn's is.

The first **committed** response also absorbs whatever turn input was folded into the compaction request into the old context's history, such as mid-Task tool results or the carry-over a manual `/compact` folds in. Later requests carry only the outputs and the reminder that answer the response before them; nothing resends the absorbed input.

### Hand-off files: tool rounds before the summary

A summary of a paragraph or two cannot carry a plan, a decision log or a draft, so a `summarize` compaction may take tool rounds before its summary. The default Prompt asks the model to write such detail to files under its Session's scratchpad, `<scratchpad>/handoff/` — in the same reply as the summary when it can, each under a new name rather than overwriting an earlier one, so nothing has to be read first — to be done within about three tool rounds, putting the calls a step needs into one reply, and to reply with a summary in fixed sections: request, decisions and constraints, progress, errors and fixes, files (each hand-off file by absolute path), next steps. Consent does not carry over: anything that needs a go-ahead is asked again in the next context.

- **One rule.** A committed response that is not the summary, while fewer than `compaction.max_rounds` (default 8) have been answered, has its tool calls answered, and `compaction.reminder` is appended behind the outputs; together they are the next request's input, with no Prompt again. That is a tool round. The harness counts, so the model never has to: the default reminder says how many rounds are used and names no total, so the number never becomes the plan. An empty response (no calls, no summary) and one whose calls were all refused use a round too. With a blank `reminder` only the outputs go, and an empty response, which leaves nothing to send, ends with the hand-off note.
- **Once the rounds are used up** (`max_rounds` of `0` or less allows none), a tool call is answered at once with a `fatal` `[tool error] the compaction request expects a summary, not tool calls`, without reaching the gate or the approval callback, and a response that is still not the summary ends the compaction with the hand-off note.
- **A summary and its writes can share one reply.** A response holding a closed summary inside its tag and the hand-off writes ends the compaction in that one request: its calls are answered, run or refused, and nothing more is sent to the old context.
- The composition layer's gate decides what a round may run: `read_file`, and `write_file` / `edit_file` on an absolute path inside the Session's scratchpad. Anything else is answered with a `fatal` `[tool error]` naming what is allowed, without being asked about or run.
- A call the gate allows goes through the same approval callback as a turn's — under `always-ask` the user approves each hand-off write — and the Environment runs it; the sandbox still applies, so under `read-only` the write fails and the model summarizes directly.
- The round's outputs and the reminder are the next request's whole input, on the same LLM object: the request still only appends to the context it extends, and the prompt cache holds. Each round re-reads the cached prefix at the cache-read price, plus what it appends.
- An interruption mid-round aborts the running tool and answers every open call, so the old context stays pairable; files already written stay in the scratchpad, which lives as long as the Session.

Inside the `[context_summary]` block the summary is followed by a blank line and one line naming the Trace file of the compacted context, `Trace file of the compacted context (JSONL, one record per line): <path>`; with no Trace (an SDK embedder that writes none) the block holds the summary alone. The line gives the path and the format, not how to query the file. That is the business of the `trace-lookup` Skill, from the built-in plugin of the same name: a `default_agent` has it preinstalled when it is initialized, and any other Agent, a `default_agent` initialized before the plugin existed included, has it once it is picked at creation or installed from the plugin library. Without it the line is still a usable path; neither the line nor the hand-off note names the Skill, and a model switch's `[model_switch_from]` block names its Trace file the same way. The line is part of the next context's opening, so it never changes a running context's prefix; resume rebuilds it from the replayed file's own path, and a fork rewrites it, with the hand-off file paths, to the fork's own copies.

### When no summary can be had

A summarize compaction that has started ends one of three ways: the next context is open (`completed`), the user stopped it (`aborted`), or no next context could be opened at all (`fatal`). Giving up on the summary and keeping the old context is not among them: when the rounds are used up and the response is still not the summary, or a request fails for good — refused, whatever the code (an unavailable compacting model included), stopped at its output cap (once is enough, and its text is not used), or still failing once the transport ladder is spent — the next context opens with the best text the harness has, down a ladder of two rungs:

1. **The full summary.**
2. **A hand-off note**: the Agent's `compaction.handoff_note`, filled from the closed Trace file with no model call — why there is no summary (the error pair the compaction ended with, so a refusal is quoted in the provider's words), the context's first user message and its last three, the last completed turn's text with its last four tool calls and outputs, and the Trace file's path, each quote cut at a fixed size (see [How a summarize compaction runs](/configuration#how-a-summarize-compaction-runs) for the placeholders). A refused ordinary request takes this rung at once, with no request in the span (see [A refused request hands off](#a-refused-request-hands-off)).

Both are the same `[context_summary]` user text, carried exactly as a summary is; a note's block holds the filled note and nothing else. Resume rebuilds the note from the closed file with the template in force at resume, since that context opens for the first time then. A model switch's last rung is its own Trace hand-off block (see [Sessions & Traces](/sessions-and-traces#in-session-model-switch)). A user interruption never takes the ladder: it keeps the old context, and the outputs owed to a committed compaction response lead the old context's next request.

The run carries on either way: mid-Task the next request goes to the new context with the opening ahead of it, and at a Task boundary the opening waits for the next run.

`compaction_end` reuses the unified retry detail block: `attempt` (the final attempt's ordinal, failed attempts included; absent when the span made no request) and the error pair, shown on the chat banner and the CLI line. On a `completed` end the pair means the compaction completed without a full summary and says why; replay reads that one fact to rebuild the same opening, so a `completed` end without it replays exactly as before. A completion without a full summary lands in the cost center as an expected `compaction_degraded` error record, or `context_refused` when the provider refused a request (`rejected`); a compaction whose next context could not be opened, as a `compaction_failed` one.

A `fatal` end keeps the old context and its Trace file:

- Mid-Task, the run ends with `RunCutoff{kind: "compaction_failure"}`. The turn's pending outputs are carry-over, and the next message resends them merged with the user's input, where the still-standing threshold triggers the compaction again. The `compaction_end` is the terminal record of such a run; an `abort` event follows only when the user interrupted the compaction.
- At a Task boundary or on a manual `/compact`, the run returns normally and the next trigger tries again.

An old Trace may still close a compaction `retryable` or `fatal` (or `failed`) from before this rule, meaning it was abandoned with the context kept; it reads that way everywhere.

### Tools and a mid-Task compaction

Compaction triggered **mid-Task** never preempts the tools. `runTurn` returns only once every tool call of the turn has completed, so the results are ready and paired before the checkpoint is even reached.

The results then ride the compaction request itself, ahead of the compaction Prompt, in their original call order. Whatever a tool produced — a normal result, a `[tool error]`, a denial — is what the summary is written from. A tool that waits on approval or runs for minutes simply delays the compaction; no clock is running on it, because the compaction request has not been issued yet. Nothing synthetic is inserted to close the exchange.

### Observing a compaction

While the compaction runs, each of its requests' `request_begin` / `request_end` and `token_usage`, and the thinking and summary it writes, ride the output stream. The thinking and summary appear as ordinary `partial_thinking` and `partial_text` — or the complete `thinking` / `text` for LLM implementations that stream nothing — positioned between the paired compaction events. Every tool call of the compaction, run or refused, streams its call, approval decision and output as a turn's do. There is no separate event type; the compaction Prompt and the reminders stay Trace-only, as does the text the next context opens with. The request carries the Session's pinned thinking level, exactly as every other LLM request does; with no pin, the level the model context was opened with applies.

The Web App renders the compaction row like a running work group and expands exactly one of its two layers:

- The header's title doubles as its status: **Compacting** (or **Clearing**) while it runs, **Compacted** (or **Cleared**) once done — the work-group header's own **Running**/**Done** idiom. The header also carries the wall time, ticking while it runs and settled once done.
- While the compaction runs, the row is open and its sections are not: **Thinking** (present only when the request produced any), **Work** (present only when the compaction made tool calls: one tool row per call, such as the hand-off file it wrote, with approval buttons when one waits — the section opens itself then — and a refused call as a failed row showing the refusal) and **Result**, the last request's text. Each is a closed row carrying its own label. The reader can see that they are there and how long each is taking, without the request's raw workings landing in the transcript.
- A compaction that completed without a full summary reads as a completed one, title and wall time included, in one presentation. Only the header's status icon changes, to the attention colour, and its tooltip gives the cause first, in the retry line's words with the HTTP status and the error's own words, then says that no full summary could be written and the next context opens with a Trace hand-off note. When too little room was left for the compaction — the provider refused a request (`rejected`), or the summary was cut off at the output limit (`output_truncated`) — a third line names that as the likely cause and asks you to correct the model's context window or lower the compaction threshold. **Thinking** and **Work** stay; there is no **Result**.
- When the Session's latest compaction is one the provider's refusal forced, a notice above the composer says the provider refused the last request and the conversation went on from a hand-off note, and asks for the model's context window or the agent's threshold to be corrected, with **Open agent settings** and **Dismiss**. It takes the slot of the small-window notice, never both; a dismissal holds for that occurrence, and a later compaction that ends any other way takes it down.

Once the compaction settles, the row closes itself again, leaving the one-line summary. The chevron is there from the start of a summarize compaction, so the reader can open either section to watch the request work, or read the outcome afterwards.

A history rebuild reads the same content back from the compaction span's recorded thinking, output and tool calls, so a reload shows exactly what the live viewer saw. Consumers that render a transcript already treat model messages inside the span as compaction-internal, so nothing leaks into the conversation. The CLI prints none of it; its completion line ends in `(no full summary: a Trace hand-off note — <reason>)` when the compaction completed without a full summary, followed, when too little room was left, by `; too little room was left for compaction: correct the model's context_window or lower compaction.max_context_length`.

### An unfinished compaction span

A compaction the user quit out of — the process died mid-request, leaving a `compaction_begin` with no matching end — is an **abandoned compaction**. When the Session next loads, resume closes the span with a `retryable` `compaction_end` before appending anything else, and **discards the half-written summary**. Nothing is reconstructed from it, the original context stands, and the standing threshold makes the compaction up at the next trigger.

Closing the span is what keeps the conversation that follows visible: every reader treats messages between the paired events as compaction-internal. The Web App drops the partial draft from the row rather than showing a truncated summary as if it had been adopted.

## Concurrency model

- Within a turn: approvals are sequential, execution is concurrent, and the next turn's input keeps the original order.
- Within a Session: only one Task or one compaction runs at a time. The Server answers a new Task with `409` while one is running or compacting, unless the request sets `queueIfBusy`, which queues it as a follow-up.
- A [Subagent](/tools) is an independent Session with its own Trace and loop. Its messages are forwarded to the parent tagged with `origin`.

## Side channels

- **Session titles**: `session.generateTitle()` is a one-shot out-of-band LLM call — no tools, no system Prompt, thinking off. It never enters history or Trace.
- **Usage accounting**: each turn's `token_usage` events are persisted row by row by the Server. This is the raw data behind the cost statistics.
