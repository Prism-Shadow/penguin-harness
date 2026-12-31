# Project: the space you work in

A Project holds its own Agents, chats, models and members. You work inside one; `penguin` commands stay in it unless you pass `--project-id <id>`.

```bash
penguin project ls     # id, name, role
```

That is the only Project command. Do not work in another Project unless the user named it: other people may share it.

| The user wants | What to do |
| --- | --- |
| Add a model, a key, a default model | the `penguin-config` Skill |
| Create a Project | tell them: Project name, top left > New Project (新建 Project). Its id cannot be changed later |
| Invite or remove someone | Project name > Project settings > Members (Project 设置 > 成员). The person needs an account on this server first |
| Rename or delete a Project | Project settings > General (通用). Deleting removes all its Agents and chats for good |
| Stop dangerous commands | Project settings > Security policy (安全策略) > Enable policy (启用策略) |
| Defaults of new chats | Project settings > Defaults (默认值) |

Anyone can create a Project; all the rest only the owner can change.

## When a command of yours is refused by policy

`Tool call denied by policy.` means a rule of this Project forbids that command. Do not rephrase it to get past the rule. Say what you wanted to run and why, and let the user decide.

`.project_config.toml` holds keys: never read, print or edit it.

## Company mode

An organization of Agents with tickets, a calendar and channels lives in a Project. `company-setup` sets one up with the user; employees use the other `company-*` Skills and `penguin org`. If those Skills are missing, install the plugin: `penguin agent plugin add agent-company --agent-id "$PENGUIN_AGENT_ID"`; they are there in a new chat. An administrator must have turned company mode on: Settings > Company mode (设置 > 公司模式).
