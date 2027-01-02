# Memory

Your own memory is described in your prompt, with its two indexes: write it there and as it says. Read this when the user asks what an Agent remembers, wants it cleaned up or moved, or wonders why something was forgotten. There is no command for it.

## Where it is

`<App Data Dir>/agents/<id>/agent_state/memory/`:

- `user/` holds in every chat of the Agent.
- `<folder name>-<8 hex>/` holds only in chats that work in that folder; its `.workspace` file names the path.

Each has a `MEMORY.md`, one line for each memory, and a `<topic>.md` for each. A folder with the name of a topic holds the scripts that memory keeps.

## Look

```bash
MEMORY_URL="$PENGUIN_API_URL/api/projects/$PENGUIN_PROJECT_ID/agents/<id>/memory"
curl -s -H "Authorization: Bearer $PENGUIN_API_TOKEN" "$MEMORY_URL"                       # the switch, and each group with its key
curl -s -H "Authorization: Bearer $PENGUIN_API_TOKEN" "$MEMORY_URL/scopes/user/files"     # one group's memories
```

Or read the files.

## Change

- **Add or correct**: edit the topic file and its line in `MEMORY.md` together. A memory without a line there is never read.
- **Delete** only what the user named. This takes the topic, its scripts and its line at once:

```bash
curl -s -X DELETE -H "Authorization: Bearer $PENGUIN_API_TOKEN" "$MEMORY_URL/scopes/user/files/<topic>.md"
```

- **Move to another Agent**: copy the topic files, with their folders, and add their lines to the other index. An exported Agent takes its memory along (`agent.md`).
- Never store a password or a key: every member of the Project can read a memory. Those go into the vault.

## When something was forgotten

- It was saved for another folder, or the chat runs in a temporary folder: then only `user/` counts.
- It is not in `MEMORY.md`, or that file is longer than 200 lines or 25,000 characters: the rest is cut off.
- The chat was open before: what is new counts for new chats, and for a running one after its context is compacted.
- **Memory is off** for the Agent, or the chat is sandboxed: a sandbox lets an Agent read its memory and not write it. The user can give this chat full access with the shield beside the message box (权限).

In the app: Agents > the Agent > Settings > Memory (智能体 > 设置 > 记忆).
