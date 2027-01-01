# Let the user run a command from a reply

- **Date:** 2027-01-01
- **Type:** feat
- **Scope:** `packages/core`, `library/terminal`, `library/session`, `library/platform`, `library/machine`, `packages/web-plugin`, `packages/web`, `packages/docs`
- **PR:** [#2634](https://github.com/Prism-Shadow/penguin-harness/pull/2634)

[中文版](2027-01-01-reply-terminal.zh.md)

- **Web App.** A plugin that draws replies is handed a terminal (`ReplyBodyProps.terminal`), in which the user runs a command himself, for example to sign in somewhere. It runs where the Agent's own commands run: the same machine, folder, vault, proxy setting and sandbox. Where the sandbox would keep no sign-in, he is told before he types. The run is found again after a reload and on another device, and it is not listed among the terminals of the dock.
- **Only the user starts one.** It takes his click and his signed-in session. A command with characters that cannot be seen is refused, and an archived conversation runs none. What he types and what is printed do not reach the conversation, the Trace or the log.
- **API.** `POST` and `GET /api/terminals/commands`; `Environment.commandLaunch(cmd)` in the SDK.
- **Terminals on machines.** `/server/:machineId/api/terminals…` no longer takes the local API token, as the terminals of this server never did.
