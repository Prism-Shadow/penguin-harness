# Exploration Mode, and the user's consent to hook changes

- **Date:** 2026-12-27
- **Type:** feature
- **Scope:** `plugins`, `core`, `server`, `web`, `ui`
- **PR:** [#2563](https://github.com/Prism-Shadow/penguin-harness/pull/2563)

[中文版](2026-12-27-exploration-mode.zh.md)

Added **Exploration Mode** (`/explore`), a [conversation mode](2026-12-27-conversation-modes.md) preinstalled on the Default Agent. After the conversation was compacted, or after every so many messages when the user sets a number, a background agent looks back over it, notes the user's habits and checks on the web whether what the task relies on has changed. It may propose a change to the Agent's hooks, which waits for the user's click.

- What a look found appears as one line in the conversation, and the Agent gets the note with its sources behind the user's next message. A look that finds nothing says nothing.
- Habits go to the Agent's Memory (`memory/user/habits.md`), each with the messages it was seen in: two of the user's, or one that states a rule. Secrets, health, politics, religion and money are left out.
- It looks up versions in npm, PyPI, crates.io, endoflife.date and GitHub and reads release notes and documentation at their source. It searches the web only where the Project has a web search model. A search or a name that names the user, the Workspace or its repository, or repeats what the user wrote, is not sent.
- The harness holds the background agent to that one command, to reading in the folder of the look and to writing in one folder there. It refuses every other tool call.
- One look at a time per Agent, at most ten minutes and 300,000 new tokens, and none while a self-evolution run is under way.

An Agent that carries Exploration Mode, or one whose user turned on **Ask me before a hook changes** (Agent settings → Plugins → Hooks), runs the hook versions its user agreed to, and a change to them waits. Other Agents are as before: their hook changes run without asking.

- A change written to the hooks folder by an agent or a script does not run. It waits as a proposal, shown with when it runs, what its code can do and every changed file in full, and the version agreed to before keeps running.
- Accept, decline, undo and a changed setting take the user's own sign-in. The API token agents hold is refused, and so are sessions and accounts made with it. A decision counts for the content that was shown and for no other.
- Hook scripts and what they import from their package run from the agreed content the server holds, and not from a file. Deleting an Agent or its Project with the token and making it again does not start over: its hooks wait.
- What the user installs, imports or uninstalls in the app needs no second click. The same through the token, `penguin plugin install` included, waits for them.
- The switch that turns an agent's hooks off (`hooks.enabled`) is under the same consent: a change the user did not make is put back and waits for them.
- A hook the user writes by hand waits for a click as well: the app cannot tell who wrote a file.
- This is no sandbox. A Workbench the agent wrote gets round it without a click, because its server code runs inside the server and its page acts with the user's sign-in. So can platform code pushed, a server plugin installed or a rollback to an older version done with the API token, and a program that runs outside a sandbox under the account the server runs as.

Hook packages got four new things: `max_seconds` and `max_tokens` limit the background agent a stop hook starts, `only` holds it to one command and two folders, `notice` in a stop hook's `output` is shown to the user as one line, and `settings` in the package declares numbers the user can change.
