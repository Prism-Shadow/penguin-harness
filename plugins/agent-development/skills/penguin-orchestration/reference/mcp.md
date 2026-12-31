# MCP servers

Use when the user wants an Agent to work with an outside service that offers an MCP server, or asks why one does not connect. The list is part of the Agent's settings file; there is no command that adds to it. If a plugin brings the server, install that instead (`plugins.md`).

## Look

```bash
AGENT_URL="$PENGUIN_API_URL/api/projects/$PENGUIN_PROJECT_ID/agents/<id>"
curl -s -H "Authorization: Bearer $PENGUIN_API_TOKEN" "$AGENT_URL/mcp-servers"
```

It lists each server. `missingKeys` names the vault keys still to fill in; `signIn: true` means that its entry asks for an OAuth sign-in. Until that is there, the server is skipped.

`penguin agent mcp ls --agent-id <id>` lists the servers that ask for a sign-in, and whether the Agent has it. **You cannot sign in or out.** Ask the Project owner to select **Sign in** on the server's row, or to run `penguin agent mcp login <server> --agent-id <id>`. Tell them that everyone who uses the Agent then acts as that account.

## Add

Add an entry to `mcpServers` under `tools` in `<App Data Dir>/agents/<id>/agent_state/system_config.yaml`. Leave everything else in the file as it is, `tools.builtin` above all.

```yaml
tools:
  mcpServers:
    - name: tickets                      # letters, digits, - and _; the tools become mcp__tickets__<tool>
      config:
        url: https://example.com/mcp     # a remote server; add transport: sse only for an old one
        headers:
          Authorization: "Bearer ${TICKETS_TOKEN}"
    - name: files
      config:
        command: npx                     # a program started on this computer
        args: ["-y", "some-mcp-server", "/abs/folder"]
        env: { SOME_KEY: "${SOME_KEY}" }
```

- **Ask first for a server started by `command`**: it runs a program on the user's computer. Name the package.
- Never write a secret into the file. Write `${NAME}`, and let the user put the value into the Agent's vault (`penguin-config` Skill). A server gets no other vault value.
- `exposure: on-demand` beside `url` or `command` keeps the tools of a large server out of every request: the Agent finds them with `mcp_search` and runs them with `mcp_call`. Then say in `description` what the server is for.
- `disabledTools: [name]` takes single tools away.
- `permission: r` or `rw` beside `url` or `command` says how the approval mode "read-only" treats its tools. Leave it out to follow what the server declares.

## Check

Test the entry as it is saved. The body is its `name` and `config` as JSON:

```bash
curl -s -X POST -H "Authorization: Bearer $PENGUIN_API_TOKEN" -H "Content-Type: application/json" \
  "$AGENT_URL/config/mcp-test" -d '{"name":"files","config":{"command":"npx","args":["-y","some-mcp-server","/abs/folder"]}}'
```

`{"ok":true,"tools":[…]}` lists what the Agent gets; otherwise `error` says why. `saveFirst` means that the entry uses the vault and differs from the saved one.

It counts for new chats at once, and for a running one after its context is compacted. Then try it: `penguin run --agent-id <id> -m "<a task for the service>" --json`.

## Limits

- A server that fails is skipped and the chat goes on without its tools.
- In a sandboxed chat a server started by `command` is confined like your commands; a remote one is not.
- Removing the entry removes the tools from the next chat on. For one a plugin brought, remove the plugin.

In the app: Agents > the Agent > Settings > Tools > Add MCP Server (智能体 > 设置 > 工具 > 添加 MCP Server).
