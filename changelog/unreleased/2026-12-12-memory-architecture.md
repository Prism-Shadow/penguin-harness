# Design notes on how agents organize memory

- **Date:** 2026-12-12
- **Type:** process
- **Scope:** `dcox`
- **PR:** [#2180](https://github.com/Prism-Shadow/penguin-harness/pull/2180)

[中文版](2026-12-12-memory-architecture.zh.md)

The [design draft](../../dcox/memory.md) compared Claude Code and Codex CLI memory and described how an agent could keep its own Markdown notes, review a completed task in the background, and propose changes to the company handbook.

It proposed a shared default prompt and separated the rules the host enforces from the guidance each agent can add.

A [companion draft](../../dcox/agent-memory-rsi.md) outlined how to test a change to an agent’s memory policy across sessions and revert it while preserving newer notes.
