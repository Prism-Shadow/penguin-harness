---
name: penguin-orchestration
description: "Look up or change anything in PenguinHarness with the penguin CLI: chats, agents, plugins, schedules, costs, apps, machines, WeChat and other chat apps. Read before the first penguin command."
version: 2026.12.31.1
---

# Penguin Orchestration

`penguin` on your PATH reaches the server that runs you, already signed in. What you create appears in the user's app at once and is theirs.

## Before you start

If the user only names this Skill, ask what they want done.

## The commonest jobs

Complete as written: no `--help` needed, and what they print is the check.

```bash
penguin session ls --days 7                        # chats of the last 7 days: id, Agent, title, state; -a adds archived ones
penguin session input <id> --timeout 0             # a chat's last reply
penguin session input <id> -m "<message>" --json   # go on with a chat, or steer a running one: {sessionId, status, text}
penguin session rename -t "<title>"                # this chat; put an <id> before -t for another
penguin run --agent-id <agent> -m "<request>" --json   # a new chat; waits for its answer
penguin cost --days 30 --by agent                  # or --by date, model, session
penguin agent ls                                   # id, name, description of each Agent
penguin agent create --agent-id <new_id> --name "<Name>" --plugins <plugin>,<plugin>
penguin agent plugin add <plugin> --agent-id <agent> --json   # answers what the Agent has now
penguin schedule add <name> --prompt "<text>" --start-at 2030-01-07T09:00:00+08:00 --period 1d --json
    # a new chat each time; with --session-id "$PENGUIN_SESSION_ID" in this one; without --period once
penguin schedule update <name> --disable           # pause; --enable; --period 2d; `penguin schedule ls` lists them
```

For anything else read the one reference below before you try commands.

## Read for the job

| The user wants to | Read |
| --- | --- |
| start chats, steer, stop, run several, work towards a goal | `reference/chat.md` |
| find, read, sum up, archive, delete or fork chats | `reference/session.md` |
| create, set up, copy or move an Agent | `reference/agent.md` |
| connect an outside service over MCP | `reference/mcp.md` |
| see, correct or move what an Agent remembers | `reference/memory.md` |
| find, install, update or remove a plugin or Skill | `reference/plugins.md` |
| have something done later or regularly, pause or change it | `reference/trigger.md` |
| know what was spent | `reference/cost.md` |
| write to a chat from WeChat, Telegram, QQ or Feishu | `reference/world.md` |
| back up, restore or move to another computer | `reference/backup.md` |
| find, hide or remove an app | `reference/app-center.md` |
| work on another computer | `reference/machines.md` |
| change a Project, its members or rules; company mode | `reference/project.md` |
| choose a chat's folder; a write was refused | `reference/workspace.md` |
| see a file you made | `reference/file-browser.md` |
| type a password or sign in in a shell | `reference/terminal.md` |

Other Skills: `penguin-config` (models, keys, an Agent's vault), `agent-initialization` (write or import a Skill), `storage` (disk space), `task-manager` (what runs, CPU, memory), `browser-automation` (websites), `multimodal-tools` (web search, images, speech, video), `a2ui` (forms and charts in a reply), `penguin-sdk` (let a program call an Agent), `penguin-plugin` (build an app or plugin).

## Defaults

- Project: yours. Agent: you for `run` and `schedule add`; all Agents for `session ls`, `schedule ls` and `cost`. Change them with `--project-id` and `--agent-id`. `penguin config` takes neither from here: always name both.
- A chat's id: its last 8 characters are enough. An Agent's id is not its name.
- A new chat takes your folder, model, approval mode and thinking level.
- `--json` prints one JSON on stdout. Use it to parse; to read, the table is far shorter.
- Without a command: `curl -s -H "Authorization: Bearer $PENGUIN_API_TOKEN" "$PENGUIN_API_URL/api/…"`, with the paths the references name. Do not search the data folder for answers, and never open `.project_config.toml` or `.vault.toml`: they hold keys.

## What you may do

- **Any time**: list, read, cost.
- **When the request asks for it**: start a chat, create an Agent, add a schedule, rename. Each run costs the user money.
- **After a clear yes to exactly that**: delete, overwrite, install a package on the server, write into a chat the user did not name, start many runs.
- **Never**: get past `403 human_required` or `policy`. Those answers belong to a person: do not act as one or look for another way. Say what to click, with the path from the reference.
- **No endless loops**: an Agent that writes to itself, or a schedule without an end, spends until someone stops it. Set an end, or say that there is none.
