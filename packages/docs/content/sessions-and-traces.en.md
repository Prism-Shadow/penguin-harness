---
title: Sessions & Traces
description: The six-level run model, the data layout on disk, how the append-only Trace is written, and how a Session is recovered from it.
---

All PenguinHarness runtime data lives on the local file system. Configuration is editable files, and history is an append-only **Trace**. This page defines each level of the run model and the layout on disk, then explains how the Trace serves as history, recovery source and statistics source at once.

## Run model

The run model has six levels: Project → Agent → Workspace → Session → Task → Request.

| Concept | Definition |
| --- | --- |
| Project | Top-level unit that organizes agents; owns the model and credential configuration; in a multi-user Web deployment, users and Projects are many-to-many |
| Agent | The executing subject; has exactly one Agent State (a persistent directory); one agent can serve many Workspaces |
| Workspace | The working directory of one run — the only file scope the model sees; an explicit `workspaceDir` must already exist; when none is given, a temporary Workspace `workspaces/tmp-<8hex>` is created |
| Session | A continuous conversation under one (Agent, Workspace); the Workspace is locked at Session creation, and the model chosen then can be switched inside the Session (see [In-session model switch](#in-session-model-switch)); ids look like `session-YYYY-MM-DD-HH-mm-ss-<8hex>` |
| Task | One execution goal started by one Prompt; consists of one or more consecutive Requests |
| Request | One LLM API call: context and tool definitions in, streamed output out |

For how the levels work together, see [Architecture](/architecture). For how Requests advance within a Task, see [The Agent Loop](/agent-loop).

## Data layout

The data root is the `PENGUIN_HOME` environment variable, `~/.penguin/data` by default. Its top level holds the server's own files and folders (`web.db`, `server.lock`, `bin/`, `logs/`, `plugins/`, `machines/`, `app/`, `run/`, …); every Project is a folder of `projects/`. The layout is defined in one place, `packages/core/src/state/paths.ts`:

```text
<root>/projects/<project>/
├── .project_config.toml          # Project-level models & credentials (hidden file, 0600)
└── agents/
    ├── system_agent/             # the system Agent, host of the App Center's system apps
    └── <agent>/
        ├── agent_state/              # system_config.yaml, AGENTS.md, .vault.toml,
        │                             # tools/, skills/, hooks/, schedule/
        │   ├── memory/               # Memory: user/ plus one directory per Workspace,
        │   │                         # each with its own MEMORY.md index
        │   └── workbenches/          # one folder per workbench: source, ui/, state.json
        ├── agent_state.git/          # bare git repository the server writes: workbench versions
        ├── workbench-builds/         # what each workbench's compiled output was made from, written by the server
        ├── app/                      # workbench folders beside the Agent State: data/<workbench>/
        │                             # (exported with the workbench's data) and cache/<workbench>/;
        │                             # data/benchmark/ holds the Self-Evolution Workbench's
        │                             # Benchmarks, one directory per Benchmark
        ├── traces/
        │   └── <yyyy-mm-dd>/<sessionId>_<index>.jsonl  # 001..999, 1000, ...
        ├── scratchpad/               # temp files, one subdirectory per Session id (e.g. pasted images)
        ├── shared_env/               # shared interpreter/tool environments (virtualenvs, pipx,
        │                             # caches) the Agent creates on demand — a system prompt
        │                             # convention, not a path the code creates, so tooling is
        │                             # installed once for any task; project dependencies stay
        │                             # in the project
        ├── workspaces/               # temporary Workspaces (tmp-<8hex>)
        └── snapshots/                # Agent State version snapshots
```

Workbench runtime files — Unix sockets, pipes, locks — sit apart at `<root>/run/<project>/<agent>/<workbench>/`, each level a 10-character hash of its id, so that a socket path stays under the 103 bytes a Unix socket path holds. They are never exported and go with their workbench, agent or Project. A workbench installed from a plugin may also keep files shared by every copy of that app: on this server at `<root>/app/{data,cache}/<plugin>/<workbench>/` (its state under `<root>/run/server/`), and for this OS user on this computer at `~/.penguin/machine/` (or `PENGUIN_MACHINE_HOME`). Neither is exported or removed with a workbench.

A data root from before November 2026 kept its Projects at the top level (`<root>/<project>/`) and its Benchmarks in `<project>/benchmarks/`. The first start of a newer version moves them, before it serves anything, and leaves a link at each old place, so a path recorded before the move — in a Trace, or in an open conversation — still reaches the same files. The links stay until 1.0. The Benchmarks, which that move put in the system Agent's `app/data/benchmark/`, now belong to the default agent's Self-Evolution Workbench: the first start of a release that has it moves them into `agents/default_agent/app/data/benchmark/` and leaves a link there too (see [After an upgrade](/self-evolution-workbench#after-an-upgrade)). A Project named `projects` stops the move: the server does not start, and its message says how to rename that Project with the previous version.

For the fields of each config file, see the [Configuration Reference](/configuration).

## Trace design

A Trace is an append-only JSON Lines file. Each line is one AMSP record; see [AMSP Records](/amsp-records). History is only ever appended, never modified in place.

- One Trace file corresponds to one complete model context. When compaction produces a new context segment, the writer rotates to a new file with an incrementing index: `_002`, `_003`, …
- Recorded: `session_meta`, complete `model_msg`, and all `event_msg`.
- Not recorded:
  - Streaming `partial_*` fragments. The producer appends the complete message once the segment ends.
  - Nested messages tagged with `origin`. A subagent's messages go to the child Session's own Trace. The parent Trace keeps a single `subagent` pointer event at the spawn site, recording the child Session id.
- `request_begin` and `request_end(status)` come in pairs and delimit one Request. Replay uses `request_end.status === "completed"` as the commit criterion for that turn. `request_begin` also records the thinking level the Request went out at (`thinking_level`), which is how the Trace view finds where the level changed; replay does not read it.
- `task_begin` and `task_end` come in pairs and delimit one Task: one prompt's run plus the `hook` records of its stop hooks; each goal round is a Task of its own, while a manual compaction and a model switch are none. The Session writes them itself:
  - `task_begin` comes before everything the Task writes, its input included, so a Task opens with it. The Session's first file still starts with `session_meta`.
  - Task records never open a file. When a Task ends on a completed compaction, its `task_end`, and the next Task's `task_begin`, are appended behind the `compaction_end` in the old file; the next context's first message opens the new one. A Task with a compaction in its middle therefore ends in a later file than it began.
  - A `task_begin` with no `task_end` before the next `task_begin` or the end of the Trace is a Task that never reached its end: the process exited (a Task that fails inside a running process still closes, with an `abort` and `task_end`). While the Session runs, the last one is the Task in progress.
  - Traces written before these records have none. Readers derive the boundaries for them from the user's prompts, as before, and Traces are never rewritten.
- The main Session's `session_meta` is also streamed, once, when it is written, and never sent again. That happens at three moments:
  - a new Session's first message writes it at the head of the first file, before that Task's `task_begin`;
  - the context a compaction opens writes it when the new file opens, just before the first record written after the compaction. When the compaction ended the previous Task, that is after the next Task's `task_begin` and before its input, since Task records never open a file;
  - the context a model switch opens writes it the same way, when its file opens with the next message: after the next Task's `task_begin` and before its input. The switch itself streams a `session_update` naming the target as its last record (see [In-session model switch](#in-session-model-switch)).

  A reader that needs it later reads the Session, or the whole history, which carries every file's `session_meta`. See [AMSP](/amsp).
- Appends are serialized inside the writer. Records from concurrent producers (the model stream, parallel tool executions) land strictly one after another, each as a single uninterrupted line. A multi-megabyte record, such as a base64 image Data URL, can never be torn apart by a concurrent append. File rotation never splits a record.
- Each record is appended with a single `write(2)`, not `fs.appendFile`, which splits payloads larger than 512 KiB into several underlying writes. An abnormal process exit can therefore at most truncate the last record; it can never tear one apart in the middle.
- Before Session resumption continues an existing file, the writer probes the file tail. If a previous crash left a torn line (no trailing newline), the next record is preceded by a newline, so the torn line never swallows the records appended after it.
- A record the disk refuses (disk full, no permission) is not dropped. The writer keeps it in memory, without a limit on how much, with its place in the file, and goes on: every later record is tried in its turn, so what fits is on disk at once. One record goes first: the `session_meta` a file begins with. While the disk refuses that one, the records behind it are held as well, because a file without it cannot be continued. An `event_msg` with the payload type `record_unsaved`, about 100 bytes, goes ahead of it in the place of each missing one, so that the position of a record never changes. With less than 64 KB free it is left out, and the later records move up when the missing one comes in. Every three seconds the writer tries to bring the missing records in. Nothing written after them: they are appended. Otherwise the file is copied with the records in their places, instead of the `record_unsaved` events, and the copy replaces it, so a reader never sees a wrong order. A copy that failed is made again after five times as long as it took, 15 seconds at the most. Both leave 4 MB free on the disk for the records that follow. Until everything is written, the Session stays loaded, the conversation says that part of it isn't saved and why, and closing the page asks first. What the server still holds when it ends is lost, and so it is when an update's new version can't take over the running Sessions and stops them. A last attempt runs in both cases. The `record_unsaved` event then stays, as it does in a fork made before the record was written, and the conversation shows a line there saying that a part is missing. Deleting the Session or its Agent drops what is still held.

See `packages/core/src/trace/writer.ts` for the implementation.

### Head of a Trace

An illustrative Trace head follows, one record per line. Note the order:

- The Task's `task_begin` comes first, after the file's `session_meta`.
- The user's input is written before the `request_begin` it is sent with.
- What the [user-prompt hooks](/agent-loop#user-prompt-hooks) answer follows the user's input directly: a harness-stamped user text per context, or a `hook` event for a hook that failed.
- On the first run, the toolset follows the input as a `tool_list_ready` event, after an `mcp_connect_begin` / `mcp_connect_end` pair when MCP servers are configured. `session_meta` does not carry the tool definitions.

```jsonl
{"timestamp":"2026-07-18T03:10:22.531Z","type":"session_meta","payload":{"session_id":"session-2026-07-18-11-10-22-3f8a1c2d","provider":"deepseek","model_id":"deepseek-v4-pro","model_context_window":1000000,"system_prompt":"…","agent_state":"/home/u/.penguin/data/default_project/agents/default_agent/agent_state","workspace":"/home/u/work"}}
{"timestamp":"…","type":"event_msg","payload":{"type":"task_begin"}}
{"timestamp":"…","type":"model_msg","payload":{"type":"text","role":"user","text":"Create hello.txt"}}
{"timestamp":"…","type":"event_msg","payload":{"type":"tool_list_ready","tools":[…]}}
{"timestamp":"…","type":"event_msg","payload":{"type":"request_begin","thinking_level":"medium"}}
{"timestamp":"…","type":"model_msg","payload":{"type":"tool_call","role":"assistant","name":"exec_command","arguments":"{\"cmd\":\"printf hi > hello.txt\"}","tool_call_id":"call_0"}}
{"timestamp":"…","type":"event_msg","payload":{"type":"approval_decision","decision":"allow","tool_call_id":"call_0"}}
{"timestamp":"…","type":"event_msg","payload":{"type":"token_usage","session":{…},"request":{…}}}
{"timestamp":"…","type":"event_msg","payload":{"type":"request_end","status":"completed"}}
{"timestamp":"…","type":"model_msg","payload":{"type":"tool_call_output","role":"user","output":"[no output]","tool_call_id":"call_0","status":"completed"}}
```

### Truncated tool output

When tool output exceeds `maxOutputLength`, the Trace records what the model, the Web App and the CLI see: the bounded head, the truncation marker and the absolute Session recovery path. It does not store a second copy of the archived text.

The path exposes the host's data-root layout. It stays valid across Tasks and Session resume, because the unredacted recovery file lives in that Session's scratchpad, and deleting the Session removes the scratchpad and the recovery file together. Replaying the Trace therefore restores both what the model saw and a usable pointer for later follow-up.

## Session recovery

The Trace is the single source of truth for recovery. There is no separate session database to keep in sync. `resumeSession` works as follows:

1. Locate the highest-index Trace file of the Session. A file without a record of its own is passed over: the process that created it ended before the first one was written. So is a file without its `session_meta`, which an earlier version could leave behind on a full disk: what the file holds is still shown, and the conversation goes on from before it.
2. Read the runtime configuration from its `session_meta`:
   - the Workspace, which is immutable for the lifetime of the Session, and the model that context runs on (or, when the file ends with a model switch's `session_update` that no request followed, the model that record names: the switch completed and its file has not opened yet);
   - the system prompt that the context opened with.
3. Replay the committed history into a fresh LLM context.
4. Reconstruct the carry-over (undelivered tool outputs, interruption markers) and the turn and Token counters.
5. Continue appending to the same Trace file.

> [!NOTE]
> The thinking level is not part of `session_meta`. It resolves again from the Session's pin, else the agent config, else the Project default.

### Requirements and guarantees

Recovery requires that the Workspace still exists and the model is still configured in the Project.

Recovery guarantees structural legality:

- Only committed turns are replayed, with `tool_call` / `tool_call_output` pairing intact.
- Incomplete model output (thinking, text) is allowed to be lost.

### Damaged files

- A truncated last line left by an abnormal process exit is tolerated and ignored.
- A malformed line in the middle of a file, for example in a file damaged before the writer serialized appends, is skipped with a diagnostic on stderr. Every parseable record is kept.

See `packages/core/src/trace/resume.ts`.

### After a completed compaction

If the latest Trace file ends with a completed compaction, that context is closed as a whole. Resume starts from an empty context. Task records after the `compaction_end` do not count: a restart between the end of one Task and the first message of the next still finds the summary there.

In summarize mode, the `[context_summary]` is reconstructed and prepended to the first input after resume. Older Traces using the earlier angle-bracket `<summary>` form are still understood.

The empty context is opened like any context a compaction opens. It is assembled whole from the current Agent State (prompt, toolset, vault and run settings), not from the closed file's recorded prompt. See [Compaction](/agent-loop).

An open context behaves differently: it keeps the prompt its file recorded. Its tools, Environment and vault can only come from the current Agent State, because the Trace records no executable configuration.

## In-session model switch

The model picker in an active conversation's toolbar switches the model inside the same Session. A switch is a context rotation:

1. The context is compacted on the current model, always in summarize mode, even when the agent's `compaction.mode` is `discard`: the summary is what reaches the new model. The request is an ordinary compaction request — the current model, system prompt, toolset and parameters, plus one user turn — so it extends the prefix the provider has cached, and nothing about the target model reaches it.
2. The next context opens on the target model. The switch appends a `session_update` naming the target to the current Trace file and streams it as its last record; it opens no file. The next context's file opens with the next message, as after any compaction: the next Task's `task_begin` goes to the old file, then the new file opens headed by the target's `session_meta`, the connect pair (if any) and `tool_list_ready`, then the summary, before the input. That `session_meta` streams when it is written, behind the `task_begin`. Neither consecutive switches nor a switch with no message after it leave a file behind.

The compaction is an ordinary `manual` one: nothing on the `compaction_begin` / `compaction_end` pair names a model. A context with no completed turn has nothing to summarize, so the switch sends no request and records no pair. One that was just compacted hands its held summary to the next context. One whose first request failed or was stopped gets nothing appended but the `session_update`: the summary it opened with, if any, is written again at the head of the next file when that opens, and of its other pending input only the text rides on, in memory. A switch carries no image to the new context.

When the summary cannot be had, the switch hands the history over by its Trace path instead, the way `/model` does. That happens when the compaction ends any way other than completed or stopped (the provider is down, a timeout or network error, a rate limit the retries did not outlast, a rejected credential, a context too long to summarize), and when the current model is unavailable: removed from the Project configuration, or without a credential. An unavailable model is sent nothing. The next context then opens on the target with a user message that is one `[model_switch_from]` block, in the summary's place: it names this Session, the absolute path of the Trace file of the context it left (the path on the machine the Session runs on), the Workspace and the previous model pair, and tells the model to read that file, and the conversation's earlier files, when it needs the history. It is written and carried the way a summary is: it streams right after the `session_update` and is written at the head of the next file when that opens. The file it names is left as it was. Of the pending input only the text rides on.

The Session keeps its model only when you stop the compaction. The target must be in the Project configuration and constructible (credentials in place), or the switch is refused before any request. A Session that never ran has no context to compact: it switches directly and writes nothing. A Session whose model became unavailable while the server was down can still be switched: the server resumes it for the switch alone.

A Session restarted after a switch and before the next message resumes from the file it left: a `session_update` with no `request_begin` after it closes that file's context, and the next context opens on the model the record names (the last one, after several switches). It opens with the summary; with the `[model_switch_from]` block, generated again, when the current model was unavailable; with the hand-off note rebuilt from the file when the switch's own compaction got no summary (see [When no summary can be had](/agent-loop#when-no-summary-can-be-had)), the one difference from the live switch, which opened with the block; or, for a context that never answered, with the text it opened with and the text that got no answer. A switch that dies before its `session_update` is written is lost, the summary is not: the Session resumes on the model it was on, with the summary pending. Once the next file has opened, including one an older release opened at the switch, its summary is still known as the one that context opened with: another switch before its first turn completes writes it on to the next file, restart or not.

For how to use the picker, see [Switch the model](/chat#switch-the-model).

## New conversation on another model (/model)

In the Web App, the `/model` command opens a new Session that continues the conversation on another model and leaves this one as it is. It works the way the `/agent` handoff does:

1. Picking a model stages it in the composer.
2. Sending creates a new Session under the same agent through the ordinary session-creation API. The new Session uses the chosen model and the source session's Workspace, so files stay reachable.
3. The first message opens with a `[model_switch_from]` source block, followed by whatever the user typed. The block records the source session id, the absolute path of its latest Trace file, the Workspace, and the previous model pair.

The history is not injected into the new context. Some models require thinking payloads and `fidelity` byte-for-byte when history is replayed, and that cannot cross models. Instead, the model reads the source Trace file itself (JSONL, one message envelope per line) when it needs the earlier context; see [Field fidelity](#field-fidelity). The source session and its Trace are untouched. For how to use the command, see [Switch the model](/chat#switch-the-model).

## Field fidelity

Each content message carries an opaque provider `fidelity` payload: thinking signatures, phase labels, encrypted reasoning, and similar data. The Trace preserves this payload verbatim and sends it back verbatim.

- Some models require it byte-for-byte on history replay.
- Any rewriting would break compatibility.

This is one reason the Trace stores raw records rather than a post-processed format.

## Observability

Every approval decision, abort, compaction, and Token usage lands in the Trace as an event:

| Occurrence | Event |
| --- | --- |
| Approval decision | `approval_decision` |
| Abort | `abort` |
| Compaction | `compaction_begin` / `compaction_end` |
| Token usage | `token_usage` |

The Web App's Trace views and the usage and cost statistics are all derived from this data. There is no second source of truth.

Both are priced by the same rule: the Project's current rates for the model, at the tier each request's own timestamp fell in. A Trace file's per-turn costs therefore add up to what the conversation header and the Cost Center show for the same requests. See [Conversations](/chat) and the [Cost Center](/usage).

The approval mechanism itself is covered in [Tools & Approval](/tools).

### Moving Trace files across deployments

- **Export:** in a conversation's Trace panel, **Export** downloads the selected file verbatim as JSONL.
- **Import:** in [Settings › Storage & backup](/settings#import-a-trace), **Import a conversation** adds a file to the Project and agent you choose, as a new conversation. Files can be up to 14 MB.

An import whose session id already exists anywhere in this installation is rejected, so an imported file always becomes index 001 of a new Session.
