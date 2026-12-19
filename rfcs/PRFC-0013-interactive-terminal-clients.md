# PRFC-0013 Interactive Terminal Clients

[中文版](PRFC-0013-interactive-terminal-clients.zh.md)

- Feature Name: `interactive-terminal-clients`
- Start Date: 2026-12-14
- Category: Harness / Agent
- Related: [PRFC-0015](./PRFC-0015-agent-state.md) "Agent State", [PRFC-0018](./PRFC-0018-amsp.md) "AMSP and Agent API", [PRFC-0022](./PRFC-0022-rfc-invariant.md) "RFC Invariant", [PRFC-0024](./PRFC-0024-cli-modules.md) "CLI Modules"

## Summary
[summary]: #summary

This RFC defines the shared design contract for PenguinHarness's **interactive terminal clients**: the existing line-oriented readline REPL and a native terminal user interface (TUI). Both clients are interchangeable views over one server-owned Session, Task, and Trace; neither embeds an agent loop or maintains a parallel session store. The contract establishes deferred Session creation, attach cutoff and gap reporting, detach-versus-abort separation, server lock arbitration of start/steer/follow-up, approval focus with draft preservation, derived presentation over closed AMSP records, and [PRFC-0024](./PRFC-0024-cli-modules.md#invariants) extension ownership.

## Motivation
[motivation]: #motivation

The existing readline REPL (`penguin chat`) appends to the terminal's primary scrollback buffer, fitting linear review, minimal or `dumb` terminals, pipes, and native drag selection, while struggling when dense tool output, mid-run drafting, and nested subagents share one cursor. A native TUI addresses those interactive needs with a managed viewport, persistent multi-line editing during streaming, foldable blocks, and an isolated approval focus layer, without retiring readline for scrollback-native and minimal-terminal workflows.

Because a PenguinHarness Session can span terminals, SSH disconnects, and the Web App concurrently, introducing a native TUI without a shared contract invites divergent state machines and predictable failures: empty ghost Sessions left on exit, missing or duplicate transcript lines on attach, dropped connections killing running work, client-side submit races, approvals erasing unsent drafts, and terminal styling leaking into AMSP records.

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

An **interactive terminal client** is a long-lived terminal face for a person's conversation (`source: user`), distinct from one-shot CLI commands (`penguin run`, `penguin session input`, `penguin session log`). PenguinHarness provides two peer shapes, readline and native TUI, entered manually through explicit build-fixed CLI entries under [PRFC-0024](./PRFC-0024-cli-modules.md#guide-level-explanation) so `penguin chat` preserves its line-oriented and piped behavior. Because the server owns the Session, Task, and Trace, a user can start in readline, detach while a Task runs, approve a tool call in the Web App, and attach to the same Session in the native TUI with no conversion.

Opening a new interactive client enters a **pre-Session draft** that resolves defaults (inheriting unspecified values from a calling harness Session when present) and checks model readiness without writing to the server; exiting before the first message creates no Session, and starting over detaches into a fresh draft. While a Task runs, typing steers or queues follow-ups without client-side state guessing, asynchronous approvals take focus without disturbing the draft, leaving detaches while server work continues, and explicit interruption aborts.

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### Server authority and deferred creation

The server solely owns Session identity, Workspace binding, active model pair, thinking level, approval mode, sandbox ceiling, Task execution, Trace persistence, and live queues (pending approvals, steering, and follow-ups). Interactive clients create ordinary `source: user` conversations (recording CLI provenance separately) and follow any run on the Session regardless of which surface started it, surviving compatible server hot updates ([PRFC-0015](./PRFC-0015-agent-state.md#guide-level-explanation)) and re-attaching if an unrun model switch replaces the Session id. Before the first message, the client performs only read-only checks, keeps adjustments local to the pre-Session draft, and refuses operations requiring an existing conversation. The Session materializes on the first message: a definitive client or configuration refusal deletes an unrun empty Session and restores the draft and unsent text, whereas an ambiguous transport or server failure keeps the Session so retry does not create a duplicate. `/clear` detaches without aborting and opens a fresh pre-Session draft inheriting the prior Session's settings.

### Attach cutoff and resync

Attaching to an existing Session (idle, running, or compacting) follows **subscribe-then-read**: open the live stream and await its initial state snapshot and any pending approvals, then read history in the server's run-cut form. The server trims Trace strictly before the active run and returns the active run's bounded folded snapshot (disclosing any evicted count) together with an epoch-scoped cutoff cursor. The client renders trimmed history plus the active run and skips live transcript and status frames through that cursor within the same channel epoch, while never suppressing non-status control events such as pending approvals; a new epoch passes through immediately. On reconnect, the server replays missed frames when its bounded buffer covers the window; when eviction or an epoch change triggers a resync signal, the client indicates the gap to the user rather than implying continuity. Re-running a full attach on resync is optional and not required by the protocol.

### Detach, interrupt, and submission arbitration

Client lifetime and Task lifetime remain decoupled. Detaching (`/exit`, `/quit`, EOF, terminal hangup, or a TUI detach action) closes only the client subscription and restores any enabled terminal modes, leaving active server work running and resumable. Aborting requires explicit cancellation intent and stops only the active main-Session run (denying its pending approvals while leaving independently executing background subagents to their own lifecycle); interrupting during an approval prompt denies only that approval and never aborts the Task. Non-TTY or minimal terminals degrade cleanly without emitting broken control sequences. All conversational submissions are arbitrated atomically under the server's per-Session lock: idle starts a Task, running injects steering between turns (or honors explicit queue / interrupt-and-send modes where offered), and compacting or settling appends to a bounded follow-up queue. Undelivered steering is surfaced by the server rather than silently dropped, and non-steerable controls (such as `/goal`, compaction, or model switching) never downgrade into steering text.

### Approval focus and draft preservation

Tool approvals (including nested subagent calls tagged with `origin`) arrive asynchronously on one shared keyboard stream. Entering an approval prompt isolates focus while preserving the active draft (text, cursor, and multi-line paste) and restores editing once the prompt clears. Concurrent approvals serialize on the terminal so each decision binds to its exact tool call, and converge silently without disturbing the draft when another surface or an abort resolves the approval first. Explicit denial via an approval key or prompt interrupt rejects only that tool call; by contrast, a TUI EOF, terminal hangup, or detach never synthesizes an approval answer and leaves the decision open for the server or other clients, while the existing readline client retains its existing EOF behavior.

### Derived presentation and extension ownership

AMSP records remain closed ([PRFC-0018](./PRFC-0018-amsp.md#mapping)): no record types, payload fields, or enum values are added for terminal styling, layout, folding, or TUI chrome. Clients derive previews, diffs, collapsing, Task outcomes, token/context summaries, subagent views (from `origin`), and `a2ui` fallbacks or terminal controls locally from existing AMSP records and Session control events, keeping display toggles, scroll position, and theme choices client-private. Command and extension ownership follows [PRFC-0024](./PRFC-0024-cli-modules.md#invariants): interactive entries register as build-fixed CLI commands, neither client loads plugin code into the terminal process at runtime, server-installed plugin commands execute via the server's command API, and agent extensions (Skills, hook packages such as `/goal`, prompt-hook modes, and MCP tools) are fetched as data from and executed on the server.

## Invariants
[invariants]: #invariants

### One server-owned Session across clients

> Whether an [interactive terminal client](./PRFC-0013-interactive-terminal-clients.md#guide-level-explanation) runs as a line-oriented REPL or a native TUI, the Session, its Tasks, and its Trace remain solely server-owned, with no parallel session store or embedded agent loop.

Readline, the native TUI, and the Web App are peer views over one conversation. Embedding an in-process loop or private store breaks cross-surface resume, shared approvals, and hot-update survival ([PRFC-0015](./PRFC-0015-agent-state.md#guide-level-explanation)).

### Attach splits history and live stream at the server cutoff

> Whatever state a Session is in on attach, subscribing before reading and applying the server's [attach cutoff](./PRFC-0013-interactive-terminal-clients.md#attach-cutoff-and-resync) delivers each record across the join boundary at most once and never silently drops records.

Because streaming fragments (`partial_*`) never enter Trace while complete records do, only the server's run-cut snapshot and epoch-scoped cursor separate history from live delivery cleanly; evicted entries and reconnect resync gaps are indicated explicitly rather than hidden.

### Detaching never aborts, and aborting is explicit

> However an interactive terminal client exits or loses its terminal, [detaching](./PRFC-0013-interactive-terminal-clients.md#detach-interrupt-and-submission-arbitration) leaves active server Tasks running, and only an explicit interrupt request aborts a Task.

Closing a window or dropping SSH does not express cancellation intent. Violating this turns interactive sessions into ephemeral streams and kills long-running work users expected to resume or finish in another client.

### The server arbitrates submission under the Session lock

> Whatever state transition a Session is undergoing when an interactive terminal client submits input, the server decides atomically under the [per-Session lock](./PRFC-0013-interactive-terminal-clients.md#detach-interrupt-and-submission-arbitration) whether it starts a Task, steers the active Task, or queues as a follow-up.

A client's cached view of Session status always trails the server. Letting clients choose endpoints locally across idle, running, and compacting transitions turns state boundaries into races that drop messages or split client behavior.

### Approvals preserve the unsent draft

> Whenever an asynchronous tool approval arrives while a user is composing input, [approval handling](./PRFC-0013-interactive-terminal-clients.md#approval-focus-and-draft-preservation) isolates focus without disturbing the unsent draft and restores editing once the prompt clears.

A terminal multiplexes text composition and approval answers onto one keyboard stream. Breaking this wipes in-progress steering or pasted context whenever an approval-gated tool fires.

### Presentation derives from existing AMSP records

> However rich a terminal client's layout, folding, or inspection chrome becomes, [derived presentation](./PRFC-0013-interactive-terminal-clients.md#derived-presentation-and-extension-ownership) projects only existing [AMSP records](./PRFC-0018-amsp.md#mapping) and Session control events, adding no fields, record kinds, or enum values for styling.

Keeping AMSP closed protects Trace storage, the Web App, and external readers from carrying one terminal renderer's presentation state permanently.

## Drawbacks
[drawbacks]: #drawbacks

Maintaining two interactive faces doubles terminal rendering and cross-platform compatibility testing (wide CJK characters, resize, paste, and signals), and keeping clients thin adds a server dependency and HTTP/SSE round trips even for local chat. Bounded server run logs can evict early entries on unusually long mid-run attaches, closed AMSP records push preview and diff derivation onto clients, viewport-managed TUIs trade away native terminal scrollback and drag selection, and deferred Session creation postpones write-time policy or workspace errors until the first message.

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

- **Retire readline or embed a local agent runtime**: retiring readline breaks scrollback-native, piped, and `dumb`-terminal workflows; embedding a loop breaks detach-without-abort, multi-surface continuity, and [PRFC-0015](./PRFC-0015-agent-state.md#guide-level-explanation) hot updates.
- **Build interactive clients on the external Agent API ([PRFC-0018](./PRFC-0018-amsp.md#guide-level-explanation))**: the Agent API intentionally aborts on disconnect, rejects busy Sessions without steering or follow-up queues, and isolates API Sessions from human conversations.
- **Reconcile history and live streams on the client**: `partial_*` fragments never enter Trace and new runs can start while history is read, making client-side deduplication fragile.
- **Add styling fields to AMSP, load plugins in the CLI, or leave the contract unspecified**: styling metadata burdens every AMSP reader permanently, runtime plugin loading violates [PRFC-0024](./PRFC-0024-cli-modules.md#the-cli-never-loads-plugin-code-at-runtime), and skipping a shared contract invites readline and native TUI to diverge.

## Prior art
[prior-art]: #prior-art

- **tmux and GNU screen**: decouple client attachment from server-side session lifetime so terminals detach without stopping work, multiple clients share one live session, and terminal modes restore on exit.
- **Pi**: keeps a persistent terminal editor usable while output streams and explicitly separates mid-run **steering** (guidance delivered between turns) from **follow-up** queuing (deferred until the active run completes). PenguinHarness shares that editor and steer-versus-follow-up distinction while arbitrating submissions on the server under the per-Session lock.
- **Interactive coding-agent TUIs (Claude Code, Codex CLI, OpenCode)**: show the ergonomics of viewport-managed interfaces (live editing during streaming, collapsible tool output, inline approval prompts) alongside the scrollback and plain-terminal trade-off that motivates keeping readline as a peer client.
- **LSP and Neovim remote UIs**: separate authoritative backend state from interchangeable frontends without leaking rendering concepts into the core protocol.

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- **Cross-platform TUI validation**: the first native TUI implementation already uses `pi-tui` inline, leaving wide-character (CJK and emoji) measurement, resize behavior, and alternate-screen trade-offs to validate across macOS, Linux, and Windows terminals.
- **Windowed history paging**: whether the native TUI loads a recent window and pages older turns on demand while readline renders full history, or whether both share a bounded tail with expansion.
- **Richer interactive A2UI controls**: the first native TUI implementation renders `a2ui` blocks with a Markdown/text fallback, leaving the scope and ergonomics of keyboard-driven interactive controls derived from the same grammar open.
- **Non-goals**: styling extensions to AMSP, runtime plugin loading in the CLI, altering the external Agent API's disconnect-aborts contract ([PRFC-0018](./PRFC-0018-amsp.md#concurrency-and-interruption)), fixing keybinding tables or color themes, or replacing one-shot CLI commands.

## Future possibilities
[future-possibilities]: #future-possibilities

Building on the initial native TUI (which already uses `pi-tui` inline with a Session picker, text-only steering/follow-up queue recall, and a Markdown/text `a2ui` fallback), future work can share framework-agnostic transcript projection and tool-preview logic across readline and the native TUI, add richer inspection views over existing server seams (`origin`-projected subagent panes, background task views, and attachment-aware queue recall), and introduce terminal attachment staging or keyboard-driven controls derived from existing `a2ui` blocks.

---

## Changes

### v1.0.0

- Initial version.
