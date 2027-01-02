# Only the user can loosen a conversation's approval mode

- **Date:** 2026-12-28
- **Type:** fix
- **Scope:** `library/auth`, `packages/server`, `library/machine`, `library/organization`, `packages/cli`
- **PR:** [#2577](https://github.com/Prism-Shadow/penguin-harness/pull/2577)
- **Breaking:** yes

[中文版](2026-12-28-approval-loosening.zh.md)

- An agent can no longer loosen the approval mode of a conversation from its own shell. The local API token may set a stricter mode or repeat the current one; a looser one is refused with `403` `human_required`, and nothing of the request is stored. From strict to loose the modes are `deny-all`, `always-ask`, `read-only`, `allow-all`.
- The same rule holds for a conversation on another machine and for an organization's approval mode.
- `penguin run --session … --approve` and `penguin chat --resume … --approve` loosen the mode with the sign-in stored by `penguin auth login` or `penguin auth token`.

## Compatibility

- A script that loosens the mode of an existing Session with the local API token now gets `403`. Sign in to the CLI on the server's machine once, or change the mode in the app.
- With `--server` pointing at another machine, the CLI has no sign-in to use for this: change the mode in the app.
- Choosing a mode for a new Session works as before.
