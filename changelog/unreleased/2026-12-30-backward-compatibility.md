# Backward compatibility

- **Date:** 2026-12-30
- **Type:** refactor
- **Scope:** `library/session`, `library/workspace`, `packages/web`
- **PR:** [#2606](https://github.com/Prism-Shadow/penguin-harness/pull/2606)

[中文版](2026-12-30-backward-compatibility.zh.md)

What [taking A2UI out](2026-12-30-remove-a2ui.md) leaves for older data. Nobody has to do anything. All of it is marked `COMPAT(1.0.0)` and is deleted by the maintainers of the session library and the Web App with 1.0.

## Older replies with A2UI blocks

Conversations keep ` ```a2ui ` blocks as they were written. The Web App, copy, read aloud, the command line and messaging show each as text, whether or not a plugin draws replies: `library/session/src/a2ui-text.ts` converts it for display, and nothing is written back. A block that cannot be read is shown as it stands. After 1.0, the blocks show as code.

## Half-filled A2UI forms

The answers a browser kept for a form that was not sent yet are not read any more. The Web App removes them from the browser at sign-in and does not send them to the account. A page still open from before the update may send some; the server skips them, so the other drafts sent with them are kept. What the account already holds stays in the database until its conversation is deleted.

## The `a2ui` Skill on existing Agents

It stays, together with any changes made to it, and nothing removes it.
