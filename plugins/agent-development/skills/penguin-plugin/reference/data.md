# Data and storage

Keep each kind of thing where it belongs:

| Kind | Where it lives | What belongs here |
| --- | --- | --- |
| Secrets | Agent Vault (`penguin config vault`) | API keys, tokens and credentials — never in config files or data folders |
| Configuration | `PluginConfig` / `PluginConfigProvider.groups` | Text key-value pairs and structured settings |
| A workbench's small state | `host.getState()` / `host.setState()` (`state.json`) | Session ids, metadata, what the page last showed |
| A workbench's files | `host.dataPaths().dataDir`, through `node:fs` | Documents the user edits and the Agent changes, uploads, media, exports — never code |
| A workbench's cache | `host.dataPaths().cacheDir` | What can be made again: thumbnails, intermediate renders |
| A workbench's runtime files | `host.dataPaths().stateDir` | Unix sockets, pipes, locks |
| What every copy of an app shares | `host.dataPaths("server")` or `("machine")` | A model's weights, a tool's binaries, a small local server — never anything one Project must not see |

## Adding configuration

Use PenguinHarness's built-in configuration mechanism rather than writing standalone config files to the filesystem, unless an external tool requires its own file format:

- **Plugin settings.** Contribute a settings group schema to `PluginConfigProvider.groups` (`string`, `secret`, `boolean`, `number`, `enum`, `list` or `table` fields) so the plugin's **Options** page (its card on the **Plugins** page opens it) renders and validates it; read values and watch live edits through `PluginConfig` (`get(group)` and `watch(group, cb)`).
- **Secrets.** Store per-agent secrets in the Agent Vault (`penguin config vault set --key <NAME> --value <value> --agent-id <id>`), which injects them into shell subprocesses as environment variables.

## A workbench's folders

`host.dataPaths(level?)` returns three folders of the workbench's own, outside its source folder and made by the time it returns. The handler runs in the server process with Node's modules typed for it, so it reads and writes them with `node:fs` like any Node program and serves what its page needs from its own routes; the host has no file API. The Agent edits the same files with its own file tools, so a document the user edits in the page and asks the Agent to change is one file on disk:

```ts
import { readFile, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";

const { dataDir } = host.dataPaths();
const deck = path.join(dataDir, "deck.json");
// A route of your own: the page PUTs the deck, written whole (a temporary name, then rename).
await writeFile(`${deck}.tmp`, JSON.stringify(body));
await rename(`${deck}.tmp`, deck);
// Asking the Agent to edit it: name the path in the run's text.
await host.run(sessionId, [{ text: `${request}\n\nDeck file: ${deck}` }]);
// Noticing the Agent's write: compare mtimeMs and size on a timer while a page is open.
const { mtimeMs, size } = await stat(deck);
```

- `dataDir`: files kept for good. `cacheDir`: what can be made again, never exported. `stateDir`: runtime-only files — Unix sockets, pipes, locks — never exported. A Unix socket path holds at most 103 bytes (macOS's limit; Linux allows 108), so listen on `host.socketPath("dev.sock", level?)`, which throws naming the limit when the path would be longer. On Windows it answers a named pipe, `\\.\pipe\penguin-…-dev.sock`, which is no file on disk: `net.createServer().listen(host.socketPath(…))` works on every platform. The state folder survives a restart, so unlink a stale socket before listening.
- **Choose the level by who shares the files.**
  - `"agent"` (the default) is this Agent's copy of the app: `<agent>/app/{data,cache}/<id>/`. The Agent edits these files with its own file tools, even in a sandbox. The Agent export carries `dataDir` only with **With their data**. Removing the workbench removes all three folders; uninstalling its plugin keeps `dataDir` unless the uninstall asks to delete the data. The user's documents go here, and nothing private goes anywhere else.
  - `"server"` is every copy of the same app on this server, across its Projects and Agents: a TTS model's weights, a local language model. It lives under the data root's `app/`.
  - `"machine"` is every PenguinHarness on this computer for this OS user (the installed app and a dev instance alike): a minimal server one computer runs once. It lives under `~/.penguin/machine/`. Other OS users never share it: anything they need is a system package an administrator installs.
  - The two shared levels are never exported and never removed with a workbench; a user clears them by hand. Only an app installed from a plugin has them, since the plugin's name is what makes two copies one app; a workbench made in place gets an error and keeps to the agent level.
  - Only the handler writes the shared levels. The Agent's sandboxed commands may read them but not write them, so a download step or a long-running process for them runs from the handler: `fetch`, or a child process it spawns. Anything written there is seen by every Project's copy of the app, so store only what is the same for everyone.
- A write in these folders reloads nothing and records no version; restoring a version or updating the plugin leaves them alone. Removing the workbench removes its agent-level folders, and so does uninstalling its plugin with its data (`--delete-data`); a plain uninstall keeps `dataDir`. Say so before a removal that would discard documents the user made.
- Under a `workspace-write` sandbox the Agent's commands can write the agent-level folders. So the handler never follows a link the Agent may have left: `lstat` a path before reading or writing through it, and refuse a link or a path that leaves the folder. The host itself refuses a link where one of the folders belongs.
- **Requests run side by side.** Five files dropped at once are five requests at the same time: make the folder with `mkdir(folder, { recursive: true })`, which is no error when another request made it first, and add each record through the one-after-the-other change of the starts. The page calls a file saved only after its own answer said so, and keeps the ones that failed in sight, each with "Try again".
- The handler names every path it gives the Agent. Never have the Agent work a path out from its `# Environment` block, and never put code in these folders.
