# Only the user can widen a sandbox or loosen the defaults for new chats

- **Date:** 2026-12-30
- **Type:** fix
- **Scope:** `library/project`, `library/machine`, `packages/server`
- **PR:** [#PRNUM](https://github.com/Prism-Shadow/penguin-harness/pull/PRNUM)
- **Breaking:** yes

[中文版](2026-12-30-sandbox-and-defaults-loosening.zh.md)

- An agent can no longer widen the sandbox of an existing conversation with the local API token. More file access or more network is refused with `403` `human_required`, even when the other of the two gets narrower, and nothing of the request is stored. Narrowing the sandbox and repeating the current one still work.
- An agent can no longer loosen the approval mode a Project's new chats start with, nor clear it when that makes new chats looser. Tightening it still works.
- Both rules also hold for a conversation and a Project on another machine.

## Compatibility

- A script that widens a Session's sandbox, or loosens a Project's `chat-defaults`, with the local API token now gets `403`. Make the change in the app, or send it with a person's sign-in.
- The app, the desktop app, Penguin Remote and the `penguin` CLI work as before.
