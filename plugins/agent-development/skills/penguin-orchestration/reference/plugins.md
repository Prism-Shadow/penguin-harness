# Plugins

Use when the user wants a plugin found, installed, updated or removed. To build or port one, use the `penguin-plugin` or `plugin-porting` Skill.

A plugin sits in two places. The **server's library** holds the packages. An **Agent's copy** is what that Agent can use. Most requests need only the second step.

## Find

`penguin plugin list` shows only what was added to this server, not the plugins that ship with it. The whole library:

```bash
curl -s -H "Authorization: Bearer $PENGUIN_API_TOKEN" "$PENGUIN_API_URL/api/plugins" \
  | grep -o '"name":"[^"]*","title":"[^"]*"'
```

`/api/plugins/registry` in the same command lists what can be fetched besides. The full answer carries each plugin's description, Skills and version.

## Put one on an Agent

```bash
penguin agent plugin add data-analysis goal --agent-id "$PENGUIN_AGENT_ID"
```

- `--agent-id` is required here; it does not default to you.
- All names or none: one unknown name (`unknown_plugin`) installs nothing.
- It works from the Agent's next task. In a conversation already open, its Skills appear only after the next compaction, so for your own use read the new `SKILL.md` directly.
- Adding again is the update: the copy is replaced by the library's, with any edits made to it. Ask first when the user or you changed it.
- The answer says when a part waits for the administrator. They decide it in **Settings › Plugins**; you cannot.

Verify: `penguin agent plugin add … --json` answers what the Agent now has under `skills`, `hooks`, `mcpServers` and `workbenches`.

## Bring one onto the server

Only when the library lacks it.

```bash
penguin plugin install @scope/name            # npm; or name@1.2.3
penguin plugin install https://github.com/owner/repo
penguin plugin install ./my-plugin            # a built package directory, or a .tgz
penguin plugin list --json                    # verify: "modules" with their state, and "library"
```

- **Ask the user first, naming the source.** The package's install scripts run on the server as the server's user, before anything checks what it is.
- Write the full package name. A bare name such as `data-analysis` is a stranger's npm package, not the library's plugin.
- `--overwrite` replaces another version already there (directory or `.tgz` only).
- Then add it to an Agent as above, unless it holds only server modules: those load at once for the Project. One that stays at `waits for a restart` may not fit this version: `unsatisfied.reason` in the `--json` answer says so.
- Without npm on the machine, a link, or a package with dependencies or install scripts, is refused with the reason.

## Remove

```bash
penguin agent plugin rm goal --agent-id <id>          # from one Agent
penguin plugin remove @scope/name                     # from the Project and, once unused, the server
```

- `agent plugin rm` deletes the copy with its edits and its apps with their history. The apps' data stays, and the command prints its folder. Add `--delete-data` only when the user asks for the data to go: it cannot be undone.
- `plugin remove` wants the full package name and answers `Removed` even for a name that was never there: check with `penguin plugin list`. Copies on Agents stay.

## What only the user can do

- Uninstall a package from every Agent at once: sidebar **Plugins**, the plugin's card, **Uninstall**.
- Answer a request for a server module, or stop one: **Settings › Plugins**.
- Update everything that is behind: **Update now** in the notice at the top of the **Plugins** page.
