# PRFC-0013 Interactive Terminal Clients

[中文版](PRFC-0013-interactive-terminal-clients.zh.md)

- Feature Name: `interactive-terminal-clients`
- Start Date: 2026-12-14
- Category: Harness / Agent
- Related: [PRFC-0015](./PRFC-0015-agent-state.md) "Agent State", [PRFC-0018](./PRFC-0018-amsp.md) "AMSP and Agent API", [PRFC-0022](./PRFC-0022-rfc-invariant.md) "RFC Invariant", [PRFC-0024](./PRFC-0024-cli-modules.md) "CLI Modules"

## Summary
[summary]: #summary

PenguinHarness has two interactive terminal clients: the line-oriented readline chat and a full-screen terminal user interface (TUI). Both are views of one Session that the server owns. This RFC defines what they share: when a Session is created, how a client joins a run under way, who decides what a submitted message does, how an approval is answered, and what leaving means.

## Motivation
[motivation]: #motivation

In the readline chat, the message being typed, the streamed output and the question for an approval share one cursor. That works in pipes and simple terminals and keeps the terminal's own scrollback, but a person who writes while the Agent works gets in the way of the output and of the question. A full-screen client separates the three.

A Session can be open in several terminals and in the Web App at the same time. Two terminal clients without a shared contract would drift apart, and the failures are costly: empty Sessions, lines missing or shown twice, runs stopped by a closed window, a typed message that approves a command.

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

An **interactive terminal client** is a long-lived terminal view of a person's conversation (`source: user`). One-shot commands such as `penguin run` are not interactive clients.

`penguin chat` starts the readline client. `penguin chat --tui` starts the TUI with the same options. The TUI is a choice of the person who starts it: nothing switches to it by itself, and it has no command name of its own.

The TUI fills the terminal's alternate screen with four parts: the conversation, which it scrolls itself; an open approval; the message box; and one status line. The message box stays usable while output streams. A person can start a conversation in one client, leave while it runs, approve a call in the Web App and come back in the other client.

A new conversation is a **draft** until its first message. Opening a client and leaving it writes nothing on the server.

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### The server owns the conversation

The server owns the Session, its Tasks, its Trace, its settings and its queues. A client holds a subscription and what it needs to draw. It follows every run of the Session, whoever started it.

The Session is created with the first message. If the server refuses that message for a definite reason, the client deletes the Session, which never ran, and gives the text back. If the outcome is unknown, such as a lost connection, the Session stays, so that sending again creates no second one. `/clear` leaves the Session and opens a new draft with the same settings.

### Joining a run

A client subscribes first and reads the history second. The server cuts the history before the run under way and returns that run's records with a cursor. The client shows the history and the run, and skips the records and states of the stream up to that cursor. Pending approvals are never skipped. If the server no longer holds a part of the run, or of the stream after a reconnect, the client says so.

### Sending, stopping and leaving

Every message is one request, and the server decides under its lock on the Session what it does: start a Task, steer the running one, or wait in the queue. A client never decides that from the state it last saw. A command of the client, such as `/compact`, is never sent as a message.

Leaving closes the subscription and restores the terminal. The run goes on. `/exit`, the end of input and a lost terminal all mean leaving. Only an explicit interrupt stops a run, and while an approval is open the interrupt denies that call and stops nothing else.

The TUI needs a terminal for input and output that understands control sequences. Without one it says so, names `penguin chat`, and ends with a failure code before it contacts the server.

### Answering an approval

Approvals arrive while a person may be typing, so both clients answer them by one rule. An answer is a line of its own: `y` or `n`, then Enter. Any other text is a message to the Agent and leaves the question open. A line begun before the call had been on the screen for half a second is a message too, whatever it says; otherwise the answer to one call, typed twice, would also answer the next. An empty line answers nothing.

Questions are asked one at a time, and an answer belongs to the call on the screen. The question shows the whole call, with control characters spelled out. It never changes the message being written. If the call is decided elsewhere, or its run ends, the question closes without an answer from this client. Leaving gives no answer either.

### What a client shows

A client derives everything it shows from the records of [PRFC-0018](./PRFC-0018-amsp.md#mapping) and the Session's events. Folding, scroll position and colours stay in the client, and no record gains a field for them. Text from a model or a tool reaches the terminal without its control sequences. An exit code is shown only where the harness's closing note on the output names one; otherwise the client claims none.

## Invariants
[invariants]: #invariants

### One server-owned Session across clients

> Whichever [interactive terminal client](./PRFC-0013-interactive-terminal-clients.md#guide-level-explanation) shows a conversation, the Session, its Tasks and its Trace still belong to the server alone.

A client with an Agent loop or a store of its own would break resuming elsewhere, shared approvals and server updates under a running Session ([PRFC-0015](./PRFC-0015-agent-state.md#guide-level-explanation)).

### Joining loses and repeats nothing silently

> Whatever state a Session is in when a client [joins it](./PRFC-0013-interactive-terminal-clients.md#joining-a-run), each record still appears at most once, and a gap is still named.

Streamed fragments never enter the Trace while complete records do, so only the server can tell where the history ends and the run begins.

### Leaving never stops a run

> However a client ends or loses its terminal, [the run still goes on](./PRFC-0013-interactive-terminal-clients.md#sending-stopping-and-leaving), and only an explicit interrupt stops it.

A closed window or a dropped SSH connection says nothing about the work. People leave long runs and expect to find them again.

### The server decides what a message does

> Whatever state a Session changes to while a message is sent, the server still [decides](./PRFC-0013-interactive-terminal-clients.md#sending-stopping-and-leaving) whether it starts, steers or waits.

A client's view of the state is always a little old. A decision made from it would lose messages at the moment a run ends.

### Text typed for a message never approves a call

> Whenever an approval appears, [text begun as a message](./PRFC-0013-interactive-terminal-clients.md#answering-an-approval) still stays a message and is still there afterwards.

Messages and answers come from one keyboard. If this breaks, a key on its way to a message can run a command nobody allowed.

## Drawbacks
[drawbacks]: #drawbacks

Two clients mean two renderers to test, with wide characters, resizing and pasting on three platforms. The TUI gives up the terminal's own scrollback and selection and has to bring its own. An answer takes two keys instead of one. Creating the Session late means that some errors appear only with the first message.

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

- **Only one client.** Without readline, pipes, simple terminals and native scrollback lose their client. Without the TUI, typing and output keep sharing a cursor.
- **An approval panel that takes the focus and answers to single keys.** It takes keys meant for the message, and needs rules for keys it ignores. A line that has to be entered needs only the half second, and it is the rule people know from readline.
- **The external Agent API.** It stops a run when the client disconnects and has no steering ([PRFC-0018](./PRFC-0018-amsp.md#concurrency-and-interruption)).
- **Matching history and stream in the client.** Fragments have no counterpart in the Trace, so the match would be a guess.

## Prior art
[prior-art]: #prior-art

- **tmux** separates the life of a session from the terminals attached to it.
- **Pi** keeps an editor usable while output streams, and tells steering apart from messages that wait. PenguinHarness lets the server choose between them.
- **Claude Code, Codex CLI and OpenCode** show what a full-screen client gains, and that people miss the terminal's own scrollback.

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- Whether a very long history should load in parts.
- Which `a2ui` blocks deserve controls in a terminal. Until then both clients show their text form.
- **Non-goals**: setting up models, signing in, changing settings or showing statistics in the TUI; plugin code in the terminal process ([PRFC-0024](./PRFC-0024-cli-modules.md#invariants)).

## Future possibilities
[future-possibilities]: #future-possibilities

A view of one subagent's own conversation, and answers with a reason, fit this contract without changing it.

---

## Changes

### v1.0.0

- Initial version.
