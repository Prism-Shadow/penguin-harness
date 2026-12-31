# The penguin-orchestration Skill is a short index with one reference per component

- **Date:** 2026-12-30
- **Type:** refactor
- **Scope:** `plugins/agent-development`, `plugins/browser-automation`, `plugins/multimodal-tools`, `plugins/storage`, `plugins/task-manager`
- **PR:** [#2602](https://github.com/Prism-Shadow/penguin-harness/pull/2602)

[中文版](2026-12-30-component-use-references.zh.md)

`penguin-orchestration` told an Agent everything about the `penguin` CLI in one file of 17.8 KB. The file is now an index of under 5 KB: the commands of the commonest jobs, the defaults, what needs the user's yes, and a table from what the user wants to the one reference to read.

## Details

- 16 references came with it in `reference/`: chat, session, agent, project, workspace, mcp, memory, plugins, app-center, backup, cost, trigger, machines, file-browser, terminal and world (chat apps). Each has the commands of its jobs, how to check the result, the limits, and where the user clicks for what an Agent cannot do.
- The Skill's description names the things it covers, WeChat and the other chat apps among them, and asks to be read before the first `penguin` command.
- Corrected on the way: `penguin agent create` takes `--plugins`, not `--skills`; chats started with `penguin run` are archived from the start, so `penguin session ls` lists them only with `-a`; a repeating schedule whose start has passed fires at once.
- `penguin-config` says how to handle a vault secret: name the Project, the Agent and the data root, and leave the value to the user.
- `penguin-sdk` and `unified-llm-api` said that a new vault value arrives with the next task. It arrives in a new conversation, or after the context is compacted.
- `penguin-config`, `browser-automation`, `multimodal-tools`, `storage` and `task-manager` were checked against the code and corrected where they were wrong.
