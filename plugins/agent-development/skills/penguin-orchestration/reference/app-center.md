# App Center

Use when the user asks which apps they have, where one is, why one does not open, or wants one hidden, turned off or removed. To build or change an app, use the `penguin-plugin` Skill; to install one, see `plugins.md`.

An app is a workbench of one Agent. The same app on two Agents is two apps, each with its own data. There is no `penguin` command for apps; use the server's API:

```bash
api() { curl -s -H "Authorization: Bearer $PENGUIN_API_TOKEN" -H 'content-type: application/json' "$@"; }
P="$PENGUIN_API_URL/api/projects/$PENGUIN_PROJECT_ID"
W="$P/agents/<agentId>/workbenches/<workbenchId>"
```

## Find and open

```bash
api "$P/app-center"           # every app on the grid
api "$P/app-center/hidden"    # those taken off it
```

Each entry of `shortcuts` has `agentId`, `workbenchId`, `title` (`titleZh`), `path`, `plugin` when it came from one, and `build`:

- `ready`: it opens.
- `building`: it opens by itself when the build ends. Do not reload it.
- `failed`: `error` says why. For an app you or another Agent wrote, fix the source; for a plugin's, update the plugin.

You cannot open an app on the user's screen. Tell them: **App Center** in the sidebar, then the app's title. `path` is the same app full screen, on the address they use for PenguinHarness.

Not in the list: only the Agents of this server are listed. Apps of a connected machine are in the **Remote machine apps** folder, the last tile. Models, Plugins, Cost Center and the other built-in tiles belong to the page and are never in this answer.

## Hide, turn off, remove

Least first. Ask which one the user means when it is not clear.

```bash
api -X PATCH "$W/app-center" -d '{"show":false}'     # off the App Center; true brings it back
api -X PATCH "$W/sidebar" -d '{"show":false}'        # off the Agent's sidebar list
api -X PUT "$W/enabled" -d '{"enabled":false}'       # stops it everywhere, deletes nothing
```

Verify with the two lists above; an app that is turned off is in neither.

- An app from a plugin: `penguin agent plugin rm <plugin> --agent-id <agentId>`. Its data stays.
- An app made in place: `api -X DELETE "$W"`. This deletes its source **and its data** and cannot be undone. Do it only when the user has said yes to exactly that.

## Only the user can

- Arrange tiles and folders. The order belongs to their account: they drag tiles, or right-click one. **Restore default order** is in the menu of the empty space.
- Go back to an earlier version: **Agents** › the Agent › **Plugins** tab › **Workbenches** › the app's **More** menu › **Version history** › **Restore**. The app's data does not go back with it.
