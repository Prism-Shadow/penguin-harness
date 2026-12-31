# What the Harness Map says about the product

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `docs`
- **PR:** [#2352](https://github.com/Prism-Shadow/penguin-harness/pull/2352)

[中文](2026-12-22-harness-map-content.zh.md)

The Harness Map has its text, written separately in Chinese and in English.

## Details

- The 26 components, in five groups (manage, conversation, Agent abilities, tools, plugins), in words that need no knowledge of programming: what each one does, what to know before relying on it and how to begin, step by step. Each lists its parts, with the code kept apart.
- What every Agent comes with is a group of its own: MCP, Skills, the sandbox, memory, the Vault, the Agent API and scheduled tasks.
- What each component consists of: the folders and files written for it, how a person and an Agent use it, its guides for the Agent that uses it and the coding agent that changes it, the other public repositories that carry part of it, and the one rule that decides most when it is changed.
- Every library, package, built-in plugin and top-level command, with one line on what it is for.
- How one Task runs, how the server is updated while it works, and what is in the data folder.
- Which component each command, package, library, file of the data folder and Skill was made for, and which ones serve none.
- What a plugin can carry, and how it reaches a server and an Agent.
- Five scenarios, each as a way an Agent can walk, with the components it passes and what does not work yet, and three journeys through the product, each walked by a new user and kept by a browser test.
- The seven repositories the project is maintained in, and what each one holds.
- The docs page on server boot says that running Tasks and pending approvals go on across a hot update; it still said that they are stopped.
