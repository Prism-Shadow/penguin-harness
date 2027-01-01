# Conversation Modes

- **Date:** 2026-12-27
- **Type:** feature
- **Scope:** `web`, `server`, `session`, `core`, `cli`
- **PR:** [#2561](https://github.com/Prism-Shadow/penguin-harness/pull/2561)

[中文版](2026-12-27-conversation-modes.zh.md)

Added a **Conversation modes** button beside **+** in the composer. Its menu lists the modes of the conversation's Agent, such as Plan mode, each with a switch and a “?” that says what it does. Which are on belongs to the conversation and is kept on the server, so it is the same after a reload, on another device, in `penguin chat` and for messages sent through the API.

- Every mode is off in a new conversation. While one is on, the button is tinted and a chip above the text names it; × on the chip switches it off.
- A mode the Agent does not have is listed too, with what it does in sight and **Add**: one press installs its plugin on the Agent and switches it on.
- A change made while a Task runs takes effect with the next message, and the menu says so. A message already in the queue keeps the modes it was sent with.
- Plan mode moved here from the **+** menu. A conversation in which it was on before the update has it off now: switch it on again.
- A plugin becomes a mode with `composerMode` on its card, whatever hooks it has. `composerTitle` and `composerDescription` (with `Zh` forms) give the name and the explanation the menu shows.
- `composerExcludes` on a card names the modes it does not go with: turning one on turns the other off, in every client and `penguin chat`, and both “?” say so. `composerStateFile` lets a mode say that its work goes on in the background; the other mode is refused until that work is stopped.
- The focus ring of the controls in the composer's toolbar is no longer cut off, and in a narrow chat the model's name gives way before a control is cut.
- The modes of an archived conversation cannot change until it is unarchived.
- Hook commands of all three points receive `modes`, the names of the modes that are on.
- `PATCH /api/sessions/:id` and Session creation take `modes`, `SessionInfo` returns it, and the event `session_modes` announces a change. `promptHooks` on a Task request stands in for the modes, for that message.
- `/plan` and the other mode commands of `penguin chat` change the same list. `penguin run` takes `--mode <name>`, which can be repeated.
- A fork keeps the modes of its source. Subagents, `penguin run` without `--mode`, and Sessions that a schedule or a hook starts begin with none.

What older data and servers see is in [Backward compatibility](2026-12-27-backward-compatibility.md).
