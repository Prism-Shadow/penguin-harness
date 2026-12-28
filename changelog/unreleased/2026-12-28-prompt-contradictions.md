# The default prompt drops a contradicting rule and two framework preferences

- **Date:** 2026-12-28
- **Type:** fix
- **Scope:** `core`
- **PR:** [#2578](https://github.com/Prism-Shadow/penguin-harness/pull/2578)

[中文版](2026-12-28-prompt-contradictions.zh.md)

The default system prompt no longer forbids what the user asks for, and no longer picks a web framework.

## Details

- Removed "Destructive operations are forbidden.", which contradicted a plain request such as deleting a build folder. The rule that the agent gets the user's go-ahead before an action that is hard to undo or reaches beyond the machine is unchanged, and so is the rule never to kill a process it did not start.
- Removed "Use established frameworks and their scaffolding CLIs instead of building your own." and "Prefer React for web frontends". The agent still starts a web frontend and fetches a page before delivery.
- Existing agents get the new prompt through the kernel update in their settings.
