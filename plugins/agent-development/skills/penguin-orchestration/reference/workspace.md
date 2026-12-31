# Workspace: the folder a chat works in

Every chat has one folder, chosen when it starts and never changed after. Yours is the working directory named in your Environment section.

## Choose it for a new chat

```bash
penguin run --workspace /abs/path -m "<request>" --json    # the folder must exist
```

Without `--workspace` the new chat uses your folder. Two chats in one folder edit the same files: give parallel work separate folders, or separate git worktrees.

The last column of `penguin session ls -a` names each chat's folder. To work in another folder, start a new chat there; a chat cannot be moved.

## Temporary folders

A chat the user starts without a folder gets `…/workspaces/tmp-<8 hex>` under the Agent. Nothing there is found again by later chats. When a result should last, ask the user where to save it, or name the full path in your answer.

## When a command or a write is refused

- `Permission denied`, `Read-only file system` or no network only inside your tools often means the sandbox: writing is limited to this folder, your scratchpad and the temporary directory. Write there instead.
- "no sandbox backend": the server asks for a sandbox it cannot provide. Nothing you do helps; tell the user.
- Your own settings, Skills and memory are read-only in a sandboxed chat. An MCP server started on this computer is held by the same limits and may fail to connect.
- Do not work around the sandbox. If the task needs more, tell the user to change it for this chat: the shield beside the message box (权限). Someone who is not an administrator cannot go past the server's setting: Settings > Agent Sandbox (设置 > Agent 运行沙箱).
- While the sandbox is off (the default) you can write anywhere the account can. Stay in this folder unless the user named another place.
