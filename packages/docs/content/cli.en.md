---
title: CLI Reference
description: Every penguin command and subcommand, with its options, defaults, output shapes and examples.
---

This page documents every `penguin` command. It opens with how the CLI reaches a server and the conventions all commands share, then gives each command a summary, its usage, an options table and examples.

The CLI ships as the npm package `@prismshadow/penguin-cli`, and the command is `penguin`. Bare `penguin` prints help. `-v, --version` prints the running build's one-line identity, and `penguin version --json` prints all of it. On startup the CLI loads a `.env` file from the working directory.

The CLI is a thin client of the server. Every session-facing command (`run`, `chat`, `session`, `agent`, `project`, `cost`, `schedule`, `org`, `browser`) sends HTTP requests to a PenguinHarness server and renders the replies. Tasks run on the server, Sessions live in its index, and the Web App sees everything the CLI creates, and the other way round. Only `config` still edits the Project's files directly, and `server` / `web` start the service itself.

## Server connection

A CLI that talks to the server on the local machine needs no login, except to change an agent's exposure (see [penguin agent api](#penguin-agent-api)). The CLI picks its server in this order, and the first match wins:

1. `--server <url>`: an explicit target.
2. `PENGUIN_API_URL`: the same, from the environment. Server-driven sessions inject it into every tool subprocess, together with `PENGUIN_API_TOKEN`, `PENGUIN_PROJECT_ID`, `PENGUIN_AGENT_ID` and `PENGUIN_SESSION_ID`, so an agent's own `penguin` calls reach the server that runs them.
3. A live `server.lock` at the data root (`PENGUIN_HOME`, else `~/.penguin/data`): the CLI attaches to the running local server. A `penguin` run in a PenguinHarness terminal or in an agent's command starts through that server's own `<root>/bin/penguin`, which sets `PENGUIN_HOME` to that server's data root when you have not set it yourself, so it reaches the server it runs under rather than the one on `~/.penguin/data`. `penguin run` and `penguin chat` name the server they talk to in their opening banner.
4. Auto-start: the CLI spawns a detached local server on an ephemeral port, waits for it and attaches. The server's output goes to `<root>/logs/server-auto-<date>.log`. If two CLIs race, the losing spawn exits and both attach to the winner.

A server writes its lock as soon as it has its port, and answers that it is still starting until it is up: a first start on a small machine can take a while. A command that finds the server still starting waits for it, for up to two minutes, says so once in a line on stderr, and then sends its request as usual.

The CLI authenticates with the local API token. The server writes a fresh token to `<root>/api-token` on every boot (owner-only), and the CLI sends it as `Authorization: Bearer`. `PENGUIN_API_TOKEN` overrides the file. The CLI reads the file only for loopback targets, so a remote `--server` needs `PENGUIN_API_TOKEN` set explicitly. Holding the file grants admin authority by design, because local filesystem access to the data root already does. `penguin server reset-admin-password` relies on the same rule.

A few writes take a person's sign-in instead, such as those that change an agent's exposure (see [penguin agent api](#penguin-agent-api)). The server refuses the token on them with `403` `human_required`, and the CLI then sends that request once more with your sign-in from [`penguin auth login`](#penguin-auth-login) or [`penguin auth token`](#penguin-auth-token), stored in `<root>/cli-session.json` and sent as the session cookie. It does so only for a server on this machine, only when the sign-in itself is to a server on this machine, and never from inside a Session, where the command is an agent's. Every other request carries the token alone.

## Global conventions

- Model references: a model's identity is always the `(provider, model_id)` pair. `--model-id` takes the upstream model id and `--provider` the group it belongs to. The CLI never infers, guesses or defaults the provider. On `run` and `chat` the pair as a whole is optional: pass both to pick a model, or neither to use the Project's default model. Passing only one is an error.
- Project and agent defaults: `--project-id` falls back to `PENGUIN_PROJECT_ID`, then `default_project`. `--agent-id` falls back to `PENGUIN_AGENT_ID`, then `default_agent`. Inside a server-driven session, those variables name the session's own Project and agent.
- Session references: wherever a command takes a session id (`session log`, `session input`, `session rename`, `session subagents`, `run --session`, `chat --resume`), the full id or any unique fragment works, and an id that matches a Session exactly wins over longer ids containing it. The 8-hex tail that `penguin session ls` prints is the intended shorthand. An ambiguous fragment is an error that lists the candidates.
- Latest-session default: where the session id is optional (`session log`, `session input`, `chat --resume`), omitting it means the agent's most recently active Session, and `--agent-id` picks the agent. Subagent and company Sessions are never picked. (`session rename` and `session subagents` take the calling Session first; see [penguin session rename](#penguin-session-rename).) `session log` and `session input` name the Session they picked in a dim `[latest]` line on stderr, so the target is always clear and `--json` output on stdout stays parseable. When the agent has no Session at all, they print one line pointing at `penguin run` / `penguin chat` and exit non-zero.
- JSON output: `--json` prints raw JSON instead of rendered or tabular output.
- Target server: `--server <url>` targets a specific server. See [Server connection](#server-connection).
- Caller-context defaults: inside a harness agent (`PENGUIN_SESSION_ID` is set), a Session created by `run` or `chat` takes each unspecified field from the calling Session's live values: the Workspace, the model pair, the approval mode and the thinking level. `run_subagent` applies the same inheritance to the children it spawns, so both surfaces follow one convention. For each field, an explicit flag wins over the caller's value, which wins over the plain fallback. A failed lookup prints a dim warning and uses the plain fallback, except for the approval mode: unless the server does not know the calling Session, the new one asks before every tool call (`always-ask`). Outside an agent nothing changes, and `--project-id` / `--agent-id` keep their environment-variable defaults.
- Timeouts: `--timeout <duration>` on `run`, `session input` and `session log -f` bounds the wait with soft-yield semantics, the `exec_command` yield-window model applied to the CLI. At expiry the command detaches cleanly and exits 0; `run` and `session input` exit 3 if the Task waits for an approval. The Task keeps running on the server, and a later `penguin session input` or `penguin session log` can pick it up. Accepted values are `30s`, `5m`, `2h`, or a bare integer meaning seconds; anything else is rejected. `--timeout 0` returns immediately after delivery (`{sessionId, status: "running"}` under `--json`), so the same option also covers "don't wait". Without the option, the command waits indefinitely. For new Tasks, `run --background` remains the usual fire-and-forget: it prints the bare session id for scripts and detaches as soon as the Task is created.
- Exit codes: 0 means the command did what it was asked, and 1 that it failed. If `run --json` or `session input --json` fails itself, for example because the Session is busy or PenguinHarness is gone, stdout still holds one object: `status` is `failed`, and `error` has `code` and `message`. An option or a value refused before the command starts prints to stderr only. Once the message is on its way, only a refusal of the message itself is `failed`. After anything else, such as a lost connection (`connection_lost`), `status` is `unknown`: the run may be going on, so look with `penguin session input <session_id>` before you send the message again. `run` and `session input` exit 3 when they waited for a Task and leave it waiting for an approval: it is neither finished nor failed, and goes on once someone answers. A line on stderr names the command that shows the question and takes the answer, `penguin chat --resume <session_id>`. It works in any terminal of this machine: it sets `PENGUIN_HOME` if your data root is not the default one, and has `--server` if you named the server. If the token is only in `PENGUIN_API_TOKEN`, as for a server on another machine, set it there too: the line says so, and never prints the token. `--json` adds `pendingApprovals`, the number of calls that wait, and `error` with the code `approval_waiting`. `--background` and `--timeout 0` do not wait, so they exit 0 even then, with the same line and `pendingApprovals`. If the Session asks before tool calls but nothing waits yet, the exit code is 0, the line appears as well, and `--json` adds `mayWaitForApproval: true`.
- Argument errors: a missing argument, a missing required option, an unknown option or a mistyped command prints one line in the interface language, the command's own usage and a pointer to its `--help`, then exits non-zero.
- Data root: `--root <dir>` sets the data root for the commands that read it directly: `config`, `auth`, `version`, `server status` and `server stop`. A relative path resolves against the working directory. Priority: `--root`, then the `PENGUIN_HOME` environment variable (which a server's own `penguin` sets to that server's data root when you have not, see [Server connection](#server-connection)), then `~/.penguin/data`.

## penguin run

Creates a Session on the server (or reuses one), sends one message, streams and renders the Task until it ends, prints the stats line and exits. The exit code is 0 when the Task completes and 1 when it is aborted or fails: a request that fails for good (a `fatal` one, or one whose retries ran out) or a failed compaction ends a Task without completing it. A goal run exits 0 only when the goal outcome is `complete`.

```bash
penguin run -m <message> [options]
```

| Option | Description | Default |
| --- | --- | --- |
| `-m, --message <message>` | The message to send. Required. | — |
| `--project-id <id>` | Project to use. | `PENGUIN_PROJECT_ID`, else `default_project` |
| `--agent-id <id>` | Agent to use. | `PENGUIN_AGENT_ID`, else `default_agent` |
| `--workspace <path>` | Workspace directory. A relative path resolves against the CLI's working directory. The directory must exist on the server's machine, which in the default local setup is this machine. | The working directory |
| `--model-id <id>` | Upstream id of the model to use. Requires `--provider`. | The Project's default model |
| `--provider <group>` | Provider group of the model. Required with `--model-id`. | — |
| `--approve <mode>` | Approval mode; see [Approval modes (--approve)](#approval-modes---approve). With `--session`, it PATCHes the Session's sticky mode. | The Project's default, else `allow-all` |
| `--thinking <level>` | Pins the Session's thinking level (`none` / `low` / `medium` / `high` / `xhigh` / `max`) before the Task. It applies from the Session's next LLM request. | The Session's pinned level, else the agent config |
| `--session <sessionId>` | Reuses an existing Session (full id or unique fragment) instead of creating one. Cannot be combined with `--workspace` or the model pair. | — |
| `--title <title>` | Names the Session (a manual rename; the auto-generated title never overwrites it). With `--session` it renames the reused Session instead. The title follows the rules of [penguin session rename](#penguin-session-rename). | — |
| `--background` | POSTs the Task and exits immediately, printing the session id (`{"sessionId"}` under `--json`). The Task keeps running on the server; follow it with `penguin session log -f`. Not started if the new Session would ask, see below. | — |
| `--timeout <duration>` | Soft-yield wait budget; see [Global conventions](#global-conventions). Cannot be combined with `--background`. | Wait indefinitely |
| `--goal [budget]` | Goal mode: the message is the objective, and the server loops until the goal reaches a terminal state. The optional value is a token budget, such as `500k`. | — |
| `--json` | Prints a final `{sessionId, status, text}` object instead of the rendered stream. `status` is `completed`, `aborted` or `failed`; a failed Task adds `error: {code, message}` from the record that ended it. `text` joins the main Session's assistant text messages, a compaction's summary excluded; when the run went on to a background report's Task, `text` is that last Task's. | — |
| `--server <url>` | Target server; see [Server connection](#server-connection). | — |

Every Session `run` creates is a CLI Session (`source: "cli"`), which is archived by rule: the Web App lists it under [Settings › Storage & backup › Archived chats](/settings#archived-chats) rather than among the agent's conversations, and unarchiving it there keeps it in the sidebar. `penguin session ls` likewise shows it only with `-a` until it is unarchived. `penguin chat` creates ordinary conversations. The `--source benchmark` that older evaluation skills pass is accepted and ignored, with a note.

When `--timeout` expires, `run` prints what has rendered so far and a dim still-running line with the session id, then exits 0 without aborting the Task, or 3 if the Task waits for an approval (see the exit codes above). Under `--json` it prints `{sessionId, status: "running", text}`. `--timeout 0` returns right after the POST, and under `--json` prints `{sessionId, status: "running"}` with no `text`. For a goal run, the `status` in the final JSON object is the goal outcome.

`run` returns the agent's final answer. When the Task completes while a command or subagent the agent started with `run_in_background` still owes its report, `run` keeps waiting. The report starts the Session's next Task, which `run` renders too, and `run` exits once the Session owes nothing more. Its exit code and `--json` status are the last Task's. Work that never reports, such as a dev server left running past its yield window, does not hold `run`. A server older than this behaviour does not say whether reports are owed; `run` then exits when the first Task ends, as before.

Ctrl-C at an approval prompt denies that tool call. While `run` waits for owed background reports, no Task is running: Ctrl-C ends the wait at once with the answer so far, the last Task's, and exits as that Task did. The background work keeps running, and its report later arrives in the Session as a new Task. At any other time Ctrl-C aborts the Task on the server.

Approvals are asked on the terminal. When the input is not one (a script, a CI job) and `--approve` was not given, `run` stops the Task at the first call that needs approval, prints an error naming `--approve` and exits 1. Under `--json` the final object then has `status: "aborted"` and `error: {code: "approval_no_terminal", message}`. With `--approve always-ask` or `--approve read-only`, the answers are read from the input. Only `y` or `yes` approves there; any other line, and an input that has ended, denies the call.

When the call needs approval because of a [command policy](/configuration#command-policy) rule, the approval mode makes no difference: without a terminal, `run` stops with the same code and names the rule, also with `--approve allow-all`.

Nobody follows a Task left on the server, so with `--background` or `--timeout 0` a new Session whose mode asks (`always-ask` or `read-only`) is not started: `run` prints an error naming `--approve` and exits 1. This holds whether the mode comes from the Project or from the calling Session. Under `--json` the error is printed as `{status: "aborted", text, error: {code: "approval_no_terminal", message}}`. A mode named with `--approve` is used as given, and an existing Session named with `--session` takes the Task whatever its mode; `run` then says how to answer what the Session asks.

When `run` asks on its own input, for example with `--approve always-ask`, and nobody answers there, the command still ends at `--timeout`, with exit 3 and the call undecided, or with the run once someone has answered elsewhere. Under `--json` the question is printed on stderr.

A [command policy](/configuration#command-policy) rule can ask in any mode, also in a Task that is already running unattended. `penguin session ls -a` then shows the Session as `needs approval`, and `penguin session input` without `-m` says how to answer.

```bash
penguin run -m "Summarize the code structure of this directory"
penguin run -m "keep going" --session 402a2e24        # reuse a session by fragment
penguin run -m "long job" --background                # returns the session id immediately
```

## penguin chat

Starts an interactive REPL, where each input line starts a Task.

```bash
penguin chat [options]
```

A new chat creates its Session when you send the first message, not when it starts. Until then the banner shows the agent, Workspace and model the Session will have, and leaving the chat (`/exit`, Ctrl-C, the end of the input) leaves nothing on the server: no Session, no Trace, no entry in the sidebar. `/thinking` and `/switch-model` typed before the first message set what the Session is created with, and `/compact` and `/clear` say there is no conversation yet. If creating the Session fails, for example because the server is down or a sign-in has lapsed, the message is not lost: the error is shown, the message goes back into the input line (from a pipe, an empty line sends it), and Enter sends it again.

Without `--approve`, a new chat never takes a line from a pipe or a file as the answer to an approval. When its Session asks (`always-ask` or `read-only`), the first call that needs approval stops the Task, and the chat prints an error naming `--approve` and exits 1. When a command-policy rule asks, the error names the rule. The end of the input does not change this: the chat still follows the Task to its end or to that call.

When a new chat opens, it reads the Project's models and checks the model the Session will run on. If the Project has no default model, the model is not one of the Project's, or no API key reaches it, a line under the banner says so and names the `penguin config model` command that fixes it, such as `penguin config model add --provider deepseek --api-key <key>` for a group with no key, together with the environment variable the server would read the key from. A model picked with `/switch-model` before the first message is checked the same way. The first message is still sent, and the server refuses it with the same advice in the CLI's words. `penguin config` edits the Project on the machine it runs on, so for a remote `--server` the line says to run the command there.

| Option | Description | Default |
| --- | --- | --- |
| `--project-id <id>` / `--agent-id <id>` | Project and agent to use, as on `run`. | See [Global conventions](#global-conventions) |
| `--workspace <path>` | Workspace directory, as on `run`. | The working directory |
| `--model-id <id>` / `--provider <group>` | Model pair, as on `run`. | The Project's default model |
| `--approve <mode>` | Approval mode; see [Approval modes (--approve)](#approval-modes---approve). | The Project's default, else `allow-all` |
| `--thinking <level>` | Pins the Session's thinking level, as on `run`. | The Session's pinned level, else the agent config |
| `--resume [sessionId]` | Resumes a Session (full id or unique fragment). Without an id, resumes the agent's latest Session. | — |
| `--verbose` | Shows full tool output instead of collapsing long outputs; see [Tool output collapsing](#tool-output-collapsing). | Long outputs collapsed |
| `--server <url>` | Target server; see [Server connection](#server-connection). | — |

With `--resume`, the original Session fixes the Workspace and model, so `--workspace`, `--model-id` and `--provider` cannot override them; to change the model, use `/switch-model` inside the resumed chat. `--thinking` is still accepted: it re-pins the existing Session from its next LLM request. Changing the level mid-context costs the provider's cached context, so compact first. On exit, if the Session has any history, the REPL prints a copy-pastable `penguin chat --resume <sessionId>` command.

The chat shows every run of its Session, whoever started it. A Session can still be running when you resume it, for example when the terminal that started its Task was closed. The chat then shows the history, then the run so far, and follows the run until it ends before it gives you the prompt. A run started elsewhere while the chat waits at its prompt, in the Web App or another terminal, is shown the same way, its input included. While a run is shown, typing steers it, Ctrl-C stops it, an approval it is waiting on is asked in the chat, and `/exit` leaves the chat while the run goes on. A message sent while the Session compacts waits for the compaction and then runs. Following a run under way needs a server of the same version: with an older one the chat says so in a dim line and shows only the history and what streams from then on.

On a terminal, the REPL marks its prompts with OSC 133 semantic prompt sequences, the ones shells emit for shell integration: `A` and `B` around the `> ` prompt, `C` when a submitted prompt's turn starts, and `D;0` when it ends (`D;1` after an error). A terminal that supports them can jump between prompts and select one turn's output, and a program that runs the chat in a terminal of its own can tell when it is back at its prompt. Other terminals ignore them, and none are written unless both stdin and stdout are a terminal and `TERM` is not `dumb`. The marks are advisory: model output reaches the terminal unfiltered and can contain the same sequences.

### In-REPL commands

| Input | Behavior |
| --- | --- |
| Any text while a Task runs, typed or pasted | Mid-run steering. Enter sends it, a multi-line paste as one message; the text is queued and reaches the model between turns as a `[user_steering]` user message, and a `»` acknowledgment echoes the text. Rendering pauses while you type, so streamed output does not overwrite the line. If the Task finishes first, the text is sent as the next normal prompt: a line already entered at once, a paste not yet entered by the next Enter. |
| `/goal[:<budget>] <objective>` | Runs goal mode on the objective. The optional budget is a token budget, such as `/goal:500k`. Ctrl-C aborts the whole goal. See [Goal mode](/goal-mode). |
| `/compact` | Compacts the current context now. |
| `/clear` | Starts a fresh blank Session in place, on the same Workspace and model; your next message creates it. The old Session stays on the server and can be resumed with `--resume`. |
| `/thinking` | Shows this Session's thinking level: the level pinned by `--thinking` or `/thinking`, else the agent's configured level. It lists the levels the conversation's model tells apart, and names the level a level the model does not list applies as. |
| `/thinking <level>` | Pins the Session's thinking level (`none` / `low` / `medium` / `high` / `xhigh` / `max`); before the first message, the Session is created pinned to it. The level is never written back to the agent config. |
| `/switch-model` | Shows this Session's current model. |
| `/switch-model <provider> <model_id>` | Switches this Session's model in place. The context is summarized on the current model first, even when the agent's compaction mode is `discard`, and the conversation continues on the new model. When the current model is unavailable or the compaction fails, the new model gets the path of the conversation's Trace file instead of a summary, and a line names that file; a compaction you interrupt keeps the current model. A Session that has not run yet switches without compacting, and before the first message the Session is created on the target. The target must be in the Project's model config (`penguin config model list`); the two arguments are whitespace-separated, and a model id may contain `/`. |
| `/verbose` | Switches between collapsed and full tool output. |
| `/exit`, `/quit` | Quits. |

A pinned thinking level is soft-limited: it applies from the next request, even mid-context. The reply advises running `/compact` first, because the change invalidates the provider's cached context. Subagent Sessions spawned after the change inherit the pinned level.

### Tool output collapsing

Long tool outputs, such as an `exec_command` result or a whole file from `read_file`, are collapsed by default so they do not flood the screen. The first 4 lines stream live. When the output finishes, the REPL prints an elision marker (`… (+N lines, /verbose for full output)`) and the last 4 lines. Outputs of up to 9 lines appear in full.

Collapsing only affects the display: the model, the Trace and the Web App always receive the complete output. `/verbose`, or starting with `--verbose`, turns collapsing off for later outputs. History shown by `--resume` is collapsed the same way. `penguin run` never collapses output, because its output feeds pipes and nested CLIs.

### Ctrl-C

What Ctrl-C does depends on the REPL's state:

| State | Behavior |
| --- | --- |
| Awaiting tool approval | Denies that tool call. |
| Task running | Aborts the current Task and returns to input. |
| Task running, after the chat said that the server is away | Leaves the chat. |
| Input buffer not empty | Clears the current input. |
| Idle with an empty buffer | Shows an exit confirmation (y/N). |

If the server goes away while a run is shown, the chat says so once, after about 5 seconds, and tries to reach it every 1.5 seconds. If only the connection was lost, the chat goes on with the run once it is back; a server that restarted has ended the run, and the chat gives you the prompt. An open approval question is taken back and asked again only if the server still waits for the answer. What you had typed at it answers nothing.

## penguin session

Works with the Project's Sessions from the terminal: `ls` lists them, `log` renders one's history, `input` sends one a message or polls its last answer, `rename` sets its title, and `subagents` lists its subagents and whether each is running.

```bash
penguin session ls [options]
penguin session log [session_id] [options]
penguin session input [session_id] [options]
penguin session rename [session_id] -t <title> [options]
penguin session subagents [session_id] [options]
```

### penguin session ls

Lists the Project's Sessions, most recently active first, for all agents or for one with `--agent-id`. Subagent and company Sessions are not listed; their parent's Agent panel and company mode open them. Columns: short id (the 8-hex tail other commands accept as a fragment), agent, title, state (running, idle or needs approval), last active and the end of the Workspace path. Archived Sessions appear only with `-a`: the ones you archived, and, until you unarchive them in the Web App, the ones a program opened, such as those `run` creates, Agent API conversations and the new Sessions of scheduled tasks.

```bash
penguin session ls [options]
```

| Option | Description | Default |
| --- | --- | --- |
| `--project-id <id>` / `--agent-id <id>` | Scope. Without `--agent-id`, every agent of the Project is listed. | See [Global conventions](#global-conventions) |
| `-a, --all` | Includes archived Sessions. | — |
| `--days <n>` | Lists only Sessions whose last activity falls within the last n calendar days. Today counts as day 1, so `--days 2` covers yesterday and today, as `cost --days` does. Combines with `-a` and `--json`. | — |
| `--json` / `--server <url>` | See [Global conventions](#global-conventions). | — |

```bash
penguin session ls
penguin session ls --agent-id default_agent -a
penguin session ls --json
```

### penguin session log

Renders a Session's history with the same renderer the REPL uses. The session id is optional. When you omit it, the command uses the agent's most recent Session (see [Global conventions](#global-conventions)), so bare `penguin session log` shows what just happened.

```bash
penguin session log [session_id] [options]
```

| Option | Description | Default |
| --- | --- | --- |
| `--tail <n>` | Shows only the last n entries. | All entries |
| `-f, --follow` | Keeps following the live stream after the history. Read-only: Ctrl-C detaches without touching the Session. | — |
| `--timeout <duration>` | Stops following after this long (soft yield, exit 0). Only meaningful with `-f`. | — |
| `--project-id <id>` | Scope of the fragment search. | `PENGUIN_PROJECT_ID`, else `default_project` |
| `--agent-id <id>` | The agent whose most recent Session an omitted session id means. | `PENGUIN_AGENT_ID`, else `default_agent` |
| `--json` / `--server <url>` | `--json` prints the raw message array, and with `-f` one JSON message per line as messages arrive. A followed message carries its images as links to the server (`/api/sessions/<id>/stream-image/<sha256>`, see [Server API](/server-api#wire-format)), not as `data:` URLs. | — |

```bash
penguin session log                    # the agent's most recent session
penguin session log 402a2e24 --tail 20
penguin session log 402a2e24 -f
```

### penguin session input

Sends a message into a Session or, without `-m`, polls its last answer. The session id is optional. When you omit it, the command uses the agent's most recent Session (see [Global conventions](#global-conventions)), so bare `penguin session input` answers "what did my agent last say".

```bash
penguin session input [session_id] [options]
```

| Option | Description | Default |
| --- | --- | --- |
| `-m, --message <text>` | The message text. Omit it to poll the last assistant reply instead. | — |
| `--timeout <duration>` | Soft-yield wait budget. With `-m`, the command detaches at expiry as `run` does, and `--timeout 0` returns right after delivery. Without `-m`, the command takes the snapshot at expiry (`0` means immediately) and notes that the Session is still running. | Wait indefinitely |
| `--project-id <id>` | Scope of the fragment search. A full session id needs none. | `PENGUIN_PROJECT_ID`, else `default_project` |
| `--agent-id <id>` | The agent whose most recent Session an omitted session id means. | `PENGUIN_AGENT_ID`, else `default_agent` |
| `--json` / `--server <url>` | See [Global conventions](#global-conventions) and the JSON shapes below. | — |

With `-m`, the message goes in one request whatever the Session is doing: an idle Session starts a new Task, a running one receives the text as steering, delivered between turns, and one that is compacting or between runs queues it behind the run under way. By default the command waits and renders until the turn completes; for a queued message that is the run it starts, and Ctrl+C while it is still queued withdraws it instead of stopping the run ahead. A message withdrawn from the queue, by Ctrl+C or from another client, reports `aborted`. A turn that is aborted or fails exits 1. Like `run`, the command waits out background reports the turn still owes, renders the Tasks they start and reports the last one; Ctrl+C during that wait ends it with the answer so far and stops nothing.

When the input is not a terminal, the first call that needs approval ends the command with an error. A run the message started is stopped, as on `run`, and the exit code is 1; to answer or set the mode from a script, use `penguin run --session <id> --approve <mode>`, which the Session then keeps. A run the message only steered goes on, and the call keeps waiting: the exit code is 3, and the error names the command that answers it (see the exit codes above).

Without `-m`, the command is a poll that mirrors `input_subagent`'s empty-prompt semantics. It prints the Session's most recent complete assistant text, an idempotent snapshot of the last answer taken from the end of the history. Thinking, tool output and compaction summaries are skipped, and nothing is queued or steered. If the Session is running, the command first waits silently, up to `--timeout` when given (`--timeout 0` takes the snapshot immediately), including any background reports the turn still owes when it ends. If the Session waits for an approval, a line on stderr says so at once and how to answer. If the Session is still running at expiry, the command prints the latest text with the still-running note and exits 0, or 3 if an approval is still waiting. With `--timeout 0` it has not waited, so it exits 0 either way. If the Session is idle because its last run failed or was stopped, the command prints the last answer all the same, names the reason on stderr and exits 1. That includes a run that a crash of PenguinHarness cut off. While part of the Session is not saved, because the disk is full or cannot be written, the end of the last run may be missing: the command then says so and exits 1, and `--json` has the error `session_unsaved` and no `lastRun`. Ask again once it is saved.

Under `--json`:

- With `-m`, the command prints `{sessionId, status, text}`, where `status` is `completed`, `aborted`, `failed` or `running`; `failed` adds `error: {code, message}`, as on `run`. An approval nobody could be asked for adds it too: to `aborted`, with the code `approval_no_terminal`, when the run was stopped, and to `running`, with `approval_waiting`, when it goes on. The `--timeout 0` shape has no `text`.
- The poll form prints `{sessionId, status, text}`, where `status` is `idle` or `running`, and `text` is `""` when there is no reply yet. An idle Session adds `lastRun`: `completed`, `failed` or `aborted`; the last two add `error: {code, message}` and exit 1.
- If the command itself fails, it prints `{sessionId, status, text, error}` and exits 1, as `run` does (see the exit codes above).

```bash
penguin session input 402a2e24 -m "also check the tests"
penguin session input 402a2e24 -m "queue this" --timeout 0    # deliver and return immediately
penguin session input 402a2e24                    # poll: print the last assistant reply
penguin session input                             # poll the agent's most recent session
penguin session input 402a2e24 --timeout 5m       # poll, waiting out a running turn up to 5 minutes
```

### penguin session rename

Sets a Session's title. This is the same manual rename as the Web App's **Rename chat**, and the auto-generated title never overwrites it. The command sends `PATCH /api/sessions/<id>`, which applies the API's existing Project access check. The CLI authenticates with the local API token or a `penguin auth login` sign-in and adds no authorization of its own, so the command can rename any Session that credential can reach.

```bash
penguin session rename [session_id] -t <title> [options]
```

| Option | Description | Default |
| --- | --- | --- |
| `-t, --title <title>` | The new title. Required. Runs of whitespace become one space, and the result must be 1–120 characters. The server refuses control characters and bidirectional-override characters. | — |
| `--project-id <id>` | Scope of the fragment search. A full session id needs none. | `PENGUIN_PROJECT_ID`, else `default_project` |
| `--agent-id <id>` | The agent whose most recent Session an omitted session id means. | `PENGUIN_AGENT_ID`, else `default_agent` |
| `--json` | Prints `{sessionId, title}` instead of the done line. | — |
| `--server <url>` | See [Server connection](#server-connection). | — |

An explicit `session_id` always wins. When you omit it inside a Session, the command renames the calling Session (`PENGUIN_SESSION_ID`), so an agent asked to rename "this chat" renames its own. Only when `PENGUIN_SESSION_ID` is unset does it fall back to the agent's most recent Session, which can be a different, parallel one.

```bash
penguin session rename -t "Q3 release prep"              # inside a session: renames it
penguin session rename 402a2e24 -t "Q3 release prep"     # by fragment, from outside
penguin session rename 402a2e24 -t "Q3 release prep" --json
```

### penguin session subagents

Lists a Session's subagents, newest first, and whether each is running. Subagent Sessions never appear in `session ls`; this is where you see them from the terminal, and how an agent checks from its shell whether its own subagents are still running. The listing is the one the Web App's Agent panel reads (`GET /api/sessions/<id>/subagents`), and a subagent is running when its own Trace ends in a Task that has begun and not yet ended. A Task left open by a server crash is closed when the server next loads it, so a subagent cut off that way reads as idle.

```bash
penguin session subagents [session_id] [options]
```

| Option | Description | Default |
| --- | --- | --- |
| `--running` | Lists only the running subagents. | — |
| `--project-id <id>` | Scope of the fragment search. A full session id needs none. | `PENGUIN_PROJECT_ID`, else `default_project` |
| `--agent-id <id>` | The agent whose most recent Session an omitted session id means. | `PENGUIN_AGENT_ID`, else `default_agent` |
| `--json` / `--server <url>` | See [Global conventions](#global-conventions) and the JSON shape below. | — |

The session id works as for `session rename`: an explicit one always wins, and when you omit it inside a Session, the command lists the calling Session's subagents (`PENGUIN_SESSION_ID`). Only when `PENGUIN_SESSION_ID` is unset does it fall back to the agent's most recent Session, named on a dim `[latest]` line on stderr.

Columns: `SUBAGENT_ID` (the `subagent_id` the parent was handed, which `input_subagent` takes; the 8-hex tail of the subagent's Session id when the server names none), agent, title, running/idle, and when its latest Task started and ended. Under `--json` the command prints an array of `{sessionId, subagentId, agentId, title, running, taskBeganAt?, lastTaskEnd?}`, where `sessionId` is the full id and a running subagent has no `lastTaskEnd`. A Session with no subagents prints one line and exits 0.

```bash
penguin session subagents                    # inside a session: its own subagents
penguin session subagents --running --json   # just the running ones, for a script
penguin session subagents 402a2e24           # another session's, by fragment
```

## penguin agent

`agent ls` lists the Project's agents with their id, name, session count and description. `agent create` creates an agent. `agent export` and `agent import` move an agent as a zip of its directory; see [penguin agent export and import](#penguin-agent-export-and-import). `agent plugin` installs and uninstalls library plugins on an agent; see [penguin agent plugin](#penguin-agent-plugin). `agent api` manages an agent's API; see [penguin agent api](#penguin-agent-api).

```bash
penguin agent ls [--project-id <id>] [--json] [--server <url>]
penguin agent create --agent-id <id> [options]
```

Options of `agent create`:

| Option | Description | Default |
| --- | --- | --- |
| `--agent-id <id>` | The agent id, which is also its directory name. Required. | — |
| `--name <name>` / `--description <text>` | Display name and description. | — |
| `--author <author>` | Who is creating the agent: `user`, `agent` or `company`. | `agent` inside a conversation, otherwise `user` |
| `--plugins <names>` | Comma-separated library plugin names to preinstall, each with its Skills and hook package. Unknown names are rejected before anything is created. | — |
| `--default-plugins` | Also install the library's default-install plugins. Omitting it (or passing the deprecated `--no-default-plugins` alias) leaves defaults out. | `false` |
| `--project-id <id>` / `--json` / `--server <url>` | See [Global conventions](#global-conventions). | — |

```bash
penguin agent ls
penguin agent create --agent-id helper --name "Helper" --plugins software-development
```

### penguin agent export and import

```bash
penguin agent export <agent-id> [--out <file>] [--no-skills] [--no-hooks] [--no-memory] [--no-workbenches] [--no-workbench-data] [--schedules] [--traces none|last:<N>|<from>..<to>] [--project-id <id>] [--json] [--server <url>]
penguin agent import <file.zip|file.tar.gz|directory> [--agent-id <id>] [--overwrite] [--project-id <id>] [--json] [--server <url>]
```

`export` saves the agent as `<agent-id>-<yyyymmdd>.zip`, or as `--out` says, with the same defaults as the Web App's dialog: every part but the scheduled tasks, and no Traces. `--traces last:<N>` takes the N most recently active Sessions (1–500), each with the subagent Sessions it started; `--traces 2026-10-01..2026-10-31` takes the Sessions in those date folders. The vault never travels. See [Export and import an agent](/agents#export-and-import-an-agent).

`import` uploads a zip, or a `.tar.gz` snapshot package until 1.0, as it is. A directory is an agent's directory, holding `agent_state/` and, if any, `traces/`; it is zipped under its own name, without `node_modules` or `.git`. The id is `--agent-id`, else the zip's top-level folder or the directory's name. A taken id is refused with the way to overwrite it: `--overwrite` replaces that agent's State after a backup snapshot, and only the Project owner may. The command prints whether the agent was created or overwritten, its version, and the Sessions skipped because this server already has them.

```bash
penguin agent export helper --traces last:20
penguin agent import helper-20261109.zip --agent-id helper_copy
penguin agent import ./ported/my_agent
```

### penguin agent plugin

```bash
penguin agent plugin add <plugin...> --agent-id <id> [--project-id <id>] [--json] [--server <url>]
penguin agent plugin rm <plugin> --agent-id <id> [--delete-data] [--project-id <id>] [--json] [--server <url>]
```

`add` installs plugins from the server's plugin library on an agent, as **Install on Agent** does on the **Plugins** page: each plugin's Skills, hook package, MCP servers and workbenches are copied onto the agent, all of them or none — an unknown name, or an MCP server name the agent already has from elsewhere, refuses the whole request. Name a plugin as `penguin plugin list` prints it (its npm package name, such as `@acme/penguin-notes`) or by its plugin name (`penguin-notes`). Each workbench is copied into the agent's State, where the server loads it and puts it in the App Center, and every part copied records the plugin's npm version. Adding a plugin again rewrites the agent's copy from the library as it is now: for a linked package that is its directory, so an edit reaches the agent without a new version. The plugin works from the agent's next task; when its server module now waits for an administrator, the command says so. `rm` uninstalls a plugin from the agent, which only a project owner may do. Its workbenches' data stays in the agent's folder (`app/data/<workbench>`), and the command prints where; installing the plugin again finds it. Add `--delete-data` to delete that data too. The plugin must already be in the library: `penguin plugin install` puts it there.

```bash
penguin plugin install ./acme-penguin-notes-1.2.0.tgz
penguin agent plugin add @acme/penguin-notes --agent-id helper
penguin agent plugin rm penguin-notes --agent-id helper
```

### penguin agent api

Manages an agent's [Agent API](/agent-api), the way its **API** tab does: whether programs may call it, keyless access, the approval mode its API conversations start with, and its keys. Any member can run `status` and `keys ls`; the server takes every change from the Project's owner only, and `server` from an admin only.

Every change also takes a person's sign-in. The server refuses the local API token on them with `human_required`, because every agent's commands carry that token and an agent must not expose itself. Run `penguin auth login` once, or `penguin auth token` on the server's machine; outside a Session the CLI then sends a refused change again with that sign-in. Without one, or when the server no longer accepts it, a change prints that hint and exits 1.

```bash
penguin agent api status        --agent-id <id> [--project-id <id>] [--json] [--server <url>]
penguin agent api enable        --agent-id <id> [--open | --no-open] [--approve <mode>] [...]
penguin agent api disable       --agent-id <id> [...]
penguin agent api set           --agent-id <id> [--open | --no-open] [--approve <mode>] [...]
penguin agent api keys ls       --agent-id <id> [...]
penguin agent api keys create   --agent-id <id> --name <name> [...]
penguin agent api keys rm <keyId> --agent-id <id> [...]
penguin agent api server on|off [--json] [--server <url>]
```

| Command | What it does |
| --- | --- |
| `status` | Prints whether the API is on, keyless access, the approval mode, the Base URL (the server's address followed by `/api/amsp/v1`), the Agent ID (`<projectId>/<agentId>`), the number of keys and the server-wide switch. `--json` prints `{agent, baseUrl, api, serverEnabled}` |
| `enable` | Turns the API on; `--open` / `--no-open` and `--approve` set keyless access and the approval mode in the same request. Prints the status it left |
| `disable` | Turns the API off. Keyless access, the approval mode and the keys are kept. Prints the status it left |
| `set` | Changes keyless access or the approval mode and leaves the switch as it is. Given neither, it sends nothing and exits non-zero |
| `keys ls` | Lists the keys: id, name, prefix, created and last used (`never` until a run uses it). `--json` prints the array |
| `keys create` | Creates a key. The key alone is printed to stdout, and the confirmation to stderr, so `KEY=$(penguin agent api keys create …)` captures exactly the key. It is shown this once. `--json` prints `{key, secret}` |
| `keys rm` | Deletes a key by its id; a program presenting it is refused from its next request. An unknown id fails with `key_not_found` |
| `server` | Turns the Agent API on or off for the whole server (`agentApiEnabled`). Off refuses every agent's API requests and keeps their settings and keys. Any state other than `on` or `off` sends nothing and fails |

Options:

| Option | Description | Default |
| --- | --- | --- |
| `--agent-id <id>` | The agent. Required: unlike other commands, it never falls back to `PENGUIN_AGENT_ID` or `default_agent`, so no agent is exposed by default. | — |
| `--open` / `--no-open` | Allows keyless access / requires a key (`enable`, `set`). | Unchanged |
| `--approve <mode>` | The approval mode new API conversations start with; see [Approval modes (--approve)](#approval-modes---approve). A mode that asks sends the question to the calling program (`enable`, `set`). An unknown mode fails before any request. | Unchanged |
| `--name <name>` | The key's name, 1–64 characters (`keys create`, required). | — |
| `--project-id <id>` / `--json` / `--server <url>` | See [Global conventions](#global-conventions). | — |

```bash
penguin auth login
penguin agent api enable --agent-id helper --approve read-only
KEY=$(penguin agent api keys create --agent-id helper --name ci)
penguin agent api status --agent-id helper --json
```

## penguin project

`penguin project ls` lists the Projects this account can reach, its own and shared ones, with their id, display name and role. It takes `--json` and `--server`.

```bash
penguin project ls
```

## penguin plugin

Installs and removes the plugins on the server, which is an admin's to do: the CLI calls with the server's local API token, which is the admin's, so an agent can install a plugin it has reviewed in a conversation. Each command takes `--project-id` (defaulting to `PENGUIN_PROJECT_ID`, then `default_project`), `--json` and `--server`.

- `penguin plugin install <specifier>` installs a plugin on the server: an npm package name, optionally with a version, range or tag (`@scope/name`, `name@1.2.0`), or an https link to a git repository or a tarball (`https://github.com/o/r`, `github:o/r#v1`). The server refuses anything else, such as a path that is not a package directory, an `http:` link or a link to a folder inside a repository. A plugin of Skills, hooks, MCP servers or workbenches joins the plugin library, and you install it on an agent with [`penguin agent plugin add`](#penguin-agent-plugin) or from the **Plugins** page. A plugin of server modules is also listed for the Project and loaded at once, which stops the agent runs in progress on the server.
- `penguin plugin install <file.tgz>` installs a plugin package from a local tarball as `npm pack` writes it (`.tgz` or `.tar.gz`, every file under one top-level folder). The CLI unpacks it into a scratch directory and refuses it, sending nothing, when a path would land outside the package or it holds more than a package may (2,000 files, 50MB in all); links and devices are never written. It then installs as the directory below would.
- `penguin plugin install <directory>` installs a plugin package from a local directory that holds a `package.json` (a directory wins over an npm name spelled the same). The package must be built: its `ifaces.json` is what the server reads, so build it first with `penguin plugin build`, or with the package's own build (`npm install`, then `npm run build`, which runs `penguin-kit build`); a directory without one is refused before anything is sent. The CLI then reads it with the plugin library's own reader and stops, sending nothing, when the library would refuse it; it then zips the directory without `node_modules`, `.git` and `.npmrc` and uploads it the way **Upload a zip** does. When the server holds another version of the package, the command says so; add `--overwrite` to replace it. With `--overwrite`, a package without server modules is also replaced at the same version, so an edited package goes up without a new version; a package with server modules is left as it is at the same version and needs a new one. A package may carry MCP servers alone, declared as `mcpServers` contributions in its `src/index.ts`; after the upload the command prints one line per server the package carries, with its name, transport and target: the URL, or the command a stdio server runs on the server. This is how an agent installs a plugin it has ported; see [Import and export plugins](/skills#import-and-export-plugins).
- `penguin plugin link <directory>` links a local plugin package directory into the server's plugin prefix: the directory stays where it is and the server loads it in place, so an edit to the directory applies on the next load instead of going through a package and upload every time. Any kind of plugin links: server modules, or Skills, hooks, MCP servers and workbenches alone, which the library reads from the directory; add it to an agent again to copy an edit there. Linking needs npm on the server: the desktop app has none unless Node.js is installed, and then `penguin plugin install <directory>` is the way. The CLI first reads the directory with the plugin library's own reader and stops, sending nothing, when the library would refuse it; the server then records the directory as a `file:` dependency of the prefix, which npm reifies as a symlink to the directory. When the name is already installed in the prefix, the command says so; add `--overwrite` to replace it with the link. The Plugins page shows a linked plugin beside the installed ones with a **link** tag naming the directory, and reads its version and description from the directory: an edit shows on the next refresh, and a deleted directory shows the row's fault. `penguin plugin remove` takes the link out and leaves the directory untouched.
- `penguin plugin build [directory]` builds the plugin package in the directory, the current one by default: it writes `ifaces.json` with this PenguinHarness's own generator (`penguin-kit build`), compiling the package's `tsconfig.json`, so the package needs no `node_modules` and nothing is downloaded. It then reads the package as the plugin library will, prints each warning the library has about it, and lists what the package carries. A directory without a `tsconfig.json` is refused. A CLI pushed to a machine as one file has no generator and says so; build with the package's own build there.
- `penguin plugin remove <name>` removes the plugin from the Project, and from the server once no other Project lists it. The copies on agents are not touched; to take a plugin off an agent, use [`penguin agent plugin rm`](#penguin-agent-plugin).
- `penguin plugin list` (or `ls`) lists the server modules the Project lists, with their state on this server, and the plugins of Skills, hooks or MCP servers installed on the server.

```bash
penguin plugin install @acme/penguin-notes@1.2.0
penguin plugin install https://github.com/acme/penguin-notes --project-id my-project
penguin plugin build ./penguin-notes
penguin plugin install ./penguin-notes --overwrite
penguin plugin install ./acme-penguin-notes-1.2.0.tgz
penguin plugin link ~/src/penguin-notes
penguin plugin list --json
penguin plugin remove @acme/penguin-notes
```

To install a plugin from a zip, use **Import plugin** on the **Plugins** page; see [Import and export plugins](/skills#import-and-export-plugins).

## penguin cost

Shows Token usage and cost from the server's usage aggregates. By default the command prints a summary card with today, the last 7 days and the total, which ignore any range options. `--by` prints a grouped table instead.

```bash
penguin cost [options]
```

| Option | Description | Default |
| --- | --- | --- |
| `--days <n>` | Covers the last n days by setting the from and to dates. | — |
| `--from <date>` / `--to <date>` | Explicit range in `yyyy-mm-dd`, always given as a pair. | — |
| `--by <dimension>` | Groups by `date`, `agent`, `model` or `session`. | Summary card |
| `--project-id <id>` / `--agent-id <id>` | Scope. `--agent-id` filters, and there is no default agent: costs cover the whole Project unless you narrow them. | Project: see [Global conventions](#global-conventions) |
| `--json` / `--server <url>` | See [Global conventions](#global-conventions). | — |

A `+` after a cost marks a partial sum: some model in that bucket has no pricing configured. `-` means there is no priced usage at all.

```bash
penguin cost
penguin cost --days 7 --by model
penguin cost --from 2026-08-01 --to 2026-08-25 --by agent
```

## penguin schedule

Lists and manages the Project's scheduled tasks.

```bash
penguin schedule ls [--project-id <id>] [--agent-id <id>] [--json] [--server <url>]
penguin schedule add <name> --prompt <text> --start-at <ISO|now> [options]
penguin schedule update <name> [options]
penguin schedule rm <name> [--project-id <id>] [--agent-id <id>] [--json] [--server <url>]
```

`penguin schedule ls` lists the scheduled tasks of all agents, or of one with `--agent-id`. Columns: agent, name, enabled, start time, period (`once` for one-shot tasks), target (a bound Session's short id, or `new session`), last fired, and a status marker for every state other than active (`expired`, `done`, `missed` or `invalid`). Schedule files that cannot be parsed are listed too, marked `invalid`. Done, missed and expired tasks are archived by the server and soon drop out of the list; see [Finished tasks are archived](/schedules#finished-tasks-are-archived).

`add`, `update` and `rm` go through the API, which writes the schedule's TOML file. The file stays the single source of truth, and the CLI acts as a validated writer, the same pattern model config and the vault follow: updates go through the system interface, validation happens at the interface layer, and hand edits stay possible. API errors are printed verbatim, so an agent gets validation right away instead of waiting for the reconcile pass that a hand edit goes through.

Options of `add` and `update`:

| Option | Description | Default |
| --- | --- | --- |
| `--prompt <text>` | The text each firing sends. Required on `add`. | — |
| `--start-at <ISO\|now>` | First fire time, in ISO 8601 or the literal `now` for the current instant. A one-shot task needs a time that is still ahead, so `now` only suits a task with `--period`. Required on `add`. | — |
| `--period <duration>` | Fixed interval, at least `5m` (for example `30m`, `12h`, `1d`, `7d`). | One-shot |
| `--end-at <ISO>` | Stops firing after this instant, which cannot be in the past. | — |
| `--session-id <id>` | Binds firings to one Session. Use either this or the new-session options, not both. | — |
| `--workspace <path>` / `--model-id <id> --provider <group>` | New-session mode: each firing creates a Session on this Workspace and model. The model pair is both-or-neither. | A temporary Workspace; the Project's default model |
| `--disabled` (`add`) | Creates the task disabled. | Enabled |
| `--enable` / `--disable` (`update`) | Turns the task on or off. | — |
| `--project-id <id>` / `--agent-id <id>` / `--json` / `--server <url>` | See [Global conventions](#global-conventions). | — |

- `add` creates the task enabled, because adding a task means you want it to run; `--disabled` opts out. This is a deliberate difference from the raw file, whose `enabled = false` default stays for hand edits.
- `update` reads the stored task, changes it and writes it back, so fields you do not specify keep their values. Switching between the bound-Session and new-session targets clears the other target's fields.
- `rm` deletes without asking. The server still requires the Project owner.

```bash
penguin schedule add daily-report --prompt "summarize the day" --start-at 2026-09-01T09:00:00Z --period 1d
penguin schedule add deploy-watch --prompt "check the deploy" --start-at now --period 30m --session-id 402a2e24
penguin schedule update daily-report --period 12h --disable
penguin schedule rm daily-report
```

## penguin org

Company mode's command family, a thin client over the organization API. An organization's files under the Project directory (the employee tree, the desks ledger, the calendar, tickets and channels) stay the single source of truth. Every subcommand either reads a projection of those files or writes through the route that edits them, under the same validated-writer contract `schedule` follows: API errors are printed verbatim, so an agent gets validation right away instead of waiting for the reconcile pass a hand edit goes through. By convention, generated ids carry a prefix, `co_` for an organization and `ch_` for a channel. The server proposes these prefixes but never enforces them, so an id passed here is created exactly as typed.

```bash
penguin org ls [--project-id <id>] [--json]
penguin org create --org-id <id> --mission <s> [--name <s>] [--language <zh|en>] [--workspace <path>] [--ceo-budget <usd>] [--model-id <id> --provider <p>] [--project-id <id>]   # by convention `co_<slug>`
penguin org show [--org-id <id>] [--json]                       # overview: working language, employees and states, board counts, spend against budget, pending items
penguin org chart [--org-id <id>] [--json]                      # the employee tree
penguin org hire (--agent-id <id> | --new-agent <id> [--name <s>] [--description <s>] [--skills <a,b>]) --title <s> --reports-to <agent_id> [--workspace <path>] [--budget <usd>] [--duties <s>]
penguin org employee set <agent_id> [--title <s>] [--reports-to <agent_id>] [--workspace <path>] [--budget <usd>] [--duties <s>] [--model-id <id> --provider <p>]
penguin org employee avatar [<agent_id>] (--file <image> | --clear)   # PNG/JPEG/WebP ≤ ~96 KiB; the id defaults to PENGUIN_AGENT_ID, so an employee sets its own
penguin org leave <agent_id>                                    # out of the organization (not the CEO); the Agent itself stays
penguin org desk show [<agent_id>] [--json]                     # the desk session id and Workspace (opens the desk if there is none)
penguin org desk renew [<agent_id>]                             # a fresh desk session (resets the context)
penguin org calendar ls [--agent-id <id>] [--json]
penguin org calendar add <name> [--agent-id <id>] --prompt <s> --start-at <ISO|now> [--period <dur>] [--end-at <ISO>] [--title <s>] [--disabled]
penguin org calendar update <name> [--agent-id <id>] [same fields] [--enable|--disable]
penguin org calendar rm <name> [--agent-id <id>]
penguin org ticket ls [--status <col>] [--owner <principal>] [--blocked] [--json]
penguin org ticket show <ticket_id> [--json]
penguin org ticket create --title <s> (--goal <s> [--criteria <s>] | --body-file <path>) [--owner <principal>] [--slug <words>] [--parent <ticket_id>] [--notify <p,p>] [--priority P0|P1|P2] [--due <date>]
penguin org ticket move <ticket_id> --to <col> [--reason <s>]   # moving into rejected needs a reason
penguin org ticket assign <ticket_id> --owner <principal>
penguin org ticket block <ticket_id> --reason <s> [--by <principal|ticket_id>]   # the ticket stays in its column
penguin org ticket unblock <ticket_id>
penguin org ticket progress <ticket_id> -m <text>               # a progress entry, attributed to the calling session
penguin org ticket start <ticket_id> [-m <note>] [--workspace <path>] [--agent-id <id>] [--json]   # a ticket session working on the ticket in the background; prints its id
penguin org ticket attach <ticket_id> [--session <session_id>]   # an existing session as a contributor (default: the calling session)
penguin org channel ls [--json]                                 # every channel for a person, its own for an employee
penguin org channel create <channel_id> [--name <s>] [--purpose <s>]   # a new channel holds only its creator; `ch_<slug>` by convention
penguin org channel show <channel_id> [--json]                  # purpose, member count and the member list
penguin org channel invite <channel_id> <principal>...          # any member invites; one POST per principal
penguin org channel join <channel_id>                           # people only; an employee waits to be invited
penguin org channel leave <channel_id>                          # self-removal
penguin org channel remove <channel_id> <principal>             # people only
penguin org channel archive <channel_id> | unarchive <channel_id>      # people only; read-only while archived
penguin org channel tail [--channel <id>] [--date <d>] [-n <count>] [--json]
penguin org channel send -m <text> [--channel <id>] [--ref-ticket <id>] [--ref-session <id>]
penguin org handbook list [--json]
penguin org handbook show [path] [--json]
penguin org handbook write <path> (-m <text> | --file <file>)
penguin org handbook rm <path>
penguin org finance [--period <YYYY-MM>] [--json]
```

### Common options

Every subcommand takes `--org-id <id>`, `--project-id`, `--json` and `--server`.

`--org-id` defaults to `PENGUIN_ORG_ID`, the one variable company mode adds to the environment described under [Server connection](#server-connection). The server injects it into every tool subprocess of a desk or ticket session, so an employee's own `penguin org` calls reach its organization without naming it, while a person in a shell passes the flag. There is no default organization: with neither the flag nor the variable, the command fails before contacting any server. `create` is the exception, because its `--org-id` is the id to create and never comes from the environment.

`--json` prints the response as one line of JSON. Without it, the write commands print a one-line confirmation.

### Caller identity in a session

Inside a session, the same environment identifies the caller:

- `--agent-id` on the `calendar` commands and the `<agent_id>` argument of `desk` default to `PENGUIN_AGENT_ID`, so an employee schedules its own events and renews its own desk. `calendar ls` without the flag lists every employee's events.
- `ticket start` runs the ticket session as `--agent-id` when given, else as `PENGUIN_AGENT_ID` when it is set, else as the ticket's owner, whom the server picks. The command also sends `PENGUIN_SESSION_ID`, which lets the server enforce its rule: only the ticket's owner, or a person, starts the ticket's sessions. An employee that asks for someone else's ticket, or for a ticket with no employee owner, gets `403 not_ticket_owner`, printed verbatim. The error tells it to assign the ticket instead (`penguin org ticket assign <id> --owner agent:<employee>`) and let that employee's desk pick it up in its next sweep. The owner uses `--agent-id` to bring a colleague onto its own ticket.
- The ticket writes (`create`, `assign`, `move`, `block`, `unblock`, `progress`) and the channel writes (`create`, `invite`, `join`, `archive`, `unarchive`, `send`) send `PENGUIN_SESSION_ID` in their request body, so the file records the session's employee rather than the token's user. `ticket attach` attaches that session when `--session` is omitted; `--session` takes a full id or a unique fragment, as everywhere.
- The channel reads (`ls`, `show`, `tail`) and the member DELETE behind `leave` and `remove` have no request body, so they send the same session as `?sessionId=`. Without it, the server would answer an employee as the signed-in person, and `channel ls` would list every channel instead of the employee's own.

### ls, show and chart

- `ls` lists the Project's organizations with their employee, ticket and spend counts.
- `show` prints one organization's overview: name, mission, status and working language, employees by state, tickets per column, and the period's spend against the CEO's budget. It also lists what waits for you: mentions, tickets to review, and tickets blocked on you.
- `chart` prints the reporting tree, indented by level, with each employee's title, live state, own and cumulative spend, and budget.

An organization or employee that fails validation is listed with `invalid: <reason>` rather than hidden.

### create

`--ceo-budget` is the CEO's monthly budget in USD and defaults to 100. Budgets are compared along the cumulative line, the employee plus every subordinate, so the CEO's budget covers the whole company. A new organization is therefore capped rather than unbounded, and the trigger block of the initialization run names the number so the CEO can size its hiring proposal to it. `0` is a real budget of zero. To remove the cap again, send `PATCH .../employees/<org_id>_ceo` with `budget: null`, as the Web App's employee editor does.

`--language zh|en` sets the organization's working language. Without it, the mission decides: one Han character anywhere in it makes the language `zh`. Everything the organization writes follows this language: its handbook, the employee briefs, the CEO's initialization run and the desk session titles.

### hire

`hire` takes exactly one of `--agent-id`, which hires an existing agent, and `--new-agent`, which creates one. For a new agent, `--name`, `--description` and `--skills` describe it; `--skills` lists extra library plugins, added on top of `agent-company,agent-development`, which every employee needs.

`--workspace` is a subdirectory of the organization's shared workspace (`.` for all of it) or an absolute path. It is never resolved against the CLI's working directory. It defaults to a subdirectory named after the employee, because the shared root holds the shared inputs and is nobody's desk.

- A relative subdirectory is normalized, so `./hr`, `hr/` and `hr` are the same partition. The server creates it when it records the hire, so `--workspace hr` is enough and nothing has to exist first.
- An absolute path names one of the user's own directories and must already exist.
- A path that climbs out of the shared workspace with `..` is refused with 400 `invalid_workspace`.

A desk or ticket session also creates its directory when it opens. `--budget` is the monthly budget in USD for the employee plus everyone below it.

### employee set

`employee set` changes only the fields you give. `--workspace` works as it does for `hire` but has no default: the partition changes only when you pass the flag. `--budget` is the monthly budget in USD for the employee plus everyone below it. The model pair is both-or-neither, as everywhere; it names the model the employee's next desk opens on and leaves the open desk as it is (see [Desk sessions](/company-mode#desk-sessions)).

### calendar

`calendar` uses the same writer as `penguin schedule`: `add` creates an enabled event unless you pass `--disabled`, `--start-at now` means the current instant, `update` reads the stored event, changes it and writes it back, and `rm` deletes without asking. Events fire into the employee's desk session, and only while both the organization and the employee are active; otherwise the status column shows `paused`.

`add` and `update` answer with the event plus any rota advice the write triggered: another employee's recurring event on the same start minute, a second recurring event for the same employee with the same period, or a recurring event that starts at `now`. The CLI prints each piece of advice on its own line as `Rota notice: …`. The advice never blocks the write, and the lines stay in the server's English.

### ticket

- `ls` fetches the whole board and filters it locally. `--status` takes a column: `proposed`, `in_progress`, `review`, `done` or `rejected`. Under `--json`, `ls` prints the filtered list as `{ tickets, invalidFiles }`.
- `show` prints the derived figures first (column, running state, cost and rolled-up cost, contributing sessions, child tickets), then the ticket's own fields, its prose sections, and its operation history under `History:`.
- `create` takes either `--goal` (with `--criteria`) or the whole Markdown body from `--body-file`. The frontmatter is generated either way.
- `start` prints the bare session id, as `run --background` does, for `penguin session log` and `penguin session input` to pick up.
- `--owner <principal>` names the one principal responsible: an employee (an agent id or `agent:<id>`) or a Project member (`user:<id>`). It defaults to the caller. When no `--notify` is given, the owner becomes the whole `notify` list, but only if the owner is an employee: a person is not notified about a ticket they own, and adds themselves with `--notify` to be told.
- Who filed a ticket is not a flag. It is the `created` entry of the ticket's history, taken from the environment the command ran in.
- New tickets use `ticket-<yyyy-mm-dd>-<slug>`, where the slug is lowercase English words joined by hyphens. `--slug <words>` sets it. A title with too little English in it needs this flag when the server cannot have the Project's model name it (400 `slug_required`).
- A write that claims work also records the calling session as one of the ticket's contributing sessions, so its cost is added to the ticket. These writes are `progress`, an edit of the body, and `move --to review`. Moving into any other column, `block` and `unblock` record nothing.
- `progress -m` takes one plain sentence saying what was done and where; the server records who wrote it and when.
- `--goal`, `--criteria` and `progress -m` ask for every input, deliverable and file to be named by its full path.

### channel

`--channel` defaults to `default_channel`, the all-hands channel that every employee and Project member is in. `ls` lists it first, under its localized label rather than its stored name.

A new channel holds only its creator. An employee gets in when a member invites it; a person may `join` any channel and can read all of them. `join` and `leave` always act on the caller's own principal (the session's employee inside a desk or ticket session, the signed-in person outside one), so joining can never add someone else. `join`, `remove`, `archive` and `unarchive` are actions for people: inside a session the server answers them with `403 not_a_member`, which is printed verbatim like every other API error.

`tail` prints the day's last 20 messages as `time  sender  text`; `-n` changes the count and `--date` picks another day. Under `--json` it prints the day's response with those messages. `send` posts one message, and `@agent:<id>` and `@all` mentions trigger the mentioned employees' desks. A `system` line carries a structured `notice` beside its English text, so `tail` renders it in the CLI's own language; a notice kind this build does not know keeps the English text.

### handbook

- `list` lists the handbook's files with their path, size and last update, the index first.
- `show` prints one document, or the index (`README.md`) when no path is given.
- `write` stores a document from exactly one of `-m <text>` and `--file <file>`.
- `rm` deletes a document. The index cannot be deleted.

Paths that contain `..` segments are refused.

### finance

`finance` prints the period's spend per employee (own and cumulative along the reporting line, against the budget, with `warned` and `paused` marks) and per ticket, then the total. When some usage ran on a model without pricing, a note on stderr says the figures are a lower bound.

## penguin browser

Drives the agent browser, a thin client over the server's `/api/builtin-browser` routes. The browser is the one the user chose: the desktop app's [Built-in Browser](/builtin-browser), or [the user's own Chrome](/builtin-browser#use-your-own-chrome) through the PenguinHarness Browser extension. The commands are the same for both, and none of them picks the backend. The commands follow GenericAgent's `web_scan` / `web_execute_js` design: `scan` reads the page, and `exec` runs JavaScript in it and reports what changed. The output is written for an agent to read: short labelled lines, nothing decorative. The preinstalled `browser-automation` plugin teaches agents to use it.

```bash
penguin browser status                                   # which backend, available? and the open tabs
penguin browser tabs                                     # id (* = active), title, URL
penguin browser open <url> [--new-tab]                   # in the active tab (a new one when none is open), or a new tab
penguin browser switch <tab-id>
penguin browser close [<tab-id>]                         # default: the active tab
penguin browser scan [--text] [--full | --within <@ref|selector>] [--max-chars <n>]   # the viewport as simplified HTML, or text
penguin browser exec [<script> | -] [--file <f>] [--save <f>] [--no-monitor] [--timeout <s>] [--accept-dialogs]
penguin browser click <@ref|selector> [--index <n>] | --at <x>,<y> [--accept-dialogs]
penguin browser type [<@ref>] <text> [--selector <css|@ref>] [--submit] [--accept-dialogs]
penguin browser wait <@ref|selector> [--index <n>] | --text <text> | --gone <@ref|selector> [--timeout <s>]
penguin browser screenshot [-o <file.png>] [--full-page]
penguin browser cdp <Domain.method> [--params '<json>']
penguin browser resize [<w>x<h>] [--scale <n>] | --fit   # the tab's page size
penguin browser import --list | --from <source-id|browser> [--cookies] [--history] [--domain <d>]...
penguin browser history [<query>] [-n <count>]
```

### Tabs, output and the calling session

- `--tab <id>` names the tab that `open`, `scan`, `exec`, `click`, `type`, `screenshot`, `cdp` and `resize` act on: a tab id from `tabs`, or `active`, the default.
- `--json` prints the response as one line of JSON, and `--server` works as everywhere.
- Inside a session, every command sends `PENGUIN_SESSION_ID`: in the body, or in the query of a `GET` or `DELETE`. The server then acts for the person driving that session, so an agent drives its own user's Chrome, and the app opens the Browser panel in the conversation that is driving it.
- These commands never auto-start a server: a server started that way would have no desktop app to host the built-in browser, and no Chrome paired with it. With no server running they fail with `browser_unavailable`.
- The labels and messages follow the CLI's language. The examples here are the English output; with `PENGUIN_LANG=zh` they are in Chinese.

`status` prints `status: available` with the backend, then the tab list. The backend is `builtin`, or `chrome` followed by the user's Chrome and the extension's version:

During an agent's turn, once it has used the browser, `status` also prints who operates its pages: `control: agent (you)`, or `control: user: …` once the user took control, with what to do.

```text
status: available · backend: chrome (Chrome 130 on macOS, extension 0.2.13)
tabs: *1203 Your Orders
```

When the browser cannot be driven, `status` prints `status: unavailable (<reason>)` with the backend, then a `note:` saying what to tell the user, and exits 1:

```text
status: unavailable (extension_not_paired) · backend: chrome
note: No Chrome is paired for this user. Ask the user to install the PenguinHarness Browser extension and pair it: Browser panel → Connect your Chrome.
```

| Reason | Backend | Meaning |
| --- | --- | --- |
| `not_desktop` | builtin | The server is not the desktop app's |
| `shell_unsupported` | builtin | The desktop app is too old for the browser |
| `no_window` | builtin | The app has no window open |
| `extension_not_paired` | chrome | The user has paired no Chrome |
| `extension_disconnected` | chrome | The user's Chrome is paired but not connected now |
| `extension_disabled` | chrome | An administrator turned Chrome extension connections off |

Once the desktop app has measured the built-in browser's tabs (it does every 10 seconds), `status` adds a `memory:` line: the memory the tabs use together and how many tabs there are, then this computer's free and total memory (not on macOS). While the browser is too heavy (over 1.5 GB in its tabs, under 10% of the computer's memory free, or over 12 tabs) a `warning:` line follows, saying what is too much and to close the tabs no longer needed:

```text
status: available · backend: builtin
tabs: *12 Your Orders | 15 Google
memory: 2.1 GB across 2 tabs · this computer: 3.2 GB free of 16.0 GB
warning: The browser holds a lot of memory. Close the tabs you no longer need (penguin browser close <tab-id>).
```

### scan

```text
tab 12 · Your Orders · https://www.amazon.com/your-orders/orders
tabs: *12 Your Orders | 15 Google
---
<simplified HTML, or text with --text>
… 37 more interactive elements below the viewport, 4 above: scroll to them, or scan --full
```

The first line names the tab, the second lists every tab with the active one starred, and the page follows the rule. Simplifying drops hidden, floating and covered elements, keeps a short list of attributes and shortens long `src` and `href` values. A closed menu or dialog is kept as one element marked `hidden`, its text naming its first items.

- **Element refs.** Every interactive element (links, buttons, fields, controls) and every landmark (navigation, forms, dialogs, menus, frames) is marked with a short ref, `<button>[@12]Search</button>` or `[@13]<input …>`; with `--text` a field's ref leads its marker, `[@13] [INPUT #q …]`. `click`, `type`, `wait` and `scan --within` take a ref wherever they take a selector. A ref keeps naming its element across scans for as long as the element is on the page, however the page re-renders around it, and is never given to another element. Once the element is gone, or the page has navigated, the ref fails with `ref_stale`: scan again.
- **Scope.** By default `scan` reads the viewport: what lies wholly above or below it is left out, and a last line counts the interactive elements there. `--full` reads the whole page; a long list is then cut to three items plus `[FAKE ELEMENT] N more items hidden, selector: "…"`, whose selector reaches the rest from `exec` (the viewport's lists are cut only when the viewport is over its budget). `--within <@ref|selector>` reads one element and everything in it.
- **Budget.** The body stops at `--max-chars`: 12,000 characters by default for the viewport, 35,000 with `--full` or `--within`; `--text` gets a third of it, as GenericAgent's `web_scan` does.

### exec

The script runs in the page the way GenericAgent's `web_execute_js` runs it: its value is its explicit `return`, or else its last expression, and top-level `await` works; the value must survive JSON. An explicit `return` on its own last line means the same in every script. The script comes from exactly one place: the argument, `--file`, or stdin. Stdin is read when the argument is `-`, or when there is no argument and stdin is not a terminal, as with a heredoc (`penguin browser exec <<'EOF'`), which needs no escaping. An implicit stdin that stays silent for a second counts as no script.

```text
status: success   tab: 12
return: {"added":true}
diff: 14 elements changed
  <the most significant change, indented>
transients: "Added to cart"
new tabs: 16 https://www.amazon.com/cart
note: No visible change on the page.
```

- A line appears only when it has something to say, except `return:`, which `exec` always prints: `return: undefined` usually means a missing `return`. `page: reloaded` joins the status line when the page navigated during the call.
- A string return value prints as-is, and one spanning lines prints as an indented block; any other value prints as compact JSON. The value is cut at 8,000 characters with `[truncated — use --save]`.
- `--save <file>` writes the whole value to the file, a string as-is and anything else as indented JSON, and prints only its first 170 characters and `[saved to <absolute path>]`.
- `transients:` lists text that appeared during the call and may be gone again, such as a toast. `new tabs:` lists tabs the page opened.
- `--no-monitor` skips the change tracking, so no `diff:` or `transients:`; it is faster for scripts that only read.
- The change is measured once the page has gone quiet: loaded, 250 ms without a DOM change and no navigation under way, waiting at most 3 seconds. A page that reacts at once is measured at once; content that is still loading after that is waited for with `wait`.
- A dialog the page opens during the call is answered, so the page does not block: an alert is accepted, and a confirm, a prompt or a leave-page dialog is dismissed unless `--accept-dialogs` is given (a prompt then gets its default text). Each prints a line after the status, `dialog: confirm "Delete this item?" → dismissed (rerun with --accept-dialogs to accept)`. `click` and `type` do the same. Outside these calls the browser shows dialogs to the user as usual.
- `--timeout` bounds the script: `30s`, `2m` or bare seconds, 15 seconds by default.
- A script that throws prints `status: failed` and an `error:` line, and the command exits 1.

### click and type

- A selector reaches into open shadow roots and same-origin iframes; `--index` picks the match, counting from 0.
- `click <selector>` makes sure the match can be clicked before pressing: it scrolls it into view with mouse-wheel steps (or with `scrollIntoView` when it is more than three screens away or the wheel does not get there), waits until it is visible, enabled and has stopped moving, and checks that the element under the point is the match or inside it. The pointer then moves there along a curved path, pauses, and presses and releases, all trusted mouse events. The check is repeated in the pause before the press; an element that moved is followed once. When it cannot press, nothing is sent and the command fails with a code that says why (see [Errors](#errors)); a click is never sent twice. `click --at <x>,<y>` presses whatever is at a point of the viewport, in CSS pixels, without those checks. Either prints `clicked: <tag> "<text>" at <x>,<y>`, naming the element the press landed on, after the status line, then the same lines as `exec`.
- `type <text>` types into the focused element, or into `--selector` after focusing it and selecting its content. Text of up to 64 characters that a US keyboard can type goes key by key, with trusted key events 35–110 ms apart; longer text, and text in other scripts or with emoji, is inserted at once, followed by `input` and `change` events. The field is then read back: when it holds something other than the text (the page reformatted or cut it), a `field: holds "…", not exactly what was typed` line follows (without the value for a password field), and when it holds what it held before, the result is `status: failed` and `--submit` presses nothing. `--submit` presses Enter afterwards.

### wait

- `wait <selector>` waits until the match (`--index`) is visible, `wait --text <text>` until the text shows on the page, and `wait --gone <selector>` until no visible element matches. The page checks on every DOM change, and a navigation meanwhile is waited out. `--timeout` takes `30s`, `2m` or bare seconds, 10 seconds by default and at most 2 minutes.
- It prints `waited: <tag> "<text>" after <n>s`. Running out of time prints `status: failed` and an `error:` line such as `.results did not appear within 10s.`, and exits 1.

### screenshot and cdp

- `screenshot` writes a PNG to `-o`, by default `screenshot-<time>.png` in the working directory, and prints `screenshot: <path> (<width>x<height>, <size> KB)`. `--full-page` captures the whole page instead of the viewport. With `--json` it prints the response, `{mime, data}` with the image in base64, and writes a file only when `-o` is given.
- `cdp` sends one Chrome DevTools Protocol command to the tab and prints its result as compact JSON, cut at 8,000 characters (the whole result with `--json`). It reaches what page JavaScript cannot: a file input's files (`DOM.setFileInputFiles`), a cross-origin frame (`Page.createIsolatedWorld`), a closed shadow root. It stays within the tab: the `Target` domain is refused (`cdp_refused`), and so is `Input.setIgnoreInputEvents`, which the server sets around the agent's input; and `Page.navigate` goes only to a web page or `about:blank` (`invalid_url`). In the user's Chrome more is refused, since the browser's cookies and stores are the user's own: the `Browser`, `Storage`, `Fetch`, `Security`, `Extensions` and `Tethering` domains, the `Network` methods that read or change cookies, clear the cache, intercept requests or fetch a resource with the user's credentials (`Network.loadNetworkResource`), `DOM.setFileInputFiles`, a drag that drops files (`Input.dispatchDragEvent` with `data.files`) and `Page.setDownloadBehavior`.

### resize

- A tab fits the Browser panel until it is given a size, so the page's width follows the user's layout. `resize <w>x<h>` gives it a fixed page size, 200 to 4096 CSS pixels each: the page is really laid out at that size, and the panel shows it scaled down to fit. In the user's Chrome, the tab moves into a Chrome window of its own sized to it; when Chrome cannot give that size, the size is emulated while the agent acts. `--scale <n>` sets the device pixel ratio, 1 to 4, so a screenshot is `<w> × <n>` pixels wide.
- The command answers once the page reports the size and prints `size: 1200x660 · 2x pixels · fixed`, so a screenshot right after is at it. `resize --fit` returns the tab to the panel's size, and `resize` alone prints the size the page reports. The size stays with the tab across navigations and is not kept when the server restarts.

### import

`import` and `history` belong to the built-in browser. Asked of the user's Chrome, they fail with `not_supported`.

- `--list` lists the browser profiles on this machine: the source id, the browser, the profile's name, and whether it holds cookies and history.
- `--from` takes a source id from that list, or a browser (`chrome`, `edge`, `brave`, `arc`, `vivaldi`, `opera`, `chromium` or `firefox`) for its `Default` profile, or its only one. `chrome-extension`, listed while the user's Chrome is connected, imports cookies through it after the user allows it in Chrome.
- `--cookies` and `--history` choose what to import; neither means both.
- `--domain` keeps only the cookies of a site and its subdomains. Repeat it, or separate sites with commas.

The result names the source, then prints `cookies: <n> imported, <n> skipped, <n> failed (<n> found)`, a `skipped:` line giving each reason a cookie was skipped with its count, `history: <n> imported (<n> found)`, and a `warning:` line for anything else to know. Platform details, such as the macOS Keychain prompt and Chrome's app-bound cookies on Windows, are in [Import from your browser](/builtin-browser#import-from-your-browser).

### history

`history` searches the titles and URLs of the built-in browser's history, imported pages included, without regard to case. It lists the most visited pages first, the most recent first among equals, 20 unless `-n` says otherwise, one per line: `4 visits · 2026-09-23 14:03 · Your Orders · https://…`.

### Errors

An error is one line on stderr, `error: <code>: <message>`, and the command exits 1. The server's codes are:

- `browser_unavailable`: the browser cannot be driven. With a reason, the message is the one the `note:` of `status` gives. Without one, it is the server's, such as the user having paused the extension in Chrome.
- `no_tab` (no tab is open), `no_such_tab`, `tab_crashed` (the tab's page crashed: close it and open the page in a new tab), `too_many_tabs` (the browser holds 20 tabs).
- `tab_released`: the user took the tab back in their Chrome. Do not retry it; open a new tab.
- `target_covered`: another element is on top of the one to click, and the message names it (`div.cookie-banner "We use cookies"`); nothing was pressed. `target_missing` (nothing matches the selector), `target_hidden`, `target_disabled`, `target_unstable` (it kept moving), `target_not_editable` (`type` into something that takes no text) and `invalid_selector` say why `click`, `type` or `wait` did nothing.
- `user_in_control`: the user took control of the browser during the agent's turn. Do not retry: say what the user should do there, and wait until they hand control back.
- `keyboard_focus_failed`: the built-in browser could not give the tab keyboard focus in the app window, so nothing was typed. `type` reports it as a failed result with this message; a raw `cdp` keyboard command answers with the code. Retry once.
- `cdp_refused`: a raw command outside what the backend allows (see [screenshot and cdp](#screenshot-and-cdp)).
- `not_supported`: import or history asked of the user's Chrome; the message says to have the user sign in in the Penguin tab in Chrome instead.
- `import_declined`: the user did not allow, in Chrome, an import through the extension. `extension_outdated`: their extension is too old for it.
- `script_error`, `timeout`, `invalid_url`, `source_not_found` and `import_failed`.

The CLI adds `invalid_argument` for a command typed wrong, `io_error` for a file it cannot read or write, and `request_failed` when the server cannot be reached.

## penguin storage

What the data root holds, and its cleanup: [Settings › Storage & backup](/settings#storage) in the shell, a thin client over the server's `/api/me/storage` routes. The caller sees what the page shows them: a member the Projects they can open, an admin the whole data root. The preinstalled `storage` plugin carries the command with the page.

```bash
penguin storage [--refresh]                                  # the space used, by category, Project, agent and (admin) server entry
penguin storage clean [--older-than <days>] [--all] [--yes]  # review what can be removed now; --yes removes it
```

- The server measures in the background. The command waits for a measurement under way to end, so it never prints an empty disk. `--refresh` measures again first.
- `clean` is a dry run unless `--yes`. It prints the review the page shows and marks with `x` what a removal would take: what the page ticks to begin with (scratchpads of deleted chats, orphaned temporary workspaces, server caches), or with `--all` every item, the scratchpads of idle chats and the agents' tool environments included. `--older-than` is the idle age, 1–3650 days, 7 by default.
- With `--yes` each item is checked again as it is removed, as on the page, and the last line says how many went, how much space they freed, and how many were skipped because they were in use or gone. A removal takes a person's sign-in: the local API token an agent's shell holds is refused with `human_required`, so sign in with [`penguin auth login`](#penguin-auth-login) first, or clean up on the page.
- `--json` prints the response as one line of JSON (with `clean`'s dry run, the review plus `chosen`, the ids `--yes` would remove), and `--server` works as everywhere. When no Project on the server runs the plugin's module, both fail with `storage_unavailable`.

## penguin backup

[Settings › Storage & backup](/settings#backup) in the shell, a thin client over the server's `/api/admin/backup` routes: an admin's, and a person's. The preinstalled `backup` plugin carries the command with the page.

```bash
penguin backup projects|plugins|agent-state|traces|all [--out <folder or file>]  # download one part's backup, or all four in one file
penguin backup restore <part>|all <file> [--replace] [--yes]                     # print what a restore would do; --yes restores
```

- A backup is saved under the server's name for it (`PenguinHarness-<part>-<date>-<time>.tar.gz`) in the current folder, or in `--out`'s folder, or as `--out`'s file, readable by you alone. The command reads it back once saved: it prints the counts, and the Agents left out because their package exceeds the caps or cannot be read. A file that does not read back whole is removed, with `backup_incomplete`.
- No backup holds accounts and sign-ins, API keys and vault values, messaging bots, files attached to conversations, Workspace folders or usage history. A backup file holds conversations: keep it as private as they are.
- `restore` reads the whole file first, and refuses one that is not a backup, is damaged or cut short, was made by a newer format, or lacks the part. It prints who made the backup and when, one line per part, and the skipped items by name with why, then stops: it is a dry run unless `--yes`. `restore all` restores every part the file holds; a part's name restores that part of any file that holds it.
- What is already here is kept unless `--replace`: a Project's models and settings are then replaced, keeping the API keys entered here, and an Agent's State is replaced after a snapshot. Restored conversations go to Archived chats, scheduled tasks arrive switched off, and the last lines say what is left to do: keys to enter, vault values, tasks to turn on. Ctrl-C stops after the item under way; what was restored stays, and running the restore again skips it. A failure or a stop exits 1.
- Both take a person's sign-in: the local API token is refused with `human_required`, so sign in with [`penguin auth login`](#penguin-auth-login) first. `--server` works as everywhere; a server that runs no backup module fails with `backup_unavailable`.

## Approval modes (--approve)

| Mode | Behavior |
| --- | --- |
| `allow-all` | Approves every tool call automatically (the default, unless the Project's [new chat defaults](/configuration#new-chat-defaults) set another) |
| `deny-all` | Rejects every tool call automatically |
| `read-only` | Approves read-only tools automatically and asks about the rest |
| `always-ask` | Asks about every tool call |

Before an approval prompt, the terminal prints the whole call: every argument under its name, a text of several lines with line numbers, and a mark such as `<ESC>` or `<U+202E>` for each character you would not see. Next to the prompt it says when a path leads outside the Workspace, and when the call gives an argument more than once: only the last value counts. When the call is longer than the window, the last line before the prompt says how many lines it has.

At an approval prompt, `y` or `yes` approves the call and `n` or `no` denies it; `是`, `批准`, `否`, `不`, `拒绝` and `不批准` work too, in either language. A bare Enter approves. In the first 0.7 seconds, before you can have read the prompt, nothing approves: a yes then runs nothing and the prompt asks again, while a no counts. Any other answer, a paste of several lines included, runs nothing: the prompt says so and asks again, and from then on a bare Enter is no answer. What you typed before the prompt appeared is not its answer. In `penguin chat`, a message you were typing comes back once you have answered. Until then a bare Enter answers nothing, and what you type on without a pause goes to the message. When the input is a pipe or a file, each line answers one prompt and only a clear yes approves; when the input ends, the call is denied.

A question goes away when it is answered on another surface or its run is stopped, and the terminal says which. The next question then shows as `[y/n]` after a short pause: keys typed for the old one count for nothing, and only `y` or `yes` approves. When a Task ends while a subagent it left in the background waits for an answer, the terminal says that the question stays open; answer it in the Web App.

## penguin config

Manages a Project's model configuration, its groups' connections, per-agent vault environment variables and the UI language. Every subcommand except `lang` takes `--project-id <id>` (default: the default Project) and `--root <dir>`.

### model add

Adds or updates a model entry. Without `--model-id`, it sets a group's connection instead: the API key, base URL and protocol that the group's models without a value of their own use, stored once in `[providers.<group>]` (see [Group connections](/configuration#group-connections)).

```bash
penguin config model add --provider deepseek --model-id deepseek-v4-pro --api-key sk-... --set-default
penguin config model add --provider tokendance --api-key td-...
penguin config model add --provider vllm --base-url http://10.0.0.5:8000/v1 --clear-api-key
```

| Option | Description | Default |
| --- | --- | --- |
| `--model-id <id>` | The upstream model id. Omit it to set the group's connection. | — |
| `--provider <group>` | The provider group the entry belongs to, or whose connection to set: a built-in group id or a group of your own. Required. | — |
| `--api-key <key>` / `--clear-api-key` | Sets or removes an API key, stored inline in the Project's hidden `.project_config.toml`: the model's own with `--model-id`, else the group key. | The group key |
| `--base-url <url>` / `--clear-base-url` | Sets or removes a base URL: the model's own, else the group's. | See below |
| `--client-type <type>` / `--clear-client-type` | Sets or removes an MMSP client type, such as `openai-chat`: the model's own, else the group's. | See below |
| `--context-window <n>` | Context window size, in tokens. | — |
| `--max-tokens <n>` | Maximum output tokens for this model, a positive integer. When set, it overrides the agent's `model.max_tokens`. Rarely needed: each request is already clamped to the model's own output limit and to what its context window has left. | The agent's `model.max_tokens` |
| `--vision` / `--no-vision` | Marks image input as supported or unsupported. | Keeps the current value |
| `--fast-mode` / `--no-fast-mode` | Turns fast mode (faster output at premium pricing) on or off. | Off; omitting both keeps the current value |
| `--price-cache-read <n>` | Cache-read price, in USD per million tokens. | — |
| `--price-cache-write <n>` | Cache-write price, in USD per million tokens. | — |
| `--price-output <n>` | Output price, in USD per million tokens. | — |
| `--set-default` | Also sets the entry as the Project's default model. | — |

- The CLI never derives `--provider` from the model id. Gateways resell vendor models under their upstream ids, so a guessed group could write the credential onto another vendor's endpoint. Use `custom` for any endpoint outside the built-in groups.
- A new entry stores `--client-type`, `--base-url` and `--api-key` only when you pass them. Left out, each follows the group, and with no group value the client's default; the built-in catalog is not read. A new Project's file already holds the gateways' endpoints and protocols, Penguin Go's relay URL, and `vllm`'s `openai-chat-vllm-adapter` and local base URL `http://127.0.0.1:8000/v1`, on their groups. A `custom` or user-defined entry whose group sets no protocol gets `openai-chat`. Updating an existing entry changes these fields only when you pass the flags; a `--clear-*` flag removes the entry's own value, after which it follows the group.
- Re-adding a removed preset this way stores only what you pass; **Add new models** on the Models page brings it back with its catalog protocol and endpoint.
- Only `custom`, `vllm`, `openrouter`, `tokendance`, `siliconflow`, `atlascloud`, `runcrate` and user-defined groups take models added by hand. In every other built-in group a new entry must be one of that group's catalog rows; anything else is refused with "cannot be added", as the Models page and its API refuse it. Entries a group already holds update as usual.
- `penguin-go`'s protocol is fixed to `mmsp`, as on the Models page and its API: any other `--client-type` is refused, unless it is the value the entry or group already stores, and so is `--clear-client-type` on the group.
- Turning on `--fast-mode` for a model whose MMSP client rejects the parameter still writes the entry, but prints a warning on stderr.
- In both forms, a field you do not name is left as it is, each set/clear pair is exclusive, and an empty value is refused: remove a value with its `--clear-*` flag.

Without `--model-id`:

- The flags that describe one model — `--context-window`, `--max-tokens`, `--vision`, `--fast-mode`, the `--price-*` flags and `--set-default` — are refused, and nothing is written. So is a call that names no connection field.
- Any group but `penguin-go` takes a protocol: a model's own `client_type` wins over its group's, so the OpenCode Go models keep theirs.
- The group key reaches only the models that go to the group's endpoint: those with no base URL of their own, or one on the group's origin (scheme, host and port).
- The command reports how many of the group's models a changed field passes by, because they set their own value or the key does not reach them, and notes a user-defined group that has no models yet.

### model default / model vision / model list / model remove

```bash
penguin config model default --model-id <id> --provider <group>
penguin config model vision --model-id <id> --provider <group>
penguin config model list
penguin config model remove --model-id <id> --provider <group>
penguin config model remove --provider <group>
```

- `model default` sets the Project's default model, and `model vision` sets the vision model. Both require `--model-id` and `--provider`, and the pair must already be in the model list.
- `model list` prints the groups' connections first: each `[providers.<group>]` with its `base_url`, `client_type` and key (masked), `-` where the group stores none. The configured models follow, the default marked with `*`. Their `client_type`, `api_key` (masked) and `base_url` columns show what each model is used with, read from the file alone: a value taken from the group is marked `(provider)`, a key read from an environment variable `(env)`, and an unmarked value is the model's own.
- `model remove` deletes a model entry together with the credential stored inline on it. It matches the `--model-id` and `--provider` pair exactly, so the same upstream id under another group is left alone, and exits non-zero when the pair is not in the config. If the removed entry was the default model or the vision model, that setting is cleared, because a setting that names a model no longer configured would make the next session fail outright. Removing the last model of a user-defined group also removes that group's connection.
- `model remove` without `--model-id` removes the group's connection, the whole `[providers.<group>]` table, key included, and keeps the group's models: those without a value of their own then use the client's defaults. It exits non-zero when the group stores no connection.

### vault

A per-agent store of environment variables, written to `agent_state/.vault.toml`. The values are injected only into the environments of tool subprocesses, never into the model context.

```bash
penguin config vault set --key GITHUB_TOKEN --value ghp_xxx
penguin config vault list
penguin config vault remove --key GITHUB_TOKEN
```

| Subcommand | Options |
| --- | --- |
| `vault set` | `--key <name>` (required), `--value <value>` (required), `[--agent-id <id>]` |
| `vault list` | `[--agent-id <id>]` |
| `vault remove` | `--key <name>` (required), `[--agent-id <id>]` |

`--agent-id` defaults to `default_agent`.

### lang

```bash
penguin config lang en
```

Sets the CLI's interface language (`en` or `zh`) by writing `PENGUIN_LANG` into your shell's startup file. In an interactive terminal the command then offers to open a new shell so the setting takes effect; otherwise it prints how to apply it. On Windows the command is refused, because there is no POSIX shell startup file to write.

## penguin exec

Runs a plugin's command on the server. A plugin contributes commands the way it contributes anything else: a class whose `contributes["PluginCliCommandsProvider.commands"]` entry is the command's data half — a `key` (the command path, `a.b.c` answering `penguin a b c ARGS`) and a one-line summary in each language — and whose `@Bind(entry.id)` field is its code half. The commands live in the server's tree, so the CLI lists them from the server (`GET /api/cli/commands`) and asks the server to run one (`POST /api/cli/commands/run`); running a plugin's code is an admin operation unless the command is a member command (below), and the CLI's local API token carries it, as for `penguin plugin install`.

```bash
penguin exec <id> [args...]
penguin exec <package>:<id> [args...]
```

The first word that names none of the CLI's own commands is looked up among the plugins before the CLI reports an unknown command: the server's listing of plugin commands is matched against it, one package answering runs, and the run's output and exit code are the caller's own. A server that is not running is left alone — the lookup asks only a server that already runs, and one that answers nothing leaves the command line to the CLI's own parse.

Two or more plugins answering the same words is ambiguous: the report lists one copyable `penguin exec <package>:<id> …` line per candidate (the original argv shell-quoted) and exits with code 2, nothing runs.

`penguin exec <id>` names the command directly by its dotted id — `sandbox.wsl.restart`, two segments or more — resolved exactly against the listing: no prefix, suffix or short-form matching. Every option after the id, `--help` included, belongs to the plugin command. When two plugins contribute the same id, the full npm package names it: `penguin exec <package>:<id>`, scope included. `penguin exec ls [package]` lists the ids the plugins contribute, summaries beside them. A server that is not running is started, as for any command that needs one.

```bash
penguin exec sandbox.wsl.restart --prod
penguin exec @penguinharness/sandbox-wsl:sandbox.wsl.restart   # when ids collide
```

A command a plugin marks `access: "member"` runs for any member of the Project, not only the administrator. A run names its caller's Project and Session: inside an Agent's shell, its `PENGUIN_PROJECT_ID` and `PENGUIN_SESSION_ID`; outside one, `default_project` for such a command. A command can also declare the options that name local files: the CLI reads the file each `read` option names, relative to the current directory, and sends it with the run, and an unreadable file stops the run before anything is sent. The files the command hands back are saved under the directory its `write` option names, or in the current directory, never over an existing file (`name-1.ext` instead), and each saved path is printed on stderr. A command may also run only where the Project has its plugin enabled, and may ask that an agent's call run for the person whose message the agent's Session is working on rather than for the administrator the local API token stands for; such a command refuses a call with the token that names no Session (`session_required`) or whose Session has no run a signed-in person started in progress (`driver_unknown`).

## penguin server / penguin web

Two entry points into the same service process. `server` runs it headless. `web` also waits until the service is ready, prints its URL and opens the browser.

```bash
penguin server [--port <port>] [--host <host>]
penguin web [--port <port>] [--host <host>] [--no-open]
```

| Option | Description | Default |
| --- | --- | --- |
| `--port <port>` | Listen port. | `7364` |
| `--host <host>` | Listen host. | `127.0.0.1` |
| `--no-open` | `web` only: does not open the browser. | — |

Port and host are resolved in this order: the command-line option, then the `PORT` / `HOST` environment variables (including those from `.env`), then the defaults.

If a server already uses this data root, neither command starts another service process. When the CLI can reach that server, `penguin server` prints its URL and exits with code 1. `penguin web` prints the same URL and opens it unless you pass `--no-open`. If the CLI cannot reach the server, both commands report that the data root is in use and exit with code 1.

Both commands run the service as a child process and stay in front of it as its supervisor. Ctrl+C in the terminal reaches the service, and the command exits with the service's exit code. When the service asks to be restarted, as the Web App's **Restart and update** does after `penguin update` has replaced the install, the supervisor starts it again on the new release and prints a line saying so. A development run through `tsx` cannot be relaunched by plain Node, so it runs the service in-process instead, and the Web App then tells the admin to restart by hand.

```bash
penguin web
```

### penguin server status

Prints the server state of this data root and the machine's own id, as one line of JSON. It answers whether or not a server is running, because it reads the data root rather than asking a live process.

```bash
penguin server status [--root <dir>]
# {"running":true,"port":7364,"pid":41233,"machineId":"LNrJdHAZJ91G58i0"}
```

`running` is true only when the recorded pid is alive and its port accepts a connection, so a recycled pid does not look like a live server. `port` and `pid` are `null` when no server is running. `machineId` is `null` until a server has started on this machine at least once: the id is minted on first boot and never changes afterwards. The data root comes from `--root` or `PENGUIN_HOME` as usual.

The **Machines** page runs this command over ssh to ask a machine what it is doing, which is why the output is JSON rather than prose.

### penguin server reset-admin-password

An offline rescue for a forgotten Web admin password. Run it with the server stopped; it refuses while a server is running on the data root.

```bash
penguin server reset-admin-password
```

The built-in `admin` returns to the unclaimed state: its password becomes a random one nobody has seen, and all of its sessions are revoked. Start the server again and open the first-login link it prints to set a new password; nothing needs to be written down in between. The admin resets other accounts under **Users** in **Settings › Account & users**, and this command only touches `admin`. The data root comes from `PENGUIN_HOME` as usual.

### penguin server stop

Stops the server on this data root and reports the outcome as one line of JSON.

```bash
penguin server stop [--root <dir>]
# {"ok":true,"pid":41233}
```

The command sends `SIGTERM` and waits up to 15 seconds for the server to let go of the data root. It never sends `SIGKILL`: the server holds a database and may be finishing a task, and destroying that on a timeout is not a caller's decision to make. A root with no server running answers `{"ok":true}`, because nothing serving the root is the outcome the caller asked for.

When the server cannot be stopped, the command prints `{"ok":false,"pid":…,"detail":"…"}` and exits 1. That happens when the signal cannot be delivered, when the server still holds the data root 15 seconds after `SIGTERM`, and on Windows, where a graceful stop cannot be signalled; stop the server from its own console there.

The **Machines** page runs this command over ssh when it restarts a machine. It is a command rather than a request to the server because the machine that needs stopping is usually the one whose platform is out of date, and a platform route exists only once the machine already runs the build that has it.

## penguin version

Reports which build is running. The version number alone cannot answer that, because every build made from a checkout between two releases also calls itself `0.2.3`, so a release and a source build identify themselves differently.

```bash
penguin version          # v0.2.3            (a release)
penguin version          # v0.2.3-14-g9e8f7d6-dirty   (built from a checkout)
penguin version --json   # the full build info
```

| Option | Description | Default |
| --- | --- | --- |
| `--json` | Prints the full version report instead of one line: `{version, describe, channel, buildDate, commit, branch, dirty, runtime, harness}`. | — |
| `--root <dir>` | The data root whose HMR store is reported as `harness`. Only used with `--json`. | `PENGUIN_HOME`, else `~/.penguin/data` |

The bare form prints one line. For a source build, that line is the output of `git describe --tags --dirty`: `v0.2.3-14-g9e8f7d6-dirty` means fourteen commits after `v0.2.3`, at commit `9e8f7d6`, with uncommitted changes. `-v, --version` prints the same line.

`describe` names the nearest reachable git tag, which is not always `v` followed by `version`. Release preparation bumps `version` in its own commit and creates the tag afterwards, so a build from that window reports `v0.2.3-14-g9e8f7d6` while `version` already reads `0.2.4`. Read `version` for the release number and `describe` for the position in history.

The JSON is the same record that `GET /api/version` returns, so a bug report can collect it from either side of the HTTP boundary. In it:

- `channel` is `release` or `source`.
- `buildDate` and `commit` are stamped into the build by the release workflow, and are null for a source build.
- `branch` and `dirty` describe a source build's git position, and are null for a release, where they do not apply: the release workflow stamps its constants into the tree before building.

### harness: what was hot-pushed here

`harness` describes the data root's HMR store: the harness code a hot update committed, which a restart resumes. It is null when nothing was ever pushed to that root.

```json
"harness": {
  "source": { "repo": "…/penguin-harness", "revision": "v0.2.3-7-gabc1234-dirty" },
  "pushedAt": "2026-08-20T10:15:00.000Z",
  "bundles": { "platform": "store/platform/…", "cli": "store/cli/…", "web": "store/web/…" }
}
```

This is the one thing the version line cannot report. A pushed bundle lands outside any checkout, so it can only identify itself by the version it was compiled from. `source.revision`, recorded by the pusher and written the same way as `describe`, is the only field that names the revision behind it. `bundles` holds the content-addressed pointers of the committed artifacts, which identify the pushed code itself whatever the pusher claimed about it.

`harness` describes the store, not the running process. `penguin` runs the packaged CLI while `penguin-hmr` runs the store's, so a non-null `harness` does not mean the command that printed it is the pushed code. `source` is null for a version pushed by a client that recorded no provenance, including anything pushed before provenance was recorded at all.

An installed `penguin` never runs git: it reads constants stamped into the build. A release gets them from the release workflow. Every other build gets its git position inlined by the bundler that produced it, so an artifact still identifies itself after it leaves its checkout: a hot-pushed bundle under `<root>/hmr/store/` reports the revision it was built at, even on a machine with no checkout and no git installed. Asking git at run time is only the fallback for an unbundled `tsx` run, and even then it asks about its own checkout, so `penguin version` run inside an unrelated repository reports the harness's revision, not that repository's.

## penguin auth

Signs in to a running PenguinHarness server from the terminal. There are two ways in, and the right one depends on where you are.

```bash
penguin auth login                      # password, against the server on this data root
penguin auth login --server https://penguin.example --user-id alice
penguin auth status
penguin auth logout
penguin auth token                      # no password: minted from this data root
```

Every `auth` subcommand takes `--root <dir>` to pick the data root; see [Global conventions](#global-conventions).

### penguin auth login

`login` takes a password and asks a running server for a session, exactly as the browser's login page does. The target defaults to the server running on this data root, read from its lock file, so signing in to your own server needs no URL.

When run interactively, `login` asks for the account first and then the password, and the password prompt names the account, so you never type one account's password for another. If you supply the password non-interactively (`--password` or `PENGUIN_PASSWORD`), neither question is asked, because a script cannot answer them.

| Option | Description | Default |
| --- | --- | --- |
| `--server <url>` | The server to sign in to. | The server running on this data root |
| `--user-id <id>` | The account. Asked for when omitted; a bare Enter means `admin`. | `admin` |
| `--password <pw>` | The password. Also read from `PENGUIN_PASSWORD`; otherwise prompted for without echo. | — |
| `--print` | Also prints the session token to stdout, for piping. | — |

> [!WARNING]
> Prefer `PENGUIN_PASSWORD` or the prompt over `--password`: anyone on the machine can read a command line through `ps`.

### penguin auth token

`token` takes no password at all. It writes a session row straight into the data root's `web.db`, and what authorizes it is that you can read and write that root, which already holds every credential the token could reach. That makes `token` the tool of the **data root owner**: on a multi-user deployment the root belongs to the OS account that runs the server, and everyone else signs in with `auth login`. It fails when no server has ever run on the data root, since there is no `web.db` to write to yet. If a server is still starting there, with its port answering but its accounts not yet created, `token` waits up to 20 seconds for them instead of failing. Use it where there is no password to give:

- A machine whose admin password someone set by hand.
- A script that must not hold a password.
- A controller reaching a managed machine over ssh.

| Option | Description | Default |
| --- | --- | --- |
| `--user-id <id>` | The account. | `admin` |
| `--ttl-seconds <n>` | The session's lifetime in seconds: a positive integer, capped at 30 days. | `3600` |
| `--mark` | Prints a fixed marker line before the token, for a caller that parses the token out of a shell whose login profile may print a banner. | — |

### penguin auth status / penguin auth logout

The session is stored in `<root>/cli-session.json` with mode 0600. `login` writes it, and so does `token` when a server is running on the data root. `status` reads it. Outside a Session, the other commands send it to a server on this machine only to repeat a request the server refused to the local API token with `human_required`; see [Server connection](#server-connection). `logout` revokes the session and deletes the file: it tells the server first, so the session ends on the server rather than merely being forgotten locally. If the server cannot be reached, `logout` says so and deletes the local file anyway.

## penguin update

Upgrades this install in place, using the mechanism it was installed with. The command detects the install kind from the real path of the running CLI and never guesses.

```bash
penguin update --check     # report versions only
penguin update             # upgrade to the latest release, after confirming
```

| Option | Description | Default |
| --- | --- | --- |
| `--check` | Only reports the installed and latest versions, and changes nothing. Exits 0 either way. | — |
| `--release <tag>` | Targets a specific release instead of the latest (`v0.1.2` or `0.1.2`). Older tags are allowed and reported as a downgrade. | The latest release |
| `-y, --yes` | Skips the confirmation prompt. | — |

The flag is `--release`, not `--version`, because `-v, --version` is the CLI's own version flag and would take precedence.

| Install kind | How it upgrades |
| --- | --- |
| Tarball (`install.sh`, default `~/.penguin`) | Re-runs the official installer, keeping the install directory and whether the package bundles a Node runtime |
| Global npm, pnpm, yarn or bun install | Runs that package manager's global install of `@prismshadow/penguin-cli@<target>`. If the manager cannot be identified, prints the command instead of guessing |
| Source checkout | Refused: update it with `git pull` and a rebuild |
| The desktop app's bundled CLI | Refused: it is replaced when the app updates, so check for updates from the app menu |
| Unrecognized layout | Refused: reinstall with the official installer, or upgrade with the package manager you used |

Without `-y`, the command prints exactly what it will do (the mechanism, the target version and the install directory) and asks for confirmation. When stdin is not a terminal, it requires `--yes` instead of waiting on a prompt nobody can answer. **The data root is never touched**: an upgrade replaces only `bin`, `lib`, `web` and `node`. On Windows neither upgrade path runs in place. The installer is a POSIX shell script, and a global install cannot be driven from here because Node does not execute an `npm` or `pnpm` `.cmd` shim without a shell, so the command prints the exact command for you to run yourself.

Release discovery and downloads follow `PENGUIN_DOWNLOAD_SOURCE=auto|oss|github`, the same policy as the stable installer entry point:

- `auto`, the default, reads the OSS `latest.json`, prefers that immutable release, and falls back to the matching GitHub tag. The package itself then comes from whichever source the installer's speed probe picks.
- `oss` and `github` are strict: the command uses only that source.
- `--release <tag>` skips latest-version discovery but still follows the selected source policy.
- An explicit HTTPS `PENGUIN_DOWNLOAD_BASE_URL` takes precedence over everything for the installer and package downloads, and `PENGUIN_DOWNLOAD_FALLBACK_BASE_URL` optionally adds a fallback for the package.

See also: [Configuration Reference](/configuration), [Models & Providers](/models).
