# Backward compatibility

- **Date:** 2026-12-27
- **Type:** feature
- **Scope:** `session`, `web`, `db`
- **PR:** [#2561](https://github.com/Prism-Shadow/penguin-harness/pull/2561)

[中文版](2026-12-27-backward-compatibility.zh.md)

What [Conversation modes](2026-12-27-conversation-modes.md) does with data and servers from before it.

## Existing conversations

The `sessions` table gained a `modes` column, added when the server starts. Existing conversations read as having every mode off, and nothing is rewritten. Plan mode used to be remembered per conversation in the browser; that memory is no longer read, so a conversation in which it was on has it off after the update until it is switched on again. The entries stay in the browser's storage and do nothing.

## Existing Agents

No Agent changes. One that lacks a mode's plugin is offered it in the menu.

## A machine with an older server

A conversation on a remote machine whose server keeps no modes shows no **Conversation modes** button. Modes picked for a new conversation there go with its first message only (`promptHooksField` in `library/session/src/web/chat/prompt-modes.ts`). Nobody has to act; updating the machine is enough. The Web App maintainers can remove the fallback at the next major version.
