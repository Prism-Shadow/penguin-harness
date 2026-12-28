PenguinHarness 0.2.23 lets you take control of the browser an agent is driving and hand it back. Downloads resume after an interruption, the Files panel plays video and audio, and the composer highlights Markdown. You can preview app icons before installing and back up individual parts of a server. See **Upgrading** for the new download mirrors and Task Manager defaults.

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
docker run -d --name penguin -p 127.0.0.1:7364:7364 -v penguin-data:/data hiyouga/penguinharness:0.2.23
```

`0.2.23` is built from this release's tag. `latest` follows changes to the image's runtime or build inputs on `main`. The example publishes the port on the host's loopback, so a fresh deployment answers only on the machine running Docker.

## Highlights

### Take control of the agent's browser, and hand it back

While an agent's turn uses the browser, the tabs it uses are its own until the turn ends, the Session stops or 30 seconds pass without a command. In the built-in browser, the page no longer takes your clicks, scrolling and keys by accident: a press on it brings up the bar instead. You can take control at any time and hand it back when you are done. The agent waits meanwhile, and its browser commands answer `user_in_control`.

![The floating Take control card and the agent’s pointer in the built-in browser](https://raw.githubusercontent.com/Prism-Shadow/penguin-harness-community/main/assets/blog-assets/penguinharness-0-2-23-browser-takeover-en.png)

The agent’s pointer moves over the page and a label shows what it is doing. A small card floats at the top centre of the page with **Take control**. The × hides the card while the agent keeps control. Click the locked page or the icon beside the address bar to bring it back. Once you take control, the card says "Agent is waiting" with **Hand back to Agent**. An action under way when you take control stops before its next click, key or scroll. With **Let me use the browser while the Agent drives** on, in **Plugins › Browser automation**, nothing blocks your input. That setting is per user, and the agent cannot change it. In your own Chrome, the extension blocks your input on a held tab, and **Take control** and **Hand back to Agent** are in its popup and on the tab's card in the Browser panel. The browser-automation Skill tells the agent to ask you to take control for a CAPTCHA, a two-factor code or a payment confirmation.

The agent's input behaves more like a person's, too. A click first checks that its element is attached, visible, enabled and still, scrolls it into view and hit-tests the point. When something covers the target, nothing is pressed and the call fails with `target_covered`, naming what covers it. Text of up to 64 characters goes key by key and is read back after typing, and a field that took nothing fails the call before `--submit` presses Enter. Actions settle on a quiet page instead of a fixed second, and `penguin browser wait <selector> | --text <text> | --gone <selector>` replaces polling loops and sleeps.

### Downloads stream, resume and show in one panel

Every download in the Web App now goes through one downloader: the Files panel, the read-only file browser, Trace exports, and the workbench, Skill, hook, memory, theme and Agent archive exports. At most three run at once and the rest wait. A file download streams from disk instead of being read into memory, so the 50 MB limit no longer applies to downloads.

![The floating Downloads panel shows progress for each file over the bottom-right corner of Files](https://raw.githubusercontent.com/Prism-Shadow/penguin-harness-community/main/assets/blog-assets/penguinharness-0-2-23-downloads-en.png)

The panel floats at the bottom right, above the composer. On a phone it spans the screen above the composer. Closing it leaves transfers running. The next download opens it again. Each row shows its progress, speed and time left, with Cancel, Retry, Open, Show in folder (desktop app) and Remove, plus **Clear finished**. A refused download stays in the list with the server's status and reason. In Chromium browsers the file is written to disk as it arrives, and a dropped download resumes by `Range` when the file has not changed. In the desktop app, downloads go to the Downloads folder, including download links clicked in a workbench or a preview window.

### Video and audio play in the Files panel

Video (`mp4`, `m4v`, `webm`, `mov`, `ogv`) and audio (`mp3`, `wav`, `m4a`, `aac`, `ogg`, `oga`, `opus`, `flac`) now play in the Files panel, the read-only file browser and an organization's cited-file preview, in the browser's own player. The player streams the file by byte range, so it can seek in a long recording, including on a machine reached through the proxy. It fetches only the file's metadata until you press Play. A file the browser cannot decode says so and points to Download. `avif`, `bmp` and `ico` images preview inline too.

![The Files panel playing demo.mp4 in the browser's own player, paused part way with its controls, beside the list of the Workspace's files](https://raw.githubusercontent.com/Prism-Shadow/penguin-harness-community/main/assets/blog-assets/penguinharness-0-2-23-media-preview-en.png)

The file viewer has a single **Edit** button, in the path row next to the Preview / Source toggle, whichever view is on screen, and it always opens the source editor.

### The composer highlights Markdown and handles many photos

The conversation composer highlights the Markdown in a draft as you type. Headings and strong text are drawn heavier, emphasis slants, inline code and fenced blocks get a fill, links take the link colour, quotes are muted, and the markers themselves stay visible in a dimmed ink. The textarea is still the only editing surface, and no glyph changes width. What is sent, saved as a draft or recalled with ↑ is the typed text, byte for byte: `2*3*4`, `C:\temp\*.txt` and list numbering such as `3.` followed by `5.` stay as typed. A single `*` between letters or digits marks nothing, and `_` never marks emphasis.

![The composer with a Markdown draft: a heading, a quote with a bold word, an inline code span and emphasis, a task list item with a link, and a fenced shell block, each marker dimmed](https://raw.githubusercontent.com/Prism-Shadow/penguin-harness-community/main/assets/blog-assets/penguinharness-0-2-23-composer-markdown-en.png)

Each attachment uploads separately to `POST /api/me/uploads` and shows its own progress. You can attach up to 20 photos per message. By default, the composer prepares a smaller copy of each photo off the main thread. To keep the original size and quality, turn on **Upload original images** in the **+** menu before choosing photos. Images over 3.75 MB or 8000 pixels on either side are still compressed. When you stop a turn, its line in the conversation now offers **Edit** after **Retry**: it puts the message, its images, files and Skills, back in the composer to change and send again.

### The desktop app is an ordinary client, and asks for nothing at launch

Desktop mode and attach mode are gone. The server behaves the same whether the desktop app, `penguin server` / `penguin web`, launchd or cron started it, and the desktop app is a client of it with a `desktop` session of its own. Users and Project members can now be managed in the desktop app. Updating the app from its window or its menu first closes the windows and stops every process of the app's own installation, matched by executable path. This ends "App Still Running" and the installer's "cannot be closed" when a `penguin server` or `penguin web` from the bundled command was running. A process that will not stop ends the update with a dialog naming it.

The first launch no longer asks for an administrator password. On a Mac where installing the `penguin` command needs root, the page shows a banner with **Install 'penguin' command…** instead, and the prompt appears only after you press it. A slow first start is waited for as long as the server is working, in a small window that shows the current step. A failed start is explained in the same window, with **Retry**, **Open Log** and **Quit**, instead of an error box with a stack trace.

The Task Manager collects CPU and memory only when **Collect CPU and memory** is on, under Settings › Plugins › Task Manager. It is off by default, also on existing data roots. With it on, the figures now appear on macOS and Windows as well as on Linux, without elevation.

## Notable in this release

- **Models**: A new agent's output ceiling is 128000 tokens. Each request sends the smallest of the configured `max_tokens`, the model's own output limit (the new `max_output_tokens` field, recorded in the built-in catalog) and what the context window has left. When an endpoint's model list can't be fetched, **Add group › Import models** takes typed **Model IDs**, one per line. An imported model carries a context window of 1,000,000 tokens. TokenDance's DeepSeek presets use the `openai-responses` client, so their thinking streams and is kept. The thinking level picker lists only the levels the selected model can distinguish.
- **Chat**: A conversation of one long Task with large subagents opens again: a history page stays within its byte budget, and large subagents are read in the subagents panel. Opening a conversation reads only that conversation's usage, which made switching conversations on a data root of 6,000 conversations about five times faster. The compaction-threshold confirmation is no longer covered by the context panel. A single `~` no longer pairs into a strikethrough that swallows the bold after it. Background subagents settle in the Agents panel when they finish after a later message. The Web App loads history by itself up to about 16 MB of a conversation, then on **Load earlier**.
- **Costs**: Every cost on screen and in the CLI carries at most three decimals, and a charge below a tenth of a cent reads `<$0.001`. The cost trend chart's y axis takes its decimals from the tick step. The Cost Center's tool requests have their own overview, with each tool named in words, and nothing in the Cost Center is cut off at 1024px. The Task Manager's total cost follows the display currency. Penguin Go's DeepSeek models are priced on the platform's off-peak schedule, stored and refreshed by **Sync models**, and the sync names built-in Penguin Go models the platform's catalog does not list.
- **Interface**: In the Task Manager, a click selects a row and the open button, Enter or **Open session** opens the conversation. Statuses read as text, and **Refresh** reads the tree at once. A terminal panel with no shell left shows one **New terminal** button. A user with no Project sees an empty state with **New Project** instead of a page that loads forever. An app without its own artwork wears a new default icon, an app's window. Long help texts in the Web App, the CLI and the plugin descriptions are cut to the facts.
- **Browser**: The new-tab start page shows each site's own icon, read by the server from the site itself. Installing the PenguinHarness Browser extension asks for no site access; a cookie import asks for it when you allow the import. In the desktop app, a plain click on a web link in a conversation opens it in a new tab of the built-in browser, marked as your page rather than the agent's; **Open links in** on the browser plugin's settings page switches it back to the system browser.
- **Company mode**: Clicking a file a message cites opens it in a panel beside the channel, or in the dock's File preview tab in a desk or ticket conversation. Budget meters follow the organization's warning and pause ratios instead of 80% and 100%.
- **CLI**: `penguin chat` says at once when its model cannot run, with the `penguin config model` command that fixes it. A command waits for a server that is still starting instead of failing with 503. `penguin run` and `penguin session input -m` report a failed run as failed and exit 1. Session pickers follow recent activity and leave subagent and company Sessions out. Chinese titles and emoji take their real width in CLI tables.
- **Installer**: Running the installer again after an interruption picks up where it stopped, and the download resumes. Working files stay on disk in the install home instead of a tmpfs `/tmp`, free space is checked up front, and every slow step prints a line. On a 2 GB server, the first boot's peak memory dropped from about 2.0 GB to 1.2 GB. PenguinHarness bundles `rg` as a fallback at the end of `PATH`.
- **Machines**: Upgrading a machine whose disk already has this build restarts its server instead of sending the build again.
- The plugin market can show an app’s colour icon before you download the package. You can browse while the icon loads. Once you choose an Agent, **Install** downloads the package, adds it to that Agent and prepares its apps. A plugin tarball with large files unpacks and installs whole. Reinstalling a plugin writes only the files that changed.
- In **Settings › Server › Backup & move** or with `penguin backup`, you can back up Project models and settings, the plugin list, Agents and conversations together or separately. You can restore individual parts on this server or another computer.
- **Data**: A data root holding two folders for one Project, from a build of 0.2.18 or earlier, starts again when one of them holds no work; the untouched folder moves to `<root>/.layout-conflicts/`. New Projects get a link at their old place, so a build of 0.2.18 or earlier opens them there. Trace shards past 999 are read. Moving data on Windows with Setup keeps working when you move back to a previous folder. A resumed turn sends its tool results first, in call order.
- **Hardening**: The Linux sandbox gives each confined command its own process and IPC namespaces. Your own Chrome relays no network events of a driven tab, and the raw debugging commands refused there match those refused through a machine. Workbench pages, Session scratchpad files, the organization handbook and recalled attachments are read only from inside their own folders. Enabling or stopping a plugin's server module takes an administrator's own sign-in. After you change a Feishu binding's API domain, **Test** needs its App Secret typed again. Dependencies moved to tar 8, hono 4.13.24, KaTeX 0.19.1 and newer versions of several others.
- **SDK**: `@prismshadow/penguin-ui` adds `/primitives`, with the components in shadcn/ui's compound form, and `/icons`. The desktop app's start progress format is exported at `@prismshadow/penguin-server/start-progress`.
- **Website**: The header sets "PenguinHarness" in Sora SemiBold, and the repository's `assets/` folder holds the logo files with a usage guide. The download page drops its first-launch FAQ. Each leaderboard reads its own experiments. Five posts on agent harness design were updated.

### Upgrading

- If an app is missing images or music, reinstall it on the same agent after upgrading PenguinHarness. This restores the bundled files and keeps your saved progress. Back up any edits to the bundled files first, as reinstalling overwrites them.
- Public npm packages and the plugin catalogue now try mirrors by default. If GitHub is slow or unreachable, the official index tries the project’s GitHub Pages copy before a download proxy. If the npm registry is unreachable, public packages can use npmmirror. Saved lists keep their order. A list cleared in an earlier version follows the new defaults. To use only the original sources, clear the mirrors in **Settings › Plugins › Plugin Sources** and save.
- **Task Manager**: CPU and memory are no longer collected until an administrator turns them on, so a Linux server whose Task Manager showed them shows none after the update. Press **Turn on** on the Task Manager page, or turn on **Collect CPU and memory** under Settings › Plugins › Task Manager.
- **API clients of the desktop app**: `GET /api/me` no longer carries `desktopMode`; read `sessionVia === "desktop"` instead. `PENGUIN_DESKTOP_TOKEN` is ignored, and `/api/auth/claim` no longer redeems it: a script that drove the desktop endpoints signs in with a `desktop` session.
- **Existing agents**: An agent created earlier keeps its stored `max_tokens`. **Update kernel** on its Overview tab raises it to 128000 while its runtime settings are still the old defaults, and **Restore default configuration** always does. Built-in model rows get `max_output_tokens` once, at the next start.
- **TokenDance DeepSeek presets**: A Project that already lists `deepseek-v4.1-flash` or `deepseek-v4-flash-0731` keeps the `deepseek-official` client, which shows no thinking for them. **Restore defaults** on the Models page applies `openai-responses`.
- **Remote machines**: Update each machine on the **Machines** page, or **Update all**, so the browser lease, attachment uploads and seeking in a video or recording apply there too.
- **Browser extension**: Once the PenguinHarness Browser extension has updated, its first cookie import asks Chrome for cookie and site access when you press **Allow**.

## Requirements

Linux or macOS (x64 / arm64), or Windows 10+ (x64). On Linux, the bundled runtime and terminals need glibc 2.28 or later. The desktop app and the CLI installers bundle their own runtime. Installing from npm needs Node >= 24; the official Docker image carries its own. Running the built-in Benchmarks needs Docker with Compose v2 and [uv](https://docs.astral.sh/uv/) on the server's machine. The Browser extension needs Chrome 116 or later. All data stays under `~/.penguin/data` — the `/data` volume in the container.

Full detail: [changelog/0.2.23/](https://github.com/Prism-Shadow/penguin-harness/tree/main/changelog/0.2.23).
