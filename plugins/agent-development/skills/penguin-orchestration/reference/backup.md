# Backup

Use when the user wants to save everything, move to another computer or restore a backup. **Only a person can do it**, in the app or in their own terminal, with an admin's account: a backup holds the conversations of every Project, so your token is refused (`403 human_required`), downloads and restores alike. Tell them the steps and stop there. Do not copy the data folder instead: it holds keys.

## What to tell the user

In the app: Settings > Backup & move (设置 > 备份与迁移). Everything > Back up saves one file (全部 > 备份); Restore… reads it back (恢复…).

In their terminal:

```bash
penguin auth login
penguin backup all                                  # into this folder; or projects, plugins, agent-state, traces
penguin backup restore all <file>                   # shows what would happen and changes nothing
penguin backup restore all <file> --yes             # restores; what is already there is kept unless --replace
```

- Not in the file: API keys, vault values, accounts, chat bots, files of working folders, usage. They note the keys and copy the folders themselves.
- The file holds their conversations: it is as private as those are.
- After a restore: enter the keys again, turn the scheduled tasks on that this computer should run, look for old chats under Archived chats (已归档对话). The restore lists what is left to do.
- To move: install PenguinHarness on the new computer, then restore there. It comes with a default Project and Agents of its own, so theirs are skipped unless they choose Replace (用备份替换, `--replace`). The plugins are downloaded again.

## What you can do

- Save or copy one Agent, with its schedules and chats if wanted: `penguin agent export <id> --out ./<id>.zip` (`agent.md`).
- Help before a move: list the chats (`penguin session ls`), the schedules (`penguin schedule ls`) and the folders that hold the user's files.
- Free disk space: the `storage` Skill.
