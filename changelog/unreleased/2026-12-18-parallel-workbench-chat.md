# Conversation layout and streaming in the workbench authoring guide

- **Date:** 2026-12-18
- **Type:** process
- **Scope:** `skills`
- **PR:** [#2316](https://github.com/Prism-Shadow/penguin-harness/pull/2316)

[中文版](2026-12-18-parallel-workbench-chat.zh.md)

The `penguin-plugin` Skill specified a persistent left sidebar for AI assistants, with **New chat** and indicators for the current conversation, running turns, unread replies and errors. It allowed a left drawer on narrow screens.

The guide explained how to keep other conversations available while a turn runs. It added checks for replies arriving out of order, a background request failing and a page reload during two active turns.

The guide added a home screen with a composer and editable task examples. It called for streaming the reply as it arrives, updating a single progress line and keeping private reasoning out of the conversation.
