---
title: "PenguinHarness 0.2.23: take control of the agent's browser, one download panel, and video in the Files panel"
date: 2026-12-16
category: news
excerpt: "Take control of the browser an agent is driving and hand it back, with the agent's mouse drawn on the page. Downloads stream, resume and show in one panel, video and audio play in the Files panel, and the composer highlights Markdown. The desktop app is an ordinary client that stops its own processes before an update, and the Task Manager collects CPU and memory only when an administrator turns it on."
---

PenguinHarness 0.2.23 is out. **You can take control of the browser an agent is driving and hand it back.** Downloads can resume after an interruption. The Files panel plays audio and video, and the composer highlights Markdown as you type. The plugin market shows app icons before you install. See **Upgrading** below for changes to download mirrors and Task Manager settings.

## Take control of the agent's browser, and hand it back

**You can take control of the browser at any time, for instance to enter a verification code or confirm a payment.** The agent’s pointer moves over the page and a label shows what it is doing. A small card floats at the top centre of the page with **Take control**. The × hides the card while the agent keeps control. Click the locked page or the icon beside the address bar to bring it back.

![The floating Take control card and the agent’s pointer in the built-in browser](/blog-assets/penguinharness-0-2-23-browser-takeover-en.png)

Once you take control, the card says "Agent is waiting" with **Hand back to Agent**. An action under way stops before its next click, key or scroll, and the agent waits instead of fighting you for the page. The browser-automation Skill tells the agent to ask you to take control for a CAPTCHA, a two-factor code or a payment confirmation. In your own Chrome, the extension blocks your input on a held tab, and the two buttons sit in its popup and on the tab's card. If you would rather share the page, turn on **Let me use the browser while the Agent drives** in **Plugins › Browser automation**; the agent cannot change that setting.

The agent's input also behaves more like a person's. A click checks that its element is visible, enabled and still, and fails with `target_covered`, naming the cover, rather than pressing whatever sits on top. Short text is typed key by key and read back. Actions settle on a quiet page instead of a fixed second, and `penguin browser wait` replaces polling loops and sleeps.

## Downloads stream, resume and show in one panel

**Every download in the Web App goes through one downloader and shows in one download panel.** That covers the Files panel, Trace exports and the workbench, Skill, theme and Agent archive exports. At most three run at once, and each row shows its progress, speed and time left. A file download streams from disk, so the 50 MB limit no longer applies to downloads.

![The floating Downloads panel shows progress for each file over the bottom-right corner of Files](/blog-assets/penguinharness-0-2-23-downloads-en.png)

Chromium browsers write files to disk as they arrive and resume interrupted transfers if the file is unchanged. If a server refuses a download, the panel shows the reason. The panel floats at the bottom right, above the composer. On a phone it spans the screen above the composer. Closing it leaves transfers running. The next download opens it again. The desktop app saves files in Downloads. You can open the file or show it in its folder from the panel.

## Video and audio play in the Files panel

**Video and audio files now play in the Files panel, in the browser's own player.** That covers `mp4`, `webm`, `mov` and the common audio formats, in the read-only file browser and an organization's cited-file preview too. The player streams the file by byte range, so you can seek in a long recording, even on a remote machine. A file the browser cannot decode says so and points to Download.

![The Files panel playing demo.mp4 in the browser's own player, paused part way with its controls, beside the list of the Workspace's files](/blog-assets/penguinharness-0-2-23-media-preview-en.png)

The file viewer also has a single **Edit** button now, in the path row, whichever view is on screen.

## The composer highlights Markdown and handles many photos

**The conversation composer highlights the Markdown in a draft as you type, and sends exactly what you typed.** Headings and strong text are drawn heavier, inline code and fenced blocks get a fill, links take the link colour, and the markers stay visible in a dimmed ink. Text such as `2*3*4` or `C:\temp\*.txt` stays as typed, because a lone `*` between letters or digits marks nothing.

![The composer with a Markdown draft: a heading, a quote with a bold word, an inline code span and emphasis, a task list item with a link, and a fenced shell block, each marker dimmed](/blog-assets/penguinharness-0-2-23-composer-markdown-en.png)

You can attach up to 20 photos per message. Each attachment uploads separately and shows its own progress. By default, the composer prepares a smaller copy of each photo off the main thread. To keep the original size and quality, turn on **Upload original images** in the **+** menu before choosing photos. Images over 3.75 MB or 8000 pixels on either side are still compressed. When you stop a turn, **Edit** beside **Retry** puts the message back in the composer to change and send again.

## The desktop app is an ordinary client, and asks for nothing at launch

**The desktop app is now a client of its server, like a browser, and the server behaves the same however it was started.** Updating the app first closes its windows and stops every process of its own installation, so a `penguin web` started from the bundled command no longer leaves the update stuck on "App Still Running". Users and Project members can now be managed in the desktop app.

The first launch asks for no administrator password: on a Mac that needs one to install the `penguin` command, a banner offers **Install 'penguin' command…** instead. A slow first start shows its current step in a small window, and a failed one explains what happened with **Retry**, **Open Log** and **Quit**.

## Also in this release

- **Models**: A new agent's output ceiling is 128000 tokens, clamped by the model's own output limit and the room left in the context window. When an endpoint's model list can't be fetched, you can type its model IDs. The thinking level picker lists only the levels the selected model can distinguish.
- **Chat**: A very long conversation with large subagents opens again, and opening a conversation reads only that conversation's usage, which made switching conversations on a large data root about five times faster. History loads by itself up to about 16 MB, then on **Load earlier**.
- **Costs**: Every cost carries at most three decimals, and a charge below a tenth of a cent reads `<$0.001`. The Cost Center gives tool requests their own overview, with each tool named in words. Penguin Go's DeepSeek models are priced on the platform's off-peak schedule.
- **Interface**: In the Task Manager, a click selects a row and an open button opens the conversation, with a **Refresh** button in the header. A terminal panel with no shell shows one **New terminal** button, and an app without artwork wears a new default icon.
- **Browser**: The new-tab start page shows each site's own icon. Installing the Browser extension asks for no site access; a cookie import asks when you allow it. In the desktop app, a web link in a conversation opens in the built-in browser; **Open links in** switches it back to the system browser.
- **Company mode**: A file a message cites opens in a preview beside the channel, and budget meters follow the organization's own warning and pause ratios.
- **CLI**: `penguin chat` says at once when its model cannot run, with the command that fixes it, and commands wait for a server that is still starting.
- **Installer**: Running the installer again after an interruption picks up where it stopped and resumes the download, and it keeps its working files out of a RAM-backed `/tmp`.
- The plugin market can show an app’s colour icon before you download the package. You can browse while the icon loads. Once you choose an Agent, **Install** downloads the package, adds it to that Agent and prepares its apps.
- In **Settings › Server › Backup & move** or with `penguin backup`, you can back up Project models and settings, the plugin list, Agents and conversations together or separately. You can restore individual parts on this server or another computer.
- **Hardening**: The Linux sandbox gives each command its own process and IPC namespaces, file routes read only inside their own folders, your own Chrome relays no network events, and dependencies moved to tar 8 and hono 4.13.24.
- **Website**: The header sets "PenguinHarness" in Sora SemiBold, and the repository now holds the logo files with a usage guide.

## Upgrading

- If an app is missing images or music, reinstall it on the same agent after upgrading PenguinHarness. This restores the bundled files and keeps your saved progress. Back up any edits to the bundled files first, as reinstalling overwrites them.
- Public npm packages and the plugin catalogue now try mirrors by default. If GitHub is slow or unreachable, the official index tries the project’s GitHub Pages copy before a download proxy. If the npm registry is unreachable, public packages can use npmmirror. Saved lists keep their order. A list cleared in an earlier version follows the new defaults. To use only the original sources, clear the mirrors in **Settings › Plugins › Plugin Sources** and save.
- **Task Manager.** CPU and memory are collected only when an administrator turns collection on, so a Linux server that showed them shows none after the update. Press **Turn on** on the Task Manager page.
- **Existing agents.** An agent created earlier keeps its stored output ceiling. **Update kernel** on its Overview tab raises it to 128000 while its runtime settings are still the old defaults.
- **TokenDance DeepSeek presets.** A Project that already lists them keeps a client that shows no thinking for them. **Restore defaults** on the Models page applies the new one.
- **Remote machines.** **Update** each machine on the **Machines** page, or **Update all**, so the browser lease, attachment uploads and seeking in a recording apply there too.
- **API clients of the desktop app.** `GET /api/me` no longer carries `desktopMode`; read `sessionVia === "desktop"`. `PENGUIN_DESKTOP_TOKEN` is ignored.

Installers are available at [penguin.ooo/download](https://penguin.ooo/download). Full details are in the [0.2.23 changelog](https://github.com/Prism-Shadow/penguin-harness/tree/main/changelog/0.2.23).
