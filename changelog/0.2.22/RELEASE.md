PenguinHarness 0.2.22 makes installing a plugin one run, from the row's **Install** to the plugin's **Open**, in a dialog that shows each step and picks up where a failure stopped. The plugin market opens as a list. Uninstalling keeps a workbench's data. An agent asked for an app builds it as a plugin package that the CLI builds, links and adds. The App Center gets a full-colour icon for every app and plugin we ship, search, a **Recently used** row and a folder for other machines' apps. A conversation on a remote machine that is out of reach covers its dock and its folders until the machine is back. A retry runs when the retry row says it does. The cost shown is the one the machine bills. The Project command policy is now off unless a Project turns it on: read **Upgrading** before you update a server that relies on it.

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
docker run -d --name penguin -p 127.0.0.1:7364:7364 -v penguin-data:/data hiyouga/penguinharness:0.2.22
```

`0.2.22` is built from this release's tag. `latest` follows changes to the image's runtime or build inputs on `main`. The example publishes the port on the host's loopback, so a fresh deployment answers only on the machine running Docker.

## Highlights

### Installing a plugin is one run, from Install to Open

Installing a plugin from the **Plugins** page now takes two presses of **Install** — the row's, then the dialog's — and ends on **Open**. Before, a market plugin with a workbench was installed on the server without a question about Agents, and had to be installed a second time to reach an Agent.

![The install dialog for Firecrawl Search over the Plugins list: its icon, the publisher Prism-Shadow, "Built in to this release v0.2.20", "Web search and page scraping via Firecrawl.", "1 Skill", and "Install to General Agent" with Change, then Cancel and Install](https://raw.githubusercontent.com/Prism-Shadow/penguin-harness-community/main/assets/blog-assets/penguinharness-0-2-22-plugin-install-en.png)

The dialog opens on one page set out like a phone's app store: the icon, the name and publisher, a source line, a short description and one muted line of what the plugin adds. **Install to** names one Agent, the General Agent or else the Agent last in use. **Change** lists the Agents, with **New blank agent** last. Choosing it makes the install create the Agent as one of its steps. The run shows its steps on a step line, each pending, running, done or failed: download the package, start its server module, hand it to a machine and wait for that machine's library, add it to each chosen Agent, and prepare its app. A failure says why at its step, **Retry** picks up there, and the log is folded behind **Show log**. The install stream sends a new `log` event, one line per thing it does; clients that do not know it skip it.

The market opens as a list, like an app store. Each row shows the plugin's icon, name, one line of description, a quiet meta line (version, how many Agents use it, an update waiting, the machine it comes from) and exactly one action: **Install**, **Open** once an Agent has it, or **Installed** for a server module that adds nothing to an Agent. One line under the header counts the updates waiting and the plugins this build cannot fully run, with **Update** and **Dismiss**. The search box, a list/cards switch and one overflow menu stay in the header, and the category tabs are the only filter. A plugin whose `penguin.compatible.penguin` range excludes this version is hidden until you pick **Show incompatible plugins** in that menu, and it still installs. A plugin without a screenshot cover wears its app icon on a field tinted with the icon's hue, on cards in the app and on the website's plugin pages.

Uninstalling a plugin from an Agent, or from the whole server, no longer deletes the data its workbenches keep, such as finished training runs and datasets. The confirmation names each data folder (`app/data/<workbench>` in the Agent's folder) with its file count and size. An **Also delete its data** box, unticked by default, deletes them when ticked. Installing the plugin again finds them. Uninstalling runs in the same dialog as installing, with its steps in reverse.

**Import plugin** installs into the library of the machine the **Plugins** page shows. Its file tab and `penguin plugin install <file.tgz>` take a package tarball as `npm pack` writes it. `penguin agent plugin add` and `penguin agent plugin rm` install and uninstall library plugins on an Agent. An Agent's copy of a plugin records the plugin's npm version, and the plugin's row on the Agent's **Plugins** tab shows it.

### The App Center: full-colour icons, search and a folder for other machines' apps

Every app and every plugin we ship has its own full-colour icon, drawn after a phone's home screen: one crafted object, large and centred, on a saturated tile with a white object or on the white tile with a vivid object. An icon's colours are its own, the same in every theme and mode. The App Center tiles, the sidebar's round marks and the bare glyphs in a dock's tabs, the dock's **+** menu and the floating launcher all come from one registry. No surface draws a letter monogram any more. An account without an avatar is a person glyph, and an app without an icon wears the default app icon.

![The App Center: Search apps, New folder, Hidden workbenches and Create with AI in the title row; Recently used with Models, AI Slides, Self-Evolution Workbench and Cost Center; then All apps with Models, Plugins, Machines, Cost Center, Self-Evolution Workbench, Terminal, AI Slides, Image Studio and Support, each on its full-colour icon](https://raw.githubusercontent.com/Prism-Shadow/penguin-harness-community/main/assets/blog-assets/penguinharness-0-2-22-app-center-en.png)

The App Center lists this server's apps and sends no request to other machines when it opens. When the Project has other machines, the grid ends with a **Remote machine apps** folder, which reads each machine when you open it and lists its apps under the machine's alias. A search box in the title row filters apps by name, in Chinese or English, folders included. Typing while the App Center has the focus starts a search; Enter opens the first match; Esc clears the box. **Recently used** is one row of up to eight apps you opened last, above **All apps**.

Each open app's row in the sidebar works like a browser tab: the × is always at its end, the menu holds **Full screen** and **Reload**, and **Reload** loads the page afresh. An app row lines up with the conversation rows below it.

### Ask an agent for an app and get a plugin package

When you ask an agent for an app, tool or page inside PenguinHarness, the `penguin-plugin` Skill builds it as a plugin package with a workbench, adds it to the Agent and leaves its tile in the App Center. Before, it wrote a bare workbench into one Agent's State. **Build New App** on the new chat page and **Create an app with AI** in the App Center ask for the new default.

The CLI covers every step, so the agent does them itself, in the desktop app too. `penguin plugin build [directory]` writes a package's `ifaces.json` with PenguinHarness's own generator, `penguin-kit build`, so the package needs no `node_modules`, no npm and no network. `penguin plugin link` accepts any kind of plugin, including a package of workbenches, Skills, hooks or MCP servers alone. The Skill's check helper gains `--sync <package_dir> <agent_id>`, which builds the package, links or uploads it, adds it to the Agent again and checks each workbench and its App Center tile. Removing the app is `penguin agent plugin rm`, which keeps the workbench's data folder unless you ask for `--delete-data`.

### A remote machine that is out of reach covers what it holds

While a conversation's machine is out of reach, the dock's panels show the same cover as the input box: the machine's alias and state, the retry row and "The panels resume once it's back." The panels stay mounted under it, so nothing reloads when the machine returns. The terminal keeps its tabs and its screen. The Files panel, an Agent's plugin file browser and the Workspace picker show the same cover instead of an error, and read the folder again once the machine is back.

A machine's retry row no longer says "Reconnecting (attempt n/5)" for close to a minute while no attempt runs. A due attempt cuts this server's own work on the machine instead of waiting behind it. An attempt that says nothing for 2 minutes ends as a failure. The page reads the machine list again when you come back to it. The cost in the header of a conversation on a machine now settles on the figure the machine records and prices, the same one `penguin cost` reports there. Under an hourly price such as DeepSeek's off-peak half price, the old estimate was about twice the bill.

### The command policy is off unless a Project turns it on

The Project's command policy, **Enable policy** on the **Security policy** tab of Project settings, is now off by default. Only `enabled = true` in the `[command_policy]` block turns it on. A block without the key, or no block at all, reads as off. New Projects are still seeded with the factory rules, with the policy off.

An existing Project whose stored policy has no `enabled` key runs with the policy off after the upgrade. With the policy off, no rule asks or refuses under any approval mode. Under `allow-all`, the factory rules' commands — such as a recursive forced `rm`, `git push --force` or `npm publish` — run without waiting for a person. A rule switched to `deny` no longer refuses. `deny-all` is unchanged. To keep the rules in force, turn **Enable policy** on. The stored rules are kept.

## Notable in this release

- **Models**: Sixteen presets: GPT-6.2 Astra and Sol, MiniMax M4, GLM-5.4, Step 5, Qwen 4 35B A3B and Gemini Nano Banana 3, across their own groups, OpenRouter, Qwen pay-as-you-go and TokenDance. TokenDance presets that the gateway also serves on a protocol that carries the thinking level now use that client. Existing Projects add the presets with **Add new models**, and **Restore defaults** applies the new TokenDance clients.
- **Chat**: A compaction is a work group of the same form as the run group, headed 压缩中 / 压缩完毕 ("Compacting" / "Compacted") with its duration, and its step count when it called tools. Its own thinking and tool calls sit directly inside it. A compaction that hands off without a full summary shows its hand-off note the moment it settles.
- **Chat**: A link in a reply to any page of the App opens that page in place, such as the workbench task link a Skill writes after it starts a training run.
- **Interface**: A conversation's dock you put away stays away when you switch back to the conversation or reload the page, until you open it.
- **Interface**: A tool opened from the conversation on screen joins that conversation's dock, instead of bringing another open page of the same Session on screen in its place.
- **Interface**: The dock's start page draws every tile as its **+** menu glyph. Tabs without a favicon in the Browser and terminal panels draw their mark in the tab's ink.
- **Interface**: The sign-in page says in one sentence where the first-login link is. The password rescue sits behind **Forgot your password?**.
- **Remote control**: A picture with words, a file with a note, or a Telegram album reaches the bound Session as one input. Feishu rich-text messages are read. A part that cannot be delivered no longer stops the whole message; the chat gets one line naming what was left out.
- **Skills**: A `deep-research` Skill in Multimodal tools plans sub-questions, searches with `penguin tools search`, reads sources with `penguin tools fetch` and hands independent questions to background subagents. It saves a Markdown report with numbered sources. Agents now use web search for lookups and keep the browser for sites you ask them to operate. The `web-design` Skill studies references and asks one round of questions before it builds. It critiques its own screenshots before it hands a page over.
- **Plugins**: Firecrawl Search is no longer preinstalled on a new Project's `default_agent`. It still ships and installs offline. The docs' Plugins page lists every built-in plugin and whether a new `default_agent` has it.
- **Plugins**: A browser plugin installed under the server's `node_modules` serves every module it imports, not only its entry. The docs, the Skills and the build messages name `penguin-kit build` as the plugin build command; `penguin-gen-ifaces` stays as its alias. The server keeps a Markdown copy of the docs in `$PENGUIN_HOME/docs`, updated as plugins, Skills and Agents change.
- **Machines**: A hot push to a machine packs only the active build's files and swaps the new manifest in only after the archive unpacks. **Reinstall** always copies the store again. A host too old for the API socket's protocol is reported as needing an upgrade instead of a revoked session.
- **Server**: A workbench UI address with malformed percent-encoding returns 404 instead of 500.
- **SDK**: The context engine reads as one loop in `packages/core/src/engine/context-engine.ts`. Every way a context closes ends in one step. `compaction_end` gained an optional `handoff: { text, trace_path? }`. An LLM object whose stream throws ends its request as `fatal` instead of escaping the run. A stop ends a Task waiting on a callback that never answers.
- **Website**: The home page answers three questions under a shorter hero line, with a Harness OS section and an RSI section, and its App Center scene draws the product's app icons. The plugin directory shows cards with category tabs. Bold that closes after full-width punctuation renders on the blog and docs. The `/rfcs` index filters by status. The README follows the home page and lists the current models.

### Upgrading

- **Command policy**: If a Project relies on its command policy, turn **Enable policy** on in its **Security policy** tab after updating, or put `enabled = true` under `[command_policy]` in its config. The setting syncs to the Project's machines.
- **Remote machines**: Update each machine on the **Machines** page, or **Update all**. A machine still on an older version deletes a workbench's data when a plugin is uninstalled, and the confirmation says so.
- **Skills**: An existing Agent keeps its installed copies of Multimodal tools and Browser automation; the **Plugins** page shows **Update available** for both until you update them.
- **Firecrawl Search**: Agents that already have it keep it. A new Project's `default_agent` installs it only when you add it from the **Plugins** page.
- **SDK embedders**: A `ContextEngine` you construct yourself with your own `buildHandoff` must take the closing `compaction_end` from the callback's second argument, because the callback now runs before that record is written. Sessions created through `Agent` need no change.
- **Plugin market documents**: A plugin entry's `cover` is ignored. Name one of the entry's own screenshots in `coverShot` for a screenshot cover.

## Requirements

Linux or macOS (x64 / arm64), or Windows 10+ (x64). On Linux, the bundled runtime and terminals need glibc 2.28 or later. The desktop app and the CLI installers bundle their own runtime. Installing from npm needs Node >= 24; the official Docker image carries its own. Running the built-in Benchmarks needs Docker with Compose v2 and [uv](https://docs.astral.sh/uv/) on the server's machine. The Browser extension needs Chrome 116 or later. All data stays under `~/.penguin/data` — the `/data` volume in the container.

Full detail: [changelog/0.2.22/](https://github.com/Prism-Shadow/penguin-harness/tree/main/changelog/0.2.22).
