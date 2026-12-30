# Exploration Mode

- **Date:** 2026-12-27
- **Type:** feature
- **Scope:** `plugins`, `core`, `web`
- **PR:** [#2563](https://github.com/Prism-Shadow/penguin-harness/pull/2563)

[中文版](2026-12-27-exploration-mode.zh.md)

Added **Exploration Mode** (`/explore`), a [conversation mode](2026-12-27-conversation-modes.md) preinstalled on the Default Agent. After the conversation was compacted, or after every so many messages when the user sets a number, a background agent looks back over it, notes the user's habits and checks on the web whether what the task relies on has changed.

- What a look found appears as one line in the conversation, and the Agent gets the note with its sources behind the user's next message, once, also when the next look has started by then. A look that finds nothing says nothing.
- Habits go to the Agent's Memory (`memory/user/habits.md`), each with the messages it was seen in: two of the user's, or one that states a rule. Secrets, health, politics, religion and money are left out.
- It looks up versions in npm, PyPI, crates.io, endoflife.date and GitHub and reads release notes and documentation at their source. It searches the web only where the Project has a web search model. A search or a name that names the user, the Workspace or its repository, or repeats what the user wrote, is not sent.
- The harness holds the background agent to that one command and to files in the folder of the look and the Agent's hooks folder. It refuses every other tool call.
- The background agent may change a hook or how often it looks back. Such a change is an ordinary tool call under the approval mode of the conversation: on allow-all it is made without asking, on always-ask and read-only the user is asked, on deny-all it is refused. A line in the conversation says what was changed and opens the Agent's hooks.
- One look at a time per Agent, at most ten minutes and 300,000 new tokens, and none while a self-evolution run is under way.

Hook packages got new answers for a `stop` hook: `max_seconds` and `max_tokens` limit the background agent it starts, `only` holds that agent to one command and some folders, and `notice` and `hooks_changed` in `output` are each shown to the user as one line.

A tool call that waits for approval in a background agent started by a hook now shows in the conversation, with **Allow** and **Deny**. Before, the page marked that something waited and had no place to answer it.
