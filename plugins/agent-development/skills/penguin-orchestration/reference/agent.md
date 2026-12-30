# Agent: create, configure, move

Creating the folder is one command; what makes an Agent good is its `AGENTS.md` and Skills. To write or improve those, read the `agent-initialization` Skill.

## List and create

```bash
penguin agent ls                              # id, name, number of chats, description
penguin agent create --agent-id researcher --name "Researcher" \
  --description "Finds and checks sources" --plugins software-development,data-analysis --json
```

- The id: a lower-case letter, then lower-case letters, digits or `_`, 2 to 64 characters. It cannot be changed later. Look with `agent ls` first and reuse an Agent that fits.
- Plugins carry the Skills, and a new Agent has only those you name with `--plugins` (`plugins.md` lists them); `--default-plugins` adds none today, and there is no `--skills` option. An unknown name is refused and nothing is created.
- Then write its persona to `<App Data Dir>/agents/<id>/agent_state/AGENTS.md` and try it:

```bash
penguin run --agent-id researcher -m "Who are you and what do you do?" --json
```

## Plugins

```bash
penguin agent plugin add <plugin...> --agent-id <id>    # all or none
penguin agent plugin rm <plugin> --agent-id <id>        # ask first; --delete-data also removes the plugin's data
```

It must be in the server's library (`plugins.md`). It works in the Agent's new chats at once. A plugin with server code may wait for an administrator; the command says so.

## Settings and secrets

- Name, description, thinking level: edit `agent_state/system_config.yaml`, only the keys you need.
- A changed file counts for new chats at once, and for a running chat after its context is compacted. Test in a new chat.
- Secrets: the `penguin-config` Skill. The vault commands know neither this chat's Project and Agent nor its data root, and do not notice a wrong id, so always name all three:

```bash
penguin config vault list --project-id "$PENGUIN_PROJECT_ID" --agent-id <id> --root <data root>
```

`<data root>` is two levels above the App Data Dir. Never put a value into a message, a file or `AGENTS.md`. Best is to name the key and let the user fill it in: Agents > the Agent > Settings > Vault (智能体 > 设置 > 密钥保险柜).

## Move

```bash
penguin agent export <id> --out ./<id>.zip --json              # settings, Skills, hooks, memory, workbenches
penguin agent export <id> --schedules --traces last:20         # with schedules and the last 20 chats
penguin agent import ./<id>.zip --agent-id <new id> --json     # refused when the id is taken
```

Chats this server already has are skipped on import, so a copy made on the same server starts without them.

Leave parts out with `--no-skills`, `--no-hooks`, `--no-memory`, `--no-workbenches`, `--no-workbench-data`. The vault never travels: tell the user which keys to fill in. From another tool (Claude Code, Codex and others) use the `agent-porting` Skill (plugin `skill-porting`).

`--overwrite` replaces an existing Agent (a backup is made first): only when the user said so for that id.

## Only the user can

| Wanted | In the app |
| --- | --- |
| Delete an Agent and all its chats | Agents > the bin on its card |
| Let programs call it, create or revoke keys | Agents > the Agent > Settings > API; `penguin agent api status` shows the state |
| Update an old Agent to the current defaults | its Settings > Overview > Update kernel |

Company mode hires its own Agents: use the `company-*` Skills.
