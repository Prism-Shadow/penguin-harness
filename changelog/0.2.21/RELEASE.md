PenguinHarness 0.2.21 lets a conversation on a remote machine use your own browser: the desktop app's built-in browser, or the Chrome you paired, relayed to the machine over this server's connection. The agent browser takes a fixed page size, and the page really becomes that size. The Self-Evolution Workbench ships as the built-in plugin `@penguinharness/rsi-workbench`, with Benchmarks kept per Agent and moved there at the first start. Plugin downloads report their bytes in one download dock and start only when asked, and the App Center gains a Task Manager. The release also carries the fixes first prepared as a hotfix: terminals open again on Linux systems whose glibc is older than 2.42, which 0.2.19 and 0.2.20 broke for servers, the Linux desktop app and remote machines alike; the server no longer exits when a socket arrives while it starts; and a conversation on an unreachable machine stays readable.

## Install

**Desktop app**: get your platform's installer from [penguin.ooo/download](https://penguin.ooo/download) — the page measures both sources on every visit and keeps GitHub unless the OSS mirror is measurably faster. A manual selector sits beside the result. The macOS builds are Developer ID signed and notarized, and the Windows installers are Authenticode-signed. Neither platform needs a first-launch unblock.

**Windows desktop app of 0.2.16 or earlier: install this release by hand once**, as for 0.2.17. The updater of 0.2.16 and earlier refuses installers signed with the new certificate. Download the installer from [penguin.ooo/download](https://penguin.ooo/download) and run it.

CLI / server (Linux, macOS; bundled Node runtime):

```sh
curl -fsSL https://penguin.ooo/install.sh | sh
penguin web
```

Windows (PowerShell):

```powershell
irm https://penguin.ooo/install.ps1 | iex
penguin web
```

Or via npm (needs Node >= 24):

```sh
npm install -g @prismshadow/penguin-cli
```

Or the official Docker image (`linux/amd64` and `linux/arm64`):

```sh
docker run -d --name penguin -p 127.0.0.1:7364:7364 -v penguin-data:/data hiyouga/penguinharness:0.2.21
```

`0.2.21` is built from this release's tag. `latest` follows changes to the image's runtime or build inputs on `main`. The example publishes the port on the host's loopback, so a fresh deployment answers only on the machine running Docker.

## Highlights

### A conversation on a remote machine uses your own browser

A conversation that runs on a remote machine now has a browser: the one you use on this server. In the desktop app that is the built-in browser, or your paired Chrome when you chose it. The **Browser** panel lists the conversation's pages and lets you open, use and close them, as for a conversation on this computer. The machine's agents drive the same pages, and the panel shows them at work.

This server keeps a channel to every machine that its admin's Projects use while the machine is connected. The channel runs through the ssh connection this server already holds, and your browser is relayed over it. Switching between the built-in browser and Chrome reopens it, and the machine's agents follow. The pages belong to the machine's conversation, in its Project's partition. The machine's agents reach only their own pages. Raw CDP that reaches your cookies or stores, navigation to anything but a web page, and cookie and data commands are refused on this server.

Pages opened in a new conversation's draft, before its first message, go with it to the machine once that first send creates it there. The machine's agents can drive them right away. When this server's browser cannot be driven, the machine's agents get the same reason you would, for example `extension_not_paired`. When this server is not connected, `penguin browser status` on the machine says to keep PenguinHarness open on the computer the machine was added from. A machine has the channel once it runs 0.2.21.

### The agent browser takes a page size, and the page really becomes it

A tab of the agent browser can now be given a fixed page size, and the page is laid out at that size. The page size button in the **Browser** panel's tool row offers **Fit to panel**, 1280 × 800, 1440 × 900, 1920 × 1080 and **Custom size…**. It takes the accent while a size is fixed and gives the size and the zoom in its tooltip. An agent uses `penguin browser resize <w>x<h> [--scale <n>]`, `resize --fit` to go back to the panel's size, and `resize` alone to read it.

![The Browser panel in a conversation's dock with react.dev laid out at 1440 × 900 in its desktop layout and drawn at 44% on a grey ground, under the page size button's tooltip "Page size: 1440 × 900 (44%)"](https://raw.githubusercontent.com/Prism-Shadow/penguin-harness-community/main/assets/blog-assets/penguinharness-0-2-21-page-size-en.png)

In the built-in browser the page keeps its size whether its tab is on screen or not, and the panel draws it scaled, centred and never enlarged. Dragging or closing the dock changes only the zoom. The command answers once the page reports the new size, so a screenshot right after is at that size. `--scale` sets the pixel ratio. With your Chrome, the extension moves the tab into a window of its own and sizes its content area, leaving your own windows alone. Where Chrome cannot give that size, the size is emulated during the agent's actions. The size is kept per tab, survives navigation and passes to a popup. Before, the only way was `penguin browser cdp Emulation.setDeviceMetricsOverride`, which left the visible page cut off at the panel's size.

### The Self-Evolution Workbench is a built-in plugin

The Self-Evolution Workbench, formerly the Evaluation Center, now comes from the built-in plugin `@penguinharness/rsi-workbench` 0.2.1, published from [penguin-harness-rsi-platform](https://github.com/Prism-Shadow/penguin-harness-rsi-platform). The in-repo Evaluation Center was deleted. It is a workbench of the default Agent, a handler and a page in an iframe, opened in the App Center window like any other Agent workbench. Its two Skills, `benchmark-design` and `agent-evaluation`, come with it.

![The Self-Evolution Workbench in the App Center window of a fresh Project: Import benchmark, Create with AI and Create manually, the Create, Evaluate and Optimize steps, and the seeded Benchmarks, the Example Benchmark scored 85 above four GDPEVO Essential Train and Test sets not evaluated yet](https://raw.githubusercontent.com/Prism-Shadow/penguin-harness-community/main/assets/blog-assets/penguinharness-0-2-21-self-evolution-workbench-en.png)

Benchmarks now belong to the Agent the workbench is on, in the workbench's data folder (`<agent>/app/data/benchmark/`). Removing the workbench deletes them, and exporting the Agent with its workbench data carries them. On its first load the workbench seeds the example, PenguinHarness Benchmark Sec A–E and GDPEVO Essential's six Train/Test pairs, from one archive in the package, so a build no longer fetches the Benchmark repository. A later plugin version writes only the seeds a data folder never had, never over a Benchmark that is there. A newer version of a seed you have shows an update icon on its card. **Start** opens a conversation as you on the chosen Agent and lists the tasks it started per Benchmark.

The first start of 0.2.21 moves each Project's Benchmarks into its default Agent's workbench, leaves a link at the old place, and replaces an unmodified in-repo workbench with the plugin's. Old `/benchmark` links open the window at the same place. Each machine migrates its own data at its own first start on 0.2.21. `penguinharness-benchmark-biomedical-repeated-measures` is no longer shipped. A copy an Agent already has stays.

### Plugin downloads show their progress in one download dock

Installing plugins from the **Plugins** page, or the sandbox backend a prompt recommends, now shows its progress in one download dock at the bottom right instead of blocking the page. The dock gives each install's reason and live byte count, groups installs by machine, and folds into one progress bar. It tells an install finished here from one queued on a remote machine, and offers **Retry**, the plugin sources or a hand-off to an agent when one fails.

![The Plugins page with the download dock open at the bottom right: "Downloading 2/3 plugins…" at 50%, @penguinharness/aurora-drift done, @penguinharness/latex-desk at 258KB/563.8KB and @penguinharness/pelican-post pending, each "Selected manually"](https://raw.githubusercontent.com/Prism-Shadow/penguin-harness-community/main/assets/blog-assets/penguinharness-0-2-21-download-dock-en.png)

The server now downloads release assets itself, through its own proxy and CA settings, so installs on an npm-backed server report their bytes too. A download has no overall time limit. It is cut after 30 s without a byte and moves to the next mirror, so a large plugin on a slow link finishes. The tarball's sha512 and package name are checked before it is kept. A failed install removes what it fetched, while the version installed before keeps working.

Nothing downloads unasked. Creating an Agent no longer installs the library's default plugins unless the request says `defaultPlugins: true` (`penguin agent create --default-plugins`). The organization's periodic pass reports available updates instead of applying them.

### Task Manager

The App Center has a **Task Manager**. It lists what runs right now as a tree: each Agent workbench page, the conversations it opened, and the background processes those conversations started. Each page carries the Token total of its conversations, and each process shows its CPU and memory.

![The Task Manager's tree view on the machine gpu01: 44.4k Tokens in 8 requests, 3 sessions and 1 process. The docs-preview page's session "Start docs preview server" sits above its running background command python3 -m http.server 8765, then come the weekly-report page's session and one direct session, each with its Tokens, CPU and memory](https://raw.githubusercontent.com/Prism-Shadow/penguin-harness-community/main/assets/blog-assets/penguinharness-0-2-21-task-manager-en.png)

Its Skill lets an agent read the same tree from the shell through `GET /api/me/tasks`. Workbench pages now have an id of their own, and a conversation a page opens records it, so the page and its conversations stay linked.

### Terminals open again on Linux

In 0.2.19 and 0.2.20, every terminal on a Linux system with a glibc older than 2.42 failed with `terminal_spawn_failed` ([#1900](https://github.com/Prism-Shadow/penguin-harness/issues/1900)). That covers Debian 12 and 13, Ubuntu up to 25.04, and RHEL 8 and 9. node-pty's Linux binding is compiled at install time, and the release shipped the copy its `ubuntu-latest` runner compiled. That runner had moved to Ubuntu 26.04, whose glibc gives `cfsetispeed` and `cfsetospeed` new symbol versions, so the binding needed GLIBC_2.42. The Linux desktop app carried the same binding, and the install image the desktop app pushes to machines carried no Linux binding at all.

Both Linux bindings, x64 and arm64, are now built in a `manylinux_2_28` container and need glibc 2.28, the same floor as the bundled Node. The Linux tarballs, the npm package's carried store, the desktop app's own node-pty and the install image it pushes to machines all carry both. Systems with glibc 2.28 to 2.33, such as RHEL 8 and Debian 11, also get terminals: through 0.2.18 the binding needed 2.34, and the machine check no longer warns that terminals need it.

The release no longer takes this on trust. `scripts/check-native-glibc.mjs` reads the symbol versions of every Linux `*.node` in what ships — the payload tarballs, the npm package's carried store, the desktop app's `dist/` and plugins — and fails the release, the desktop build and CI's npm packaging when one needs a glibc newer than 2.28 or when an expected binding is missing.

### A conversation on an unreachable machine stays readable

While the machine a conversation lives on is out of reach, the machine's state now covers that conversation's input box instead of standing at the top of the conversation. The transcript stays readable where you left it, and what you typed stays under the cover.

![The end of a real glm-5.3-flash conversation on the machine Office, still readable, and its input box covered by "The server on Office isn't responding" with Retry and Go to Machines, over the note that the conversation shown is from the last sync, messages can't be sent until it's back, and what you've typed is kept](https://raw.githubusercontent.com/Prism-Shadow/penguin-harness-community/main/assets/blog-assets/penguinharness-0-2-21-offline-machine-en.png)

The cover names the machine and its state. While the machine reconnects, it shows the attempt, the countdown, **Retry now** and **Stop retrying**; once retrying stops or fails, it offers **Retry** and **Go to Machines**. A last line says messages can't be sent until the machine is back, that what was typed is kept, and when the transcript shown is the copy from the last sync. Only that conversation's input box is covered, along with the **Agents** panel's box for a subagent on the same machine.

Opening such a conversation also no longer retries without end. After five retries that move nothing (1, 2, 4, 8 and 16 s), the read ends with 503 `machine_unreachable` and the page shows this server's cached copy, and reopening the conversation does not start a new round. When the machines list already reads the machine as away, the cached copy shows at once. The page reads the live history again by itself when the machine's API socket comes back; the hub pushes `machines_changed` whenever that socket connects or closes, so the page never polls.

## Notable in this release

- **Server**: A socket that arrived while the server was starting or swapping its running modules could end the process — for example, a browser tab still open on a previous server that reconnected while a fresh data root started. Until startup has finished — the admin seed included — the server answers every request with 503 and `retry-after`, and closes a WebSocket handshake at once with 1013 (Try Again Later). While a hot update or a re-assembly swaps the running modules, the server authenticates handshakes and re-checks open API sockets with the authentication it resolved last, as its HTTP routes already did. A malformed WebSocket request could stop a running server; it is now refused with 400. A failed handshake of a terminal stream or the API socket is logged and refused with 500, and an API socket whose sign-in check throws is closed with 1011. None of these ends the process.
- **Machines**: A machine's host name may no longer contain `%`, which OpenSSH would expand as a token. IPv6 addresses and aliases such as `build+lab` are still accepted. The port accepts 1 to 65535 as a number or a decimal string. A blank port stays unset. Any other value is refused with a 400 that names the valid range.
- **Remote control**: A conversation connected to a QQ bot no longer carries text only. The images and files an Agent writes in its reply reach QQ, and the images, files and voice messages a user sends reach the Agent; a voice message arrives as QQ's own transcript. Files go through QQ's rich-media upload as a passive reply, so no public URL is needed. The remote-control docs describe it.
- **Remote control**: Sending an image or file to a WeChat chat no longer fails with "the upload URL was not returned". Images and files arrive viewable in the WeChat client instead of showing as unavailable, and images, files and videos sent to the bot that carry only a download parameter reach the Agent too.
- **Chat**: Session ids written in conversation text, tool output and Markdown are links that open that conversation. A session id on a line of its own in a tool's output becomes a jump badge under the card.
- **Interface**: **Memory** opened from a conversation's **Shortcuts** menu loads again, from the machine the conversation is on; since 0.2.19 it stayed in its loading state. A listing that cannot be read shows its failure with **[Report]**.
- **Interface**: Opening the **Browser** panel with no tab creates one new tab, the way the terminal panel starts its first shell, and a new tab's globe icon takes the theme's link colour.
- **Interface**: Closing the last tab in a conversation's dock leaves the dock open, at the same size, on its start page: everything its **+** menu offers, in the same order, as App Center tiles.
- **Interface**: The dock's **+** menu no longer lists **Hide launcher**; the entry stays on the floating launcher's own menu. Opening an app no longer highlights the **App Center** row in the sidebar alongside the app's own row. A notice that wraps, or has a title over its body, keeps its tone dot on the first line.
- **Themes**: Importing a malformed or corrupt theme pack returns 400 `theme_invalid`, naming the file and the reason, instead of 500.
- **Workbenches**: An Agent workbench window or full page keeps its place inside the page. The address carries it as `at`, so Back, Forward, a pasted address and opening or leaving full screen return to that place without reloading the page. Workbench authors report and request moves with the `penguin:location` and `penguin:navigate` messages.
- **Self-Evolution Workbench**: An experiment resolves the shared Harbor adapter's `main` branch once at its start and runs every trial on that commit.
- **Models**: Gemini Nano Banana 2.1 joins the Penguin Go group. Existing Projects add it with **Add new models**.
- **Plugins**: Every contributed surface is an iframe page. The `builtin` renderers for workbench tabs, server pages and Agent settings tabs were removed, with the file renderer rules and the `audio` renderer. A plugin card can name an onboarding workbench (`onboarding`), which opens after the plugin is installed on an Agent. A plugin's browser entry (`"browser"` in `package.json`) is compiled by the server against the Web App's import map and served under `/assets/modules/`.
- **Docs**: The API reference, generated from the source, is at [penguin.ooo/docs/reference/](https://penguin.ooo/docs/reference/): the kernel exports, modules, components, interfaces, HTTP routes, CLI commands and contribution slots.

### Upgrading

- **Linux desktop app**: Update the app from its About dialog. A `.deb` install updates through the package manager.
- **Linux server or CLI install**: Run `penguin update`, or the install script again.
- **Remote machines**: First update the desktop app or server they were added from, then **Update** each machine on the **Machines** page, or **Update all**. Once it runs 0.2.21, a machine gets your browser and, on Linux, working terminals. npm installs and the Docker image compile node-pty where they are installed and were not affected.
- **Self-Evolution Workbench**: The move happens at the first start and needs nothing from you, with two exceptions. A Benchmark whose id the target already holds stays where it is, and a log line names it. If an administrator installed `@penguinharness/rsi-workbench` from the plugin market before upgrading, that copy shadows the built-in one: stop the server, delete `<root>/plugins/node_modules/@penguinharness/rsi-workbench` and its line in `<root>/plugins/package.json`, and start the server again.
- **HTTP API and SDK**: `/api/projects/:projectId/benchmarks…` was removed; call `/api/projects/:projectId/agents/default_agent/workbenches/benchmark/api/benchmarks…` (or another Agent's), with the same paths below `benchmarks`. Core no longer exports its Benchmark helpers; read and write `benchmark_config.toml` and `scoreboard.yaml` with `@penguinharness/rsi-workbench/format`.
- **Plugin authors**: A workbench tab, server page or Agent settings tab that names a `builtin` renderer no longer loads; contribute an iframe page instead, such as `{ "iframe": { "src": "ui/index.html" } }`. A `fileRenderers` contribution is dropped at boot.
- **Scripts that create Agents**: `penguin agent create` installs the library's default plugins only with `--default-plugins`; `--no-default-plugins` still works and is deprecated.

## Requirements

Linux or macOS (x64 / arm64), or Windows 10+ (x64). On Linux, the bundled runtime and terminals need glibc 2.28 or later. The desktop app and the CLI installers bundle their own runtime. Installing from npm needs Node >= 24; the official Docker image carries its own. Running the built-in Benchmarks needs Docker with Compose v2 and [uv](https://docs.astral.sh/uv/) on the server's machine. The Browser extension needs Chrome 116 or later. All data stays under `~/.penguin/data` — the `/data` volume in the container.

Full detail: [changelog/0.2.21/](https://github.com/Prism-Shadow/penguin-harness/tree/main/changelog/0.2.21).
