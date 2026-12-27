# Exploration Mode, and the user's consent to hook changes

- **Date:** 2026-12-27
- **Type:** feature
- **Scope:** `plugins`, `core`, `server`, `web`, `ui`
- **PR:** [#2563](https://github.com/Prism-Shadow/penguin-harness/pull/2563)

[中文版](2026-12-27-exploration-mode.zh.md)

Added **Exploration Mode** (`/explore`), a [conversation mode](2026-12-27-conversation-modes.md) preinstalled on the Default Agent. After the conversation was compacted, or after every so many messages when the user sets a number, a background agent looks back over it, notes the user's habits and searches the web for what would help with the task. It may propose a change to the Agent's hooks, which runs only once the user agreed to it.

- What a look found appears as one line in the conversation, and the Agent gets the note with its sources behind the user's next message. A look that finds nothing says nothing.
- Habits go to the Agent's Memory (`memory/user/habits.md`), each with the messages it was seen in: two of the user's, or one that states a rule. Secrets, health, politics, religion and money are left out.
- A search goes to the Project's web search model, or without one to Stack Exchange, GitHub, Hacker News, Wikipedia and Crossref. One that names the user, the Workspace or its repository, or repeats what the user wrote, is not sent.
- One look at a time per Agent, at most ten minutes and 300,000 new tokens, and none while a self-evolution run is under way.

An Agent that carries Exploration Mode, or one whose user turned on **Ask me before a hook changes** (Agent settings → Plugins → Hooks), runs only the hook versions its user agreed to.

- A change written to the hooks folder by an agent or a script does not run. It waits as a proposal, shown with when it runs, what its code can do and every changed file in full, and the version agreed to before keeps running.
- Accept, decline, undo and a changed setting take the user's own sign-in. The API token agents hold is refused, and so are sessions and accounts made with it. A decision counts for the content that was shown and for no other.
- What the user installs, imports or uninstalls in the app needs no second click. The same through the token, `penguin plugin install` included, waits for them.
- This is no sandbox. A Workbench the agent wrote can get round it, because its server code runs inside the server and its page acts with the user's sign-in. So can a program that runs outside a sandbox under the account the server runs as. An agent can also stop all of its own hooks with `hooks.enabled: false`, which starts no other code.

Hook packages got three new things: `max_seconds` and `max_tokens` limit the background agent a stop hook starts, `notice` in a stop hook's `output` is shown to the user as one line, and `settings` in the package declares numbers the user can change.
