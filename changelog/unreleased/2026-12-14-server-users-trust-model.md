# The security docs state that the users of one server trust each other

- **Date:** 2026-12-14
- **Type:** process
- **Scope:** `docs`
- **PR:** [#2226](https://github.com/Prism-Shadow/penguin-harness/pull/2226)

[中文版](2026-12-14-server-users-trust-model.zh.md)

The Security Model page gains a second principle: owner, member and admin divide work and administration on a server, and are not security boundaries between its users. Any signed-in user can open a terminal that runs as the server's OS account, and a member's Sessions receive the Agent's vault values and the local API token. People who must be kept apart each use a server, or a data root, of their own. No behaviour changes.
