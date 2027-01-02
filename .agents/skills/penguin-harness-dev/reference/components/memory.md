# Memory

What an Agent keeps from one Session for later ones, as Markdown files in its Agent State. The state of a single Session is compaction (`session.md`); instructions that always hold are `AGENTS.md` (`agent.md`).

## Where it lives

| Path | Holds |
| --- | --- |
| `<agent>/agent_state/memory/user/` | What holds everywhere |
| `<agent>/agent_state/memory/<name>-<8 hex>/` | What holds in one Workspace; `.workspace` names its path |
| each of them: `MEMORY.md`, `<topic>.md`, `<topic>/` | The index, one memory, the scripts it keeps |
| `packages/core/src/state/memory.ts` | Keys, directories, the indexes for the prompt |
| `packages/core/src/state/default-config.ts` | The prompt that says what to keep |
| `packages/core/src/state/worktree-memory-merge.ts` | Old memories of Git worktrees, merged once |
| `library/agent/src/memory-service.ts`, `memory-archive.ts`, `routes/memory.ts` | List, read, delete, export, import |
| `library/agent/src/web/agents/memory-tab.tsx` | The Memory tab |
| `library/session/src/web/chat/memory-*` | The card under a reply and the side panel |

No CLI command and no tool of its own: the model writes with the file tools.

## Rules

- The Harness decides where memory lives and puts the indexes into the prompt. What is worth keeping, and how it is split, is the model's.
- Only the indexes enter a context, each cut at 200 lines and 25,000 characters. A topic the index does not name is one the Agent never reads, so every write of ours keeps the index in step.
- Memory belongs to one Agent. A subagent with another Agent has that Agent's memory.
- A scope is keyed by the real path of the folder. A folder inside a linked Git worktree counts as the same folder in the main checkout; a moved folder is a new scope, and the old one stays on disk.
- A temporary Workspace gets the user scope only: no later Session would run there.
- `user` is a safe name because every generated key contains a hyphen. Keep the hyphen.
- When memory cannot be prepared, open the Session without it.
- Never expand placeholders found inside an index: its text comes from files the model wrote.
- The service writes only what a model cannot be asked for: a deletion with its index line, an import. A person's edit goes through a chat, so topic and index change together.
- A topic and the folder of its name are one memory: listed, deleted and moved together.
- Take no absolute path from a request. Check each segment, `lstat` it, follow no link.
- An import keeps what is there. `overwrite` and `replace` need a confirmation that names what is lost, and the import is the owner's alone; any member may read, delete and export.
- A confining sandbox leaves it read-only, scripts included: every later Session may run them.
- Secrets belong in the vault. Every member of the Project can read a memory.

## Change together

- The prompt: `default-config.ts` moves the kernel (`agent.md`); `configuration.*.md` (Memory) repeats what it asks for.
- The layout: core, service, archive, export and import of an Agent, `rekey-memory.ts`, the documentation. Data on disk needs the owner's decision first.
- The caps on an index: `memory.ts`, the placeholder texts in both dictionaries, `agents.*.md`.

## Prove it

- Core: `memory.test.ts`, `worktree-memory-merge.test.ts`.
- Service and routes: `library/agent/test/memory.test.ts`.
- Web: `library/agent/src/web/test/memory-*.test.ts`, `library/session/src/web/test/memory-*.test.ts`, `library/session/test/memory-changes.test.ts`.

Whether an Agent remembers the right things is not measured yet.

## Read more

- `packages/docs/content/configuration.en.md` (Memory), `agents.en.md` (Memory tab)
