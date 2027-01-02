# Exploration Mode

- **Date:** 2026-12-27
- **Type:** feature
- **Scope:** `plugins`, `core`, `web`
- **PR:** [#2563](https://github.com/Prism-Shadow/penguin-harness/pull/2563)

[中文版](2026-12-27-exploration-mode.zh.md)

Added **Exploration Mode** (`/explore`), a [conversation mode](2026-12-27-conversation-modes.md) preinstalled on the Default Agent. After the conversation was compacted, or after every so many messages when the user sets a number, two background agents look: one in the user's other projects and in their Claude Code and Codex conversations on this machine, the other on the web.

- What a look found appears as one line in the conversation, and the Agent gets the note with its sources behind the user's next message, once, also when the next look has started by then. A look that finds nothing says nothing.
- **On the web**: it checks whether what the task relies on has changed, and notes the user's habits.
- **On this machine**: it finds how the user did the same thing before, a rule they gave another agent, or a decision already taken, and names the file and the day. It looks once after the first message too. It reads source and text files of projects below the home folder, the conversations and notes of Claude Code and Codex, and `CLAUDE.md` and `AGENTS.md`. Hidden files, credential files, browser data, mail and databases stay closed, and a line that looks like a secret is taken out before the model sees it. A secret in plain words that nothing marks as one is not recognized.
- It looks on the machine only when the server has a single account and that person started the run. While the mode is on, a line under its switch says what is read there and that it goes to the model in use; a plugin gives such a line with `composerNotice` and `composerNoticeZh` in its card.
- The two are kept apart. The one on the machine has no way to the web. The one on the web reads what the user wrote and never the Agent's answers, which may repeat what lies on the machine. It is also told the public packages in the manifest of the Workspace with their versions, so that it looks up what the project uses; scoped packages, and all packages where the project has a registry of its own, are left out.
- A habit is kept after two of the user's messages, or one that states a rule, in the language the user writes in. Each is a memory of its own, and its line in the index says for which requests it holds, what to do, and for which requests it does not hold, so every new conversation starts with it. A line in the conversation says what was remembered and opens the Agent's Memory, where it can be changed or deleted. Secrets, health, politics, religion and money are left out.
- It looks up versions in npm, PyPI, crates.io, endoflife.date and GitHub and reads release notes and documentation at their source. It searches the web only where the Project has a web search model. A search or a name that names the user, the Workspace or its repository, or repeats what the user wrote, is not sent.
- The harness holds each background agent to one command and to files in the folder of its look; the one on the web also has the Agent's hooks folder. It refuses every other tool call. On Windows the command works in Git Bash and in PowerShell.
- The one on the web may change a hook or how often it looks back. Such a change is an ordinary tool call under the approval mode of the conversation: on allow-all it is made without asking, on always-ask and read-only the user is asked, on deny-all it is refused. A line in the conversation says what was changed and opens the Agent's hooks.
- One look of each kind at a time, at most ten minutes and 300,000 new tokens.

Hook packages got new answers for a `stop` hook: `max_seconds` and `max_tokens` limit the background agent it starts, `only` holds that agent to one command and some folders, and `notice`, `remembered` and `hooks_changed` in `output` are each shown to the user as one line. A `stop` hook is told the shell commands run in (`shell`). Every hook is told `own_machine: true` when this machine's files belong to the person the run is for.

A tool call that waits for approval in a background agent started by a hook now shows in the conversation, with **Allow** and **Deny**. Before, the page marked that something waited and had no place to answer it.
