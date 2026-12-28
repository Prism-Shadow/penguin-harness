# Session: find, read and name stored chats

## Find

```bash
penguin session ls -a --days 7          # today is day 1; every Agent of the Project
penguin session ls -a --agent-id <agent>
```

A table: id (8 characters, enough for every command below), Agent, title, state, last activity, folder. Without `-a` archived chats are left out, and with them everything that `penguin run`, a schedule or the Agent API started. Subagents are never listed.

Use the table: `--json` is about twenty times larger. For full ids, times or paths, filter it, for example:

```bash
penguin session ls -a --json | node -e 'for (const s of JSON.parse(require("fs").readFileSync(0))) console.log(s.sessionId, s.status, s.lastActiveAt, s.workspace)'
```

## Read

```bash
penguin session input <id> --timeout 0             # the last answer, at once
penguin session log <id> --tail 20                 # the last entries, readable
penguin session log <id> -f --timeout 5m           # follow a running one
penguin session subagents <id> --json              # its subagents and whether they run
```

Every chat of the week with its last answer, in one step:

```bash
for s in $(penguin session ls -a --days 7 | awk 'NR>1{print $1}'); do
  echo "== $s"; penguin session input "$s" --timeout 0 | head -c 600; echo
done
```

Do not read whole logs for a summary: they hold every tool result. To search inside old chats, use the `trace-lookup` Skill if you have it.

## Name

```bash
penguin session rename -t "<title>"          # this chat
penguin session rename <id> -t "<title>"     # at most 120 characters
```

The app never overwrites a title set this way.

## What has no command

| The user wants | In the app |
| --- | --- |
| Archive or delete a chat | point at it in the sidebar: Archive (归档), or More (更多操作) > Delete chat (删除对话) |
| Bring an archived chat back | Settings > Archived chats (设置 > 已归档对话) > Unarchive (取消归档) |
| Copy a chat up to an answer | Fork chat from here (从这里分叉对话) under that answer |
| Shorten a long chat's context now | type `/compact` in its message box |

Deleting removes the messages and the subagents' chats for good. Never do it over the HTTP API: let the user click.

A copied or reopened chat works in the same folder as before, with the files as they are now.
