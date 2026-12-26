---
title: "PenguinHarness 0.2.22: plugins install in one run, full-colour app icons, and remote machines that wait under a cover"
date: 2026-12-10
category: news
excerpt: "Installing a plugin is one run from Install to Open, the plugin market opens as a list, and uninstalling keeps a workbench's data. Every app gets a full-colour icon, the App Center gains search and a Recently used row, and an agent asked for an app builds a plugin package. A remote machine that is out of reach covers its dock and folders, and the Project command policy is now off unless a Project turns it on."
---

PenguinHarness 0.2.22 is out. **Installing a plugin is now one run, from the row's Install to the plugin's Open**, in a dialog that shows each step and picks up where a failure stopped. The plugin market opens as a list, and uninstalling keeps a workbench's data. Every app and plugin we ship gets a full-colour icon, and the App Center gains search, a Recently used row and a folder for other machines' apps. An agent asked for an app builds it as a plugin package. A conversation on a remote machine that is out of reach covers its dock and its folders until the machine is back. One change needs your attention before you update: the Project command policy is now off unless a Project turns it on.

## Installing a plugin is one run, from Install to Open

**Installing a plugin from the Plugins page now takes two presses of Install, the row's and then the dialog's, and ends on Open.** Before, a market plugin with a workbench was installed on the server without a question about Agents, and had to be installed a second time to reach an Agent.

![The install dialog for Firecrawl Search over the Plugins list: its icon, the publisher Prism-Shadow, "Built in to this release v0.2.20", "Web search and page scraping via Firecrawl.", "1 Skill", and "Install to General Agent" with Change, then Cancel and Install](/blog-assets/penguinharness-0-2-22-plugin-install-en.png)

The dialog opens on one page set out like a phone's app store: the icon, the name and publisher, where the plugin comes from, a short description and what it adds. **Install to** names one Agent, and **Change** lists the others, with **New blank agent** last. The run shows its steps on a step line: download the package, start its server module, add it to each chosen Agent and prepare its app. A failure says why at its step, **Retry** picks up there, and the log waits behind **Show log**.

The market itself opens as a list. Each row has the plugin's icon, name, one line of description, a quiet meta line and exactly one action: **Install**, **Open** once an Agent has it, or **Installed** for a server module. A plugin without a screenshot cover shows its app icon on a field tinted with the icon's hue. Uninstalling a plugin no longer deletes the data its workbenches keep, such as finished training runs and datasets: the confirmation names each data folder with its size, and installing the plugin again finds them. **Import plugin** installs on the machine the page shows, and accepts a `.tgz` as `npm pack` writes it.

## The App Center: full-colour icons, search and other machines' apps

**Every app and every plugin we ship has its own full-colour icon, drawn after a phone's home screen.** Each is one crafted object, white on a saturated tile or vivid on the white tile, and its colours are the same in every theme. The App Center, the sidebar and a dock's tabs draw the same icon in their own form, and no surface draws a letter monogram any more.

![The App Center: Search apps, New folder, Hidden workbenches and Create with AI in the title row; Recently used with Models, AI Slides, Self-Evolution Workbench and Cost Center; then All apps with Models, Plugins, Machines, Cost Center, Self-Evolution Workbench, Terminal, AI Slides, Image Studio and Support, each on its full-colour icon](/blog-assets/penguinharness-0-2-22-app-center-en.png)

The App Center lists this server's apps and queries no other machine when it opens. When the Project has other machines, the grid ends with a **Remote machine apps** folder that reads them when you open it. A search box in the title row filters apps by name in Chinese or English, folders included; just start typing. **Recently used** keeps up to eight apps you opened last in one row above **All apps**. In the sidebar, each open app's row works like a browser tab, with a close button at its end and **Reload** in its menu.

## Ask an agent for an app and get a plugin package

**When you ask an agent for an app, tool or page inside PenguinHarness, it now builds a plugin package with a workbench, adds it to the Agent and leaves its tile in the App Center.** Before, it wrote a bare workbench into one Agent's State, which no other Agent or machine could install.

The CLI covers every step, so the agent does them itself, in the desktop app too. `penguin plugin build` writes the package's interfaces with PenguinHarness's own generator, with no npm and no network. `penguin plugin link` accepts any kind of plugin, and `penguin agent plugin add` puts it on an Agent. To remove the app, run `penguin agent plugin rm`; it keeps the workbench's data unless you pass `--delete-data`.

## A remote machine that is out of reach covers what it holds

**While a conversation's machine is out of reach, the dock's panels now wear the same cover as the input box.** The cover shows the machine's name, its state and the retry row. The panels stay mounted under it, so nothing reloads when the machine comes back, and the terminal keeps its tabs and its screen. The Files panel and the Workspace picker show the same cover instead of an error, and read the folder again once the machine returns.

The retry row is accurate: an attempt starts when the row says it does, an attempt that hangs for 2 minutes ends as a failure, and the page reads the machine list again when you come back to it. The cost in the header of a conversation on a machine now settles on the figure the machine bills — the one `penguin cost` reports there. Under an hourly price such as DeepSeek's off-peak half price, the old estimate was about twice the bill.

## The command policy is off unless a Project turns it on

**The Project's command policy, Enable policy on the Security policy tab of Project settings, is now off by default.** Only `enabled = true` under `[command_policy]` turns it on. New Projects still get the factory rules, with the policy off.

An existing Project whose stored policy has no `enabled` key runs with the policy off after the upgrade. Then no rule asks or refuses: under `allow-all`, commands such as a recursive forced `rm`, `git push --force` or `npm publish` run without waiting for a person, and a rule set to deny no longer refuses. `deny-all` is unchanged. To keep the rules in force, turn **Enable policy** on; the stored rules are kept.

## Also in this release

- **Models**: GPT-6.2 Astra and Sol, MiniMax M4, GLM-5.4, Step 5, Qwen 4 35B A3B and Gemini Nano Banana 3, sixteen presets in all. Existing Projects add them with **Add new models**.
- **Chat**: A compaction is a work group like the run group, headed "Compacting" or "Compacted" with its duration, and its step count when it called tools. A link in a reply to a page of the App opens that page in place.
- **Interface**: A dock you put away stays away when you switch back to the conversation or reload, and a tool you open joins the dock of the conversation on screen. The sign-in page says in one sentence where the first-login link is.
- **Remote control**: A picture with words, a file with a note, or a Telegram album reaches the Agent as one message, and Feishu rich-text messages are read.
- **Skills**: A `deep-research` Skill searches, reads sources, splits the work across background subagents and saves a report with numbered sources. Agents use web search for lookups and keep the browser for sites you ask them to operate. The `web-design` Skill asks one round of questions and critiques its own screenshots before it hands a page over.
- **Plugins**: Firecrawl Search is no longer preinstalled on new Agents, and the docs list every built-in plugin. A plugin can declare the PenguinHarness versions it works with; the market hides the others until you ask to see them, and they still install.
- **SDK**: The context engine is now one loop in one file, and `compaction_end` records the hand-off a compaction leaves.
- **Website**: The home page answers three questions under a shorter hero line, and the plugin directory shows cards with category tabs.

## Upgrading

- **Command policy.** If a Project relies on it, turn **Enable policy** on in the **Security policy** tab after updating, or put `enabled = true` under `[command_policy]` in its config. It syncs to the Project's machines.
- **Remote machines.** **Update** each machine on the **Machines** page, or **Update all**. A machine on an older version still deletes a workbench's data when a plugin is uninstalled, and the confirmation says so.
- **Skills.** Existing Agents keep their copies of Multimodal tools and Browser automation; the **Plugins** page shows **Update available** for both until you update them.
- **SDK embedders.** A `ContextEngine` you construct with your own `buildHandoff` must take the closing `compaction_end` from the callback's second argument.

Installers are available at [penguin.ooo/download](https://penguin.ooo/download). Full details are in the [0.2.22 changelog](https://github.com/Prism-Shadow/penguin-harness/tree/main/changelog/0.2.22).
