---
title: "PenguinHarness 0.2.21: your own browser on remote machines, the Self-Evolution Workbench as a plugin, and a download dock"
date: 2026-12-04
category: news
excerpt: "A conversation on a remote machine uses your own browser, the agent browser takes a page size the page really becomes, the Self-Evolution Workbench ships as a built-in plugin with Benchmarks kept per Agent, plugin downloads show their bytes in one download dock, and the App Center gains a Task Manager. Plus the fixes: terminals on older Linux systems, a steadier server, and conversations on unreachable machines that stay readable."
---

PenguinHarness 0.2.21 is out. **A conversation on a remote machine now uses your own browser**: the desktop app's built-in browser, or the Chrome you paired, relayed to the machine over this server's connection. The agent browser takes a fixed page size, and the page really becomes that size. The Self-Evolution Workbench ships as the built-in plugin `@penguinharness/rsi-workbench`, with its Benchmarks kept per Agent. Plugin downloads show their bytes in one download dock and start only when you ask. The App Center gains a Task Manager. The release also carries the fixes first prepared as a hotfix: terminals open again on Linux systems with glibc older than 2.42, the server no longer exits on a socket that arrives while it starts, and a conversation on an unreachable machine stays readable. For everything new since 0.2.17, see [the 0.2.20 post](/blog/penguinharness-0-2-20).

## A conversation on a remote machine uses your own browser

**A conversation that runs on a remote machine now has a browser: the one you use on this server.** In the desktop app that is the built-in browser, or your paired Chrome when you chose it. The Browser panel lists the conversation's pages and lets you open, use and close them, as for a conversation on this computer. The machine's agents drive the same pages, and the panel shows them at work.

This server relays your browser to the machine over the ssh connection it already holds. The pages belong to the machine's conversation, in its Project's partition, and the machine's agents reach only their own pages: commands that would read your cookies or stores, or navigate anywhere but a web page, are refused on this server. Pages you open in a new conversation's draft go with it to the machine once your first message creates it there. When this server is closed, `penguin browser status` on the machine tells you to keep PenguinHarness open on the computer the machine was added from.

## The agent browser takes a page size, and the page really becomes it

**A tab of the agent browser can now be given a fixed page size, and the page is laid out at that size.** The page size button in the Browser panel's tool row offers **Fit to panel**, 1280 × 800, 1440 × 900, 1920 × 1080 and **Custom size…**; an agent uses `penguin browser resize`.

![The Browser panel in a conversation's dock with react.dev laid out at 1440 × 900 in its desktop layout and drawn at 44% on a grey ground, under the page size button's tooltip "Page size: 1440 × 900 (44%)"](/blog-assets/penguinharness-0-2-21-page-size-en.png)

The panel draws the page scaled, centred and never enlarged, so dragging or closing the dock changes only the zoom, which the button's tooltip shows alongside the size. The command answers once the page reports the new size, so a screenshot right after is at that size. With your Chrome, the extension moves the tab into a window of its own and sizes it, leaving your own windows alone. Previously, the only way was CDP emulation that left the visible page cut off at the panel's size.

## The Self-Evolution Workbench is a built-in plugin

**The Self-Evolution Workbench, formerly the Evaluation Center, now comes from the built-in plugin `@penguinharness/rsi-workbench` 0.2.1, and the in-repo Evaluation Center is gone.** It is a workbench of the default Agent, a page in an iframe opened in the App Center window like any other Agent workbench, and its two Skills, `benchmark-design` and `agent-evaluation`, come with it.

![The Self-Evolution Workbench in the App Center window of a fresh Project: Import benchmark, Create with AI and Create manually, the Create, Evaluate and Optimize steps, and the seeded Benchmarks, the Example Benchmark scored 85 above four GDPEVO Essential Train and Test sets not evaluated yet](/blog-assets/penguinharness-0-2-21-self-evolution-workbench-en.png)

Benchmarks now belong to the Agent the workbench is on, in the workbench's data folder: removing the workbench deletes them, and exporting the Agent with its workbench data carries them. On its first load the workbench seeds the example, PenguinHarness Benchmark Sec A–E and GDPEVO Essential's six Train/Test pairs from one archive in the package. A later plugin version adds only the seeds you never had, and a newer version of a seed you have shows an update icon on its card. The first start of 0.2.21 moves each Project's Benchmarks into its default Agent's workbench and leaves a link at the old place; old `/benchmark` links open the window at the same place.

## Plugin downloads show their progress in one download dock

**Installing plugins now shows its progress in one download dock at the bottom right instead of blocking the page.** The dock gives each install's reason and live byte count, groups installs by machine, folds into one progress bar, and offers **Retry**, the plugin sources or a hand-off to an agent when one fails.

![The Plugins page with the download dock open at the bottom right: "Downloading 2/3 plugins…" at 50%, @penguinharness/aurora-drift done, @penguinharness/latex-desk at 258KB/563.8KB and @penguinharness/pelican-post pending, each "Selected manually"](/blog-assets/penguinharness-0-2-21-download-dock-en.png)

The server downloads release assets itself, through its own proxy and CA settings, so installs on an npm-backed server report their bytes too. A download is cut only after 30 s without a byte and moves to the next mirror, so a large plugin on a slow link finishes. Nothing downloads unasked: creating an Agent no longer installs the library's default plugins unless you ask for them (`penguin agent create --default-plugins`), and the organization's periodic pass reports available updates instead of applying them.

## Task Manager

**The App Center has a Task Manager that lists what runs right now as a tree.** Each Agent workbench page sits above the conversations it opened and the background processes those conversations started. Each page carries the Token total of its conversations, and each process shows its CPU and memory.

![The Task Manager's tree view on the machine gpu01: 44.4k Tokens in 8 requests, 3 sessions and 1 process. The docs-preview page's session "Start docs preview server" sits above its running background command python3 -m http.server 8765, then come the weekly-report page's session and one direct session, each with its Tokens, CPU and memory](/blog-assets/penguinharness-0-2-21-task-manager-en.png)

Its Skill lets an agent read the same tree from the shell, so you can ask what is running and which process uses the most memory.

## Terminals open again on Linux

**In 0.2.19 and 0.2.20, every terminal on a Linux system with glibc older than 2.42 failed with `terminal_spawn_failed`.** That covers Debian 12 and 13, Ubuntu up to 25.04, and RHEL 8 and 9. The failure was reported in [#1900](https://github.com/Prism-Shadow/penguin-harness/issues/1900). node-pty compiles its Linux binding when it is installed, and the release shipped the copy its `ubuntu-latest` runner compiled. That runner had moved to Ubuntu 26.04. Its glibc gives `cfsetispeed` and `cfsetospeed` new symbol versions, so the binding needed GLIBC_2.42. The Linux desktop app carried the same binding, and the install image the desktop app pushes to machines carried no Linux binding at all.

Both Linux bindings, x64 and arm64, are now built in a `manylinux_2_28` container and need glibc 2.28, the same floor as the bundled Node. The Linux tarballs, the npm package's carried store, the desktop app's own node-pty and the install image it pushes to machines all carry both. Systems with glibc 2.28 to 2.33, such as RHEL 8 and Debian 11, get terminals too: through 0.2.18 the binding needed 2.34, and the machine check no longer warns that terminals need it.

The release now checks this on what it ships. `scripts/check-native-glibc.mjs` reads the symbol versions of every Linux `*.node` in the payload tarballs, the npm package's carried store and the desktop app. It fails the release, the desktop build and CI's npm packaging when one needs a glibc newer than 2.28 or when an expected binding is missing.

## A conversation on an unreachable machine stays readable

**While the machine a conversation lives on is out of reach, its state now covers that conversation's input box instead of standing at the top of the conversation.** The transcript stays readable where you left it, and what you typed stays under the cover. The cover names the machine and its state, with **Retry now** and **Stop retrying** while it reconnects, and **Retry** and **Go to Machines** once retrying stops. A last line says messages can't be sent until the machine is back and that what you typed is kept.

![The end of a real glm-5.3-flash conversation on the machine Office, still readable, and its input box covered by "The server on Office isn't responding" with Retry and Go to Machines, over the note that the conversation shown is from the last sync, messages can't be sent until it's back, and what you've typed is kept](/blog-assets/penguinharness-0-2-21-offline-machine-en.png)

When the machine drops while the conversation is open, the transcript keeps its scroll position and turns read-only. The input box keeps its text, attachments and picked Skills. Opening such a conversation no longer retries without end: after five retries that move nothing (1, 2, 4, 8 and 16 s), the page shows this server's cached copy, and reopening the conversation does not start a new round. When the machine is back, the page reads the live history again by itself, without polling, and the input box returns.

## Also in this release

- **Server**: A socket that arrived while the server was starting or swapping its running modules could end the process. Until startup has finished, the server answers every request with 503 and `retry-after`, and closes a WebSocket handshake at once with 1013 (Try Again Later). A malformed WebSocket request could stop a running server; it is now refused with 400.
- **Remote control**: A QQ bot carries images, files and voice messages in both directions; a voice message arrives as QQ's own transcript. Images and files sent to WeChat no longer fail with "the upload URL was not returned", and arrive viewable.
- **Chat**: Session ids in conversation text, tool output and Markdown are links that open that conversation.
- **Interface**: **Memory** opened from a conversation's **Shortcuts** menu loads again. The **Browser** panel opens its first tab by itself. Closing the last tab in a dock leaves it on its start page, with everything its **+** menu offers as App Center tiles.
- **Workbenches**: An Agent workbench window or full page keeps its place inside the page in the address (`at`), so Back, Forward, a pasted address and full screen return to it.
- **Models**: Gemini Nano Banana 2.1 joins the Penguin Go group; existing Projects add it with **Add new models**.
- **Plugins**: Every contributed surface is an iframe page; the `builtin` renderers were removed. A plugin card can name an onboarding workbench that opens after the plugin is installed on an Agent.
- **Docs**: The docs site has an API reference generated from the source, at `penguin.ooo/docs/reference/`.
- **Interface**: The dock's **+** menu no longer lists **Hide launcher**, opening an app no longer highlights the **App Center** row, and a notice that wraps keeps its tone dot on the first line.

## Upgrading

- **Remote machines.** First update the desktop app or server they were added from. Then **Update** each machine on the **Machines** page, or **Update all**. A machine gets your browser — and, on Linux, working terminals — once it runs 0.2.21.
- **Linux desktop app.** Update the app from its About dialog. A `.deb` install updates through the package manager.
- **Linux server or CLI install.** Run `penguin update`, or the install script again. npm installs and the Docker image compile node-pty where they are installed and were not affected.
- **Self-Evolution Workbench.** The move happens at the first start. If an administrator installed `@penguinharness/rsi-workbench` from the plugin market before upgrading, that copy shadows the built-in one: stop the server, delete `<root>/plugins/node_modules/@penguinharness/rsi-workbench` and its line in `<root>/plugins/package.json`, and start the server again. A Benchmark whose id the target already holds stays where it is, and a log line names it.
- **HTTP API.** `/api/projects/:projectId/benchmarks…` was removed; call `/api/projects/:projectId/agents/default_agent/workbenches/benchmark/api/benchmarks…` instead.
- **Plugin authors.** A workbench tab, server page or Agent settings tab that names a `builtin` renderer no longer loads; contribute an iframe page instead.
- **Scripts that create Agents.** `penguin agent create` installs the library's default plugins only with `--default-plugins`.

Installers are available at [penguin.ooo/download](https://penguin.ooo/download). Full details are in the [0.2.21 changelog](https://github.com/Prism-Shadow/penguin-harness/tree/main/changelog/0.2.21).
