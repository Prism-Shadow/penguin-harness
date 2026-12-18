---
title: Skills & Plugins
description: Browse plugins, install Skills and hook packages on an agent, add server plugins to a Project, use Skills in a chat, and write your own.
---

A **Skill** is a set of reusable instructions that an agent reads when a task calls for it. A **hook package** is a set of scripts that the harness runs at fixed points of the agent loop. A **plugin** bundles Skills, a hook package, MCP servers, or a mix of them. The built-in plugins make up the plugin library, which the Web App's **Plugins** page lists together with [server plugins](#server-plugins), plugins that extend the server rather than an agent.

- **Looking for new abilities?** See [Browse plugins](#browse-plugins) and [Install a plugin on an agent](#install-a-plugin-on-an-agent).
- **An update is waiting?** See [Update installed plugins](#update-installed-plugins).
- **Want the agent to use a specific Skill?** See [Use a Skill in a chat](#use-a-skill-in-a-chat).
- **Keeping Skills inside a repository?** See [Project Skills](#project-skills).
- **Managing one agent's Skills and hooks?** See [Manage an agent's Skills](#manage-an-agents-skills) and [Hook packages](#hook-packages).
- **Adding a sandbox backend or another server plugin?** See [Server plugins](#server-plugins).
- **Writing your own Skill?** See [Write a Skill](#write-a-skill).
- **Looking for file formats and internals?** See [How it works](#how-it-works).

## Browse plugins

1. In the sidebar, select **Plugins**.
2. Browse the cards. Every plugin has one, a plugin of Skills and hooks and a [server plugin](#server-plugins) alike, and they are grouped by category: Office Productivity, Software Development, AI App Development, **Agent Sandbox** for the sandbox backends, and Other. Select a category's header to fold or unfold it; the page remembers which ones are folded.
3. To group the cards another way, use the select beside the search box: **Group by category** (the default), **Group by status**, **Group by content** or **No grouping**. The page remembers your choice.
4. To narrow the cards, type in the search box. Every section opens while a search is active.
5. Select a card to open its details.

Each card shows the plugin's icon, name and short description, a line in the form `v<version> · <status> · used by N agents`, and tags such as **built in**, **installed on server** for a plugin an admin installed, or **link** for a plugin linked in from a local directory (its hint names the directory), plus the category when the cards are grouped another way. The version is the plugin's npm version. The agent count, shown for a plugin with Skills, hooks or MCP servers, covers the agents in the current Project that have the whole plugin installed, or a copy the update check lists as behind. The status is an icon and a word; point at it for what it means for that plugin:

| Status | A plugin with Skills, hooks or MCP servers | A server plugin |
| --- | --- | --- |
| **Installed** | At least one agent in the Project has it | The server has installed and loaded it |
| **Update available** | An agent's copy is behind the library | — |
| **Restart to load** | — | Added; it loads when the server restarts |
| **Failed to load** | — | The server could not load it; point at the status for the reason |
| **Not on this server** | — | It runs on other machines only |
| **Available** | No agent in the Project has it | The Project has not added it |

The details open in a dialog: the version, status and tags, then **About**, with the full description and, when the plugin's package ships a README, that README. Every server plugin has one; for a package that is not on this server yet, the dialog says the README shows once it is installed. A plugin with Skills or hooks also has **Files**, a file browser: the tree on the left has one folder per Skill, with its `SKILL.md` first and its reference files after it, and a **Hooks** folder for the hook scripts; the preview on the right shows the selected file. A plugin that declares MCP servers has an **MCP servers** section after **About**: one row per server with its name, transport and target, the URL or the command, and icons you can point at — a key when the server needs vault keys, a sign-in icon when it signs in with OAuth, which this version does not support yet, and a terminal for a stdio server, with the command it runs on the server. The dialog's buttons are the card's with their words — **Install on Agent** and **Quick start** — and, for an admin, what changes the server: **Uninstall from server**, which uninstalls the plugin from every agent on the server first, and a built-in server module's **Disable server module**. Its footer has **Export**, which downloads the plugin's package as a zip. See [Import and export plugins](#import-and-export-plugins).

The two buttons at the bottom of a card:

| Button | When it appears | What it does |
| --- | --- | --- |
| **Install** | No agent in the Project has the plugin | Opens the install flow: the server first when the plugin is not on it yet, then your agents. A plugin of server modules alone has the server step only, for an admin. |
| **Installed on N Agents** | An agent in the Project has the plugin | Opens the install flow on its agents step. |
| **Update** | The current agent's install is behind the library | Updates that install. See [Update installed plugins](#update-installed-plugins). |
| **Quick start** | The plugin ships at least one Skill | Opens a new chat draft with the plugin's demo on the current agent, once it has the plugin. |

## Install a plugin on an agent

1. On the **Plugins** page, select **Install** on the plugin's card, or **Install on Agent** in its details. The install flow opens. A bar across its top shows the step it is on: 1/2, then 2/2.
2. When the plugin is not on the server yet, the first step is **Install on server**. An admin selects it; the step shows how far the install has got, and the flow moves on when it lands. Anyone else selects **Ask an admin to install**, and the flow ends there.
3. The **Install on Agents** step lists every agent in the current Project in one list, in the **Agents** page's order: this server's and each connected machine's own agents side by side, a machine's with the machine after the name, as in `[SSH: gpu-box]`. Installing on a machine's agent installs from that machine's plugin library, and the row reads what that machine answers. Next to the agent, select **Install**.

The whole plugin is installed: all of its Skills, its hook package and its MCP servers. New conversations pick it up right away. In a conversation already open, the hook package and the MCP servers apply from the next turn, and the Skills after the next compaction.

A plugin with a stdio MCP server asks before it installs on an agent that does not have it yet: the dialog shows the command that the PenguinHarness server will run whenever a session of the agent starts. An update's confirmation shows the command as well, and so does creating an agent, or hiring an employee, with such a plugin picked.

An MCP server may need values before it can connect, such as an API token. The plugin names them, and they live in the agent's [vault](/agents#vault-tab), never in the plugin or in the agent's configuration. While one is missing, the agent's row shows a key icon; point at it for the missing keys. The Project owner selects **Set up** on that row and fills in one field per key; a key the vault already holds shows as set and asks for nothing. Other members see which keys are missing and that the owner sets them. The keys can also be added on the agent's **Vault** tab. A server that signs in with OAuth shows a sign-in icon instead: this version cannot sign in yet, so the server stays unconnected. Either way the plugin counts as installed, and the server is skipped when a conversation connects.

When the agent already has an MCP server of the same name that this plugin did not install, the install is refused with the server's name and nothing is written. Rename or remove that server on the agent's **Tools** tab first.

To uninstall a plugin, point at **Installed** next to the agent, select **Uninstall**, and confirm. Uninstalling deletes the installed Skill and hook files, including any local edits, removes the plugin's MCP servers from the agent, and deletes its workbenches with their history. The workbenches' data stays in the agent's folder: the confirmation names each data folder with its path and size, and installing the plugin again finds it. To delete the data too, tick **Also delete its data** before you confirm. The server removes every part in one go; if one cannot be removed, the message names it and the rest are removed anyway. The **Plugins** sub-page of the agent's [Plugins tab](/agents#plugins-tab) has the same **Uninstall**, with the parts listed before you confirm, and installs and updates plugins on that one agent too.

Any Project member can install and update plugins. Only the Project owner can uninstall them.

Other ways to install:

- When you create an agent, pick plugins in the **Plugins** field of the **Create agent** dialog. See [Agents](/agents).
- The built-in agent `default_agent` gets the whole library when it is initialized, except plugins marked `preinstall: false`. The [Built-in library](#built-in-library) table notes which plugins are not preinstalled.
- To install a Skill or hook package from outside the library, import it on the agent's settings page. See [Import a Skill](#import-a-skill) and [Import a hook package](#import-a-hook-package).

## Update installed plugins

New versions of the built-in plugins arrive with PenguinHarness updates. An agent keeps its installed copy until you update it. When an install is behind the library, you see:

- a red dot on **Plugins** in the sidebar;
- a notice at the top of the **Plugins** page, "Changes detected: N to upgrade", with **Update now** and **Dismiss**;
- **Update** on the plugin's card when the current agent's install is behind, and an **Update** button next to the agent in the install flow's agent list.

To update:

1. Choose what to update:
   - To update every outdated plugin, select **Update now** in the notice.
   - To update one plugin on the current agent, select **Update** on its card.
   - To update one plugin on another agent, select **Update** next to the agent in the install flow's agent list.
2. Review what the update will touch, then select **Update**. For each agent, the dialog lists the Skills and the hook package whose installed version differs from the library's, with both versions. The plugin's MCP servers are listed as replaced: they carry no version, and a change to them alone never shows an update.

> [!WARNING]
> Updating reinstalls the library copy over each agent's installed Skill and hook files, and replaces the plugin's MCP servers on the agent. Any local edits are lost, so export a backup first if you need them. See [Manage an agent's Skills](#manage-an-agents-skills).

**Dismiss** hides the notice and the sidebar dot until the library version changes again. The update buttons on the cards stay.

## Use a Skill in a chat

An agent sees the name and description of every discovered Skill (project Skills in the Workspace, any explicit SDK user-home Skills, and installed Skills) except manual-only Skills marked `disable-model-invocation: true`, and reads a Skill's full instructions when a task calls for it. To make sure it uses a particular Skill:

1. In the message box, select **Skills**, then select one or more Skills. You can also type `/` followed by the Skill's name to select it.
2. Type your task and send the message.

The selected Skills appear as chips above the text, and the sent message shows "Using skill: *name*". If you send the Skills without any text, the message becomes "use the *name* skill". When a message names a Skill but gives no task, the agent asks what you need before it starts.

The **Skills** menu and `/` picker list the current agent's installed Skills together with project Skills discovered for the active Workspace, including manual-only `disable-model-invocation: true` Skills. They are unavailable while a Task is running.

**Quick start** on a plugin's card does the same in one step: it opens a new chat draft with the Skill selected and "use the *name* skill" filled in, without sending it.

### Project Skills

Skills placed inside a repository are discovered automatically when a Session runs in a persistent Workspace — no installation or copying into `agent_state/skills/` is required. Inside a Git repository (including worktrees and submodules), discovery starts at the Workspace directory and walks up through ancestor directories to the Git root; outside Git, only the Workspace directory is scanned. Temporary Workspaces skip project discovery.

Precedence runs from highest to lowest, with higher tiers winning name collisions and symlinked directories deduplicated by canonical path:

1. Within the Workspace directory: `.agents/skills`, then `.claude/skills`.
2. Each parent directory in turn up to the Git root: `.agents/skills`, then `.claude/skills`.
3. User-level `~/.agents/skills`, only when `userHomeDir` is explicitly passed to the SDK via `createAgent({ userHomeDir })`. The server never reads an ambient home directory.
4. Skills installed on the agent under `agent_state/skills/`.

Discovered external Skills stay on disk in place and are never copied into `agent_state/skills/`. Their entries in `{{SKILL_METADATA}}` carry the absolute `SKILL.md` path so the agent reads that file directly. Setting `disable-model-invocation: true` in `SKILL.md` frontmatter omits a Skill from automatic `{{SKILL_METADATA}}` injection while keeping it available in the Web composer's **Skills** / `/` picker and explicit `[use_skills]` blocks, where the harness sends its exact absolute `SKILL.md` path and tells the model to resolve relative resources there.

In the HTTP API, `GET /api/projects/:projectId/agents/:agentId/skills?workspace=<absPath>` runs discovery for that existing absolute directory (without an ambient home) for composer pickers, while calling the route without `?workspace=` returns only installed Skills for agent management.

For example, in a repository with root Skills and a package-local manual Skill:

```text
my-repo/
├── .git/
├── .agents/skills/repo-conventions/SKILL.md
├── .claude/skills/legacy-lint/SKILL.md
└── apps/web/
    └── .agents/skills/deploy-preview/SKILL.md
```

```md
---
name: deploy-preview
description: Deploy the current branch to a staging preview URL.
disable-model-invocation: true
---

# Deploy Preview

Run `pnpm build` and publish the staging preview...
```

A Session opened in `/path/to/my-repo/apps/web` injects `repo-conventions` and `legacy-lint` into `{{SKILL_METADATA}}` with their absolute `SKILL.md` paths (if `apps/web/.agents/skills/` also defines `repo-conventions`, that nearer copy wins). `deploy-preview` stays out of automatic prompt metadata, yet shows up in the Web composer and resolves via `/deploy-preview` or `[use_skills]`, reading `/path/to/my-repo/apps/web/.agents/skills/deploy-preview/SKILL.md` in place.

## Manage an agent's Skills

To see the Skills installed on one agent, open **Agents**, select the agent, and open the **Skills** sub-page of the **Plugins** tab. Every installed Skill is listed there (project Skills live in their Workspace and are managed as repository files); select one to read its files read-only. One from a plugin shows a puzzle icon after its name, which names the plugin and highlights its row on the **Plugins** sub-page.

- Each row shows a Skill's name, short description and version, with two actions: **Export** downloads the Skill as a zip file, and **Uninstall** deletes its directory.
- **Enable skills** controls whether the agent's system prompt lists discovered Skills. With it off, the agent is not told which Skills exist, yet Skills you select in a chat still work. Only the Project owner can change it and the **Skills prompt**.
- **Skills prompt** is the text that introduces the Skill list in the system prompt. Its `{{SKILL_METADATA}}` placeholder becomes one line per discovered Skill that allows model invocation, with the absolute `SKILL.md` path appended for external Skills.

To update a plugin's Skills, select **Update** on the plugin's row on the **Plugins** sub-page, or update it on the **Plugins** page. Install plugins from the library on either of them.

### Import a Skill

You can import a Skill from outside the library in two ways. The first is recommended, because the agent reads and reviews the Skill before installing it.

To import it through a chat:

1. On the **Skills** sub-page of the **Plugins** tab, select **Import skill**.
2. In **Skill source**, enter a web page, a GitHub repository or directory, a local path, or an install command from another ecosystem, such as `npx skills add <name>`.
3. Select **Open a new chat**. A new chat opens with the prompt filled in. You can also select **Copy prompt** to use the prompt elsewhere.
4. Send the message. The agent reads the source in full, checks that it is safe, and installs the Skill. If the `skill-porting` Skill is installed, the agent follows its process.

To upload a zip file:

1. On the **Skills** sub-page of the **Plugins** tab, select **Import skill**.
2. Under **Upload a skill zip**, select **Choose zip file**. The zip must hold `SKILL.md` at its root, or exactly one top-level directory that contains `SKILL.md`.
3. If a Skill with the same name is already installed, confirm with **Overwrite**. Overwriting replaces all of its files.

A zip file can be up to 14 MB, with at most 200 files, 5 MB per file and 20 MB in total after unpacking.

## Hook packages

A hook package runs scripts at the agent loop's [hook points](/agent-loop#hooks): every time you send a message, before a tool call, and when a Task ends. For example, the `goal` plugin's hook package drives [goal mode](/goal-mode).

Hook packages usually come with a plugin from the library, but any directory under the agent's `agent_state/hooks/<name>/` that carries a `hooks.json` is one: installed from the library, imported from a zip, or written by hand, by you or by the agent itself. The directory name is the package name, and a hand-written manifest is read tolerantly; see [Hook package manifest](#hook-package-manifest).

A conversation reads the installed packages each time it opens a model context: when it starts, after each compaction, and when it resumes. A package written into the directory therefore runs in new conversations at once, and in a conversation already open from its next compaction. An install, zip import or uninstall through the Web App or the API reaches open conversations sooner, from their next turn, because the server rebuilds the agent's runtimes once they are idle.

To manage one agent's hook packages, open **Agents**, select the agent, and open the **Hooks** sub-page of the **Plugins** tab. Every hook package is listed there; one from a plugin shows a puzzle icon after its name.

- **Enable hooks** turns hooks on or off for the whole agent, not one package at a time. With it on, every Session the agent starts runs all installed hook packages. With it off, no Session runs hooks, and the packages stay installed. The change takes effect from the next turn, in open conversations too; a Task that is already running keeps its hooks unless a compaction opens a new context before the Task ends. Only the Project owner can change this switch.
- Each row shows a package's name, the hook points it runs at, its description and version, with **Export** and **Uninstall**.

### Import a hook package

To import it through a chat:

1. On the **Hooks** sub-page of the **Plugins** tab, select **Import hook**.
2. In **Hook source**, enter a URL, a GitHub repository, a local path, a description of the hook you want, or another tool's hook configuration, such as the `hooks` block of a Claude Code `settings.json`.
3. Select **Open a new chat**, or **Copy prompt**.
4. Send the message. The agent reads the source, reviews every script, and installs the package on this agent.

To upload a zip file:

1. On the **Hooks** sub-page of the **Plugins** tab, select **Import hook**.
2. Under **Upload a hook package zip**, select **Choose zip file**. The zip must hold `hooks.json` and the scripts at its root, or in exactly one top-level directory. Every command in `hooks.json` must name a file inside the zip.
3. If a package with the same name is already installed, confirm with **Overwrite**.

> [!WARNING]
> An imported hook package takes effect at once. While the agent has hooks on, its scripts run on this machine at every hook point, so import only packages you trust. They run under the conversation's [sandbox](/settings#sandbox), the same policy as the agent's commands; with the sandbox off, they have the harness's own permissions.

## Server plugins

The Plugins page views one machine at a time, this server by default. Its picker lists this server and the machines the Project reaches or names in a plugin table; when a selected machine leaves the choices, the page returns to this server. Installed includes the viewed machine's `[plugins.<machineId>]` table and the shared `[plugins]` table. Install and Remove write only that machine's own table. Shared rows are tagged **Shared by all machines** and cannot be removed on the page, including a package pinned in both tables: removing its machine-specific entry would leave it running. Agents and the API can still edit the shared table. Available lists packages neither table asks that machine to run.

The Plugins page does not offer package-global Delete plugin, which would remove the shared and other machines’ entries. Install on Agent still edits agent copies; module Remove writes only the viewed machine’s own table. Replies from a previous Project visit, including a return to the same Project, do not replace the current module snapshot.

A server plugin extends the server itself rather than an agent: it is an npm package of server modules, such as an Agent Sandbox backend. Its package has a code entry and its `ifaces.json` lists the modules; one package can carry library content beside them (see [Plugin file format](#plugin-file-format)). It is installed on the whole server and shared by every Project: a Project asks for the server plugins it needs, and the server runs every plugin that any of its Projects asks for, so what a plugin contributes is available to every Project.

On the **Plugins** page, a server plugin has a card like any other. The four Agent Sandbox backends are in the **Agent Sandbox** category: `sandbox-bwrap` for Linux, `sandbox-seatbelt` for macOS, `sandbox-wsl` for Windows, and `sandbox-dsh` for all three, which confines file writes only. `agent-state-git`, with no category, has native Git — GitHub Desktop's build, as dugite pins it — record workbench versions; the plugin includes Git for supported hosts, and where it cannot run, the server's built-in engine keeps recording them. A server plugin's details show its package name, with a button to copy it, and the package's README.

To install a server plugin:

1. Select **Install** on its card or in its details.
2. The dialog says the plugin is installed on the whole server and shared by every Project, and, in small type below, that installing reloads the server's plugins, which stops the agent runs in progress in every Project. Confirm.

To remove one, select **Remove** and confirm. The plugin leaves the Project's list, and a package installed from npm is uninstalled once no Project asks for it. Removing stops the runs in progress the same way.

A plugin that ships with PenguinHarness and provides a system app of the App Center cannot be removed or stopped. **Remove** is refused, and under **Server module requests** in [Settings › Plugins](/settings#plugins) its row reads **System app, built in**, with no **Stop**. It runs in every Project, and a server start puts it back in a Project whose config lost it.

Only admins see **Install** and **Remove**; everyone else sees the cards and their details. A plugin that ships with PenguinHarness installs without a download. A change applies without restarting the server: the server rebuilds its business surface around the new list, which is why runs in progress stop. Afterwards the card's status reads **Installed**, **Restart to load** when the server could not apply the change without a restart, or **Failed to load**, with the reason when you point at it.

The lists are the `[plugins]` and `[plugins.<machineId>]` tables of the Project's config; see [Configuration Reference](/configuration#plugins). For the routes, see [Server API](/server-api#plugin-registry-and-project-plugins), and for how the server loads plugins, see [Server Boot and Subsystems](/server-boot#re-assembly).

## Import and export plugins

Any plugin can be exported, and an admin can install more on the server: a plugin is an npm package, installed on the whole server and shared by every Project.

To export a plugin, open its details and select **Export**. The download is the plugin's package as a zip, named `<name>-v<version>.zip`, which another server imports as it is. Anyone who can open the **Plugins** page can export a plugin whose package is on this server.

To import a plugin, select **Import plugin** in the page header. Only admins see the button. The plugin goes into the library of the machine the page shows: this server, or the machine picked in the header, which the dialog's heading names. That machine fetches the link, unpacks the file and keeps the package, and the **Agent** tab opens the chat with that machine's default agent. Each tab of the dialog is one way in, and it opens on **Agent**:

- **Agent**: for a web page, a repository, a folder in a repository, a Codex or Claude Code plugin, or a description, type the source. Choose an example or enter your own source. The dialog builds a prompt for the Project's default agent. The agent reviews the package and installs it with [`penguin plugin install`](/cli#penguin-plugin). When the source is not a PenguinHarness package yet, the agent first ports it into one by the `plugin-porting` Skill of the `skill-porting` plugin, then installs the folder it built. Expand **Full prompt** to preview or copy it, or select **Open a new chat** to start a draft; nothing is sent until you send it.
- **File**: choose a zip of a plugin's package directory, such as an exported plugin, or a `.tgz` as `npm pack` writes it, such as a release's tarball. `package.json` sits at its root or in its one top-level directory, the package is built (it carries the `ifaces.json` its build writes), and it holds no `node_modules`. When the server has another version of the package, the dialog asks before replacing it. Upload only what you trust.
- **npm**: type an npm package name, which may carry a version, range or tag, such as `@scope/name` or `name@1.2.0`, and select **Install**. The server installs it from the npm registry.
- **Link**: type an https link to a git repository or a tarball, such as `https://github.com/acme/penguin-notes`, and select **Install**. The server fetches and installs it with npm, from any https address you give, internal ones included. A path, an `http:` link or a link with credentials is refused before anything runs. So is a link to a folder or a file inside a GitHub repository (`…/tree/…`, `…/blob/…`), which npm cannot install: the field offers **Ask an agent**, which takes the link to the agent tab.

Porting keeps what a PenguinHarness plugin can carry and lists the rest. The upstream skills become the package's skills, with their frontmatter reduced to `name`, `description` and a date `version`. The display name, the short description, the category, the SVG icon and the first default prompt go into the package's card. MCP servers are carried too: the Skill's `port-mcp.mjs` script turns a Codex `.mcp.json` or a Claude Code `mcpServers` map into the package's [MCP server entries](#mcp-servers-in-a-plugin). Its `write-module.mjs` script declares all of it in the package's `src/index.ts`, and the agent builds the package (`npm install`, then `npm run build`) before it installs it. A placeholder such as `<GMAIL_PUBLIC_CLIENT_ID>` and an environment variable the upstream server reads become `${KEY}` references to the vault, each listed as a key to set up; a client secret published upstream is not carried and becomes a key to set up as well; a stdio command that ships with the plugin is rooted at `${PLUGIN_ROOT}`. Commands that only point at a skill, subagents, another tool's hooks, hosted apps and images are not carried; the package's README names each of them under "Not carried". A hosted app (`.app.json`) is a ChatGPT connector id, which resolves only inside ChatGPT.

However it arrives, the package's install scripts run on the server as the server's user, as when a package is installed from npm. A stdio MCP server in the package is a command the server runs whenever a session of an agent that has it starts, under that session's [sandbox](/settings#sandbox) when one is set, and a remote MCP server is an address the server connects to; the plugin's details show both. A package under the name of a server plugin that ships with PenguinHarness is refused, and so is a package that turns out not to be a plugin; by the time a link is refused, its install scripts have already run.

A server with no npm (the desktop app's, unless Node.js is installed) installs a package that has no dependencies and no install scripts by itself: by name from the npm registry set under **Plugin Sources** and its mirrors, from a zip or a package directory, and it removes one the same way. It checks a download against the sha512 the registry pins before unpacking it, writes regular files only, and from a zip or a directory takes exactly what `npm pack` would publish, so a file your `.gitignore` or `.npmignore` leaves out, such as `.env`, stays out. There, a package that needs npm, and any link, is refused with the reason and a pointer to Node.js, which includes npm; restart PenguinHarness after installing it so it finds npm.

What happens next depends on the plugin. A plugin of Skills, hooks or MCP servers joins the library, tagged **installed on server**; install it on an agent with **Install on Agent**. A plugin of server modules is also added to the Project and loaded, which stops the agent runs in progress, as [installing a server plugin](#server-plugins) does. A plugin from a link or a file is added for the machine it was imported on only, because another machine would fetch the package's name from the npm registry and could get a different package. To run it on another machine, pick that machine in the header and import it again.

To take a plugin an admin installed off the server, open its details and select **Uninstall from server**. It is uninstalled from every agent on the server first, which the confirmation lists, then from each Project's list for this server, and then the package leaves the server and the library. Each agent's workbench data stays, with its total size in the confirmation, unless you tick **Also delete the workbenches' data**. A plugin that a Project lists for all its machines is refused until that Project's configuration drops it. A built-in plugin cannot be uninstalled from the server; a built-in server module is turned off for the Project with **Disable server module**.

## Write a Skill

A Skill is a directory containing a `SKILL.md` file and any other files the `SKILL.md` refers to. It can live under the agent's `agent_state/skills/` (installed) or in a Workspace under `.agents/skills/` or `.claude/skills/` (discovered automatically as a [Project Skill](#project-skills)).

1. Create `<name>/` under `agent_state/skills/` for an installed Skill (the name must match `^[A-Za-z0-9_-]+$`), or under `.agents/skills/` or `.claude/skills/` in your repository for a project Skill.
2. In the directory, create `SKILL.md`: a frontmatter block with `name` and `description` (plus optional `disable-model-invocation: true` for manual-only Skills), followed by the instructions. See the example below.
3. Add any other files the `SKILL.md` refers to, such as a `reference/` directory it links to.

```md
---
name: my-skill
description: One-line English description injected into the system prompt.
---

# My Skill

Concrete steps, boundaries and acceptance criteria...
```

The agent picks up the Skill the next time its system prompt is assembled. A directory without a `SKILL.md` is not a Skill. Because every read goes straight to the files, you can edit any Skill in place.

A Skill has no icon of its own. An installed Skill or hook package shows the icon of the plugin it came from. One with no plugin icon, such as a Skill you wrote yourself, shows a book for a Skill or a hook for a hook package.

### Improve Skills over time

An agent can rewrite its own `SKILL.md` as part of a Task. Combined with Benchmark evaluation and optimization, this closes the improvement loop; see [Self-Improvement](/self-improvement). When you change a Skill, set `version` to today's date with the next sequence number.

Long Tasks can also feed their lessons back. With the `continual-learning` plugin installed, when a Task ends after more than 30 turns, its stop hook hands a condensed excerpt of the Task to a background subagent. The subagent folds the lasting findings into the relevant `SKILL.md` files; see [The Agent Loop](/agent-loop#stop-hooks).

## Built-in library

The built-in plugins, by category (`PLUGIN_CATEGORIES` in `packages/core/src/plugin/categories.ts`; the library directory is the source of truth as plugins are added):

| Category | Plugin | Purpose |
| --- | --- | --- |
| Agent Self-Evolution | `rsi-workbench` | The [Self-Evolution Workbench](/self-evolution-workbench), a [workbench](#workbench-plugins) for creating, importing, evaluating and optimizing against Benchmarks, with two Skills: `benchmark-design` (design and calibrate a capability Benchmark, or import a published Benchmark package) and `agent-evaluation` (execute and score one isolated case). The RSI toolkits measure through it. Preinstalled on a new `default_agent` |
| | `default-rsi-toolkit` | The Default RSI Toolkit: the trial → reflect → improve loop in one Skill, `agent-optimization` (improve the agent from measured results), measuring through the `rsi-workbench` plugin. It was previously published as `agent-tuning`, whose other three Skills moved, under their own names, to `agent-development` and `rsi-workbench` |
| | `opro-rsi-toolkit` | OPRO, from [Large Language Models as Optimizers](https://arxiv.org/abs/2309.03409) (Yang et al., 2023): proposes instructions from the history of scored instructions and keeps the best-scoring one. Self-contained: ships its own initialization and evaluation references, plus a demo task |
| | `ape-rsi-toolkit` | APE, from [Large Language Models are Human-Level Prompt Engineers](https://arxiv.org/abs/2211.01910) (Zhou et al., 2022): induces candidate instructions from input/output demonstrations and keeps the best. Self-contained: ships its own initialization and evaluation references, plus a demo task |
| | `ace-rsi-toolkit` | ACE, from [Agentic Context Engineering](https://arxiv.org/abs/2510.04618) (Zhang et al., 2025): evolves a playbook of rules from training Traces. Self-contained: ships its own initialization and evaluation references |
| | `awm-rsi-toolkit` | AWM, from [Agent Workflow Memory](https://arxiv.org/abs/2409.07429) (Wang et al., 2024): induces workflows from successful trajectories into the agent's memory. Self-contained: ships its own initialization and evaluation references |
| | `skilladam-rsi-toolkit` | [SkillAdam](https://arxiv.org/abs/2609.08944) |
| | `skillopt-rsi-toolkit` | [SkillOpt](https://arxiv.org/abs/2605.23904): bounded Skill edits, score-based selection and cross-epoch reflection |
| | `openskill-rsi-toolkit` | Research and independent virtual verification build a library; freeze it before baseline/final Benchmark evaluation. |
| | `trace-rsi-toolkit` | TRACE, from [TRACE](https://arxiv.org/abs/2608.22793) (Wu et al., 2026): groups successful and failed trajectories by skill, refines a modular bank and measures repeat-run consistency. Ships benchmark, initialization, training, evaluation and source-bundle references; declares instruction-driven selection and retained context as adaptations |
| | `rrsi-rsi-toolkit` | RRSI, from [Regularized Recursive Self-Improvement of Agent Harnesses](https://arxiv.org/abs/2609.24972) (Xia et al., 2026): a cosine-annealed L0 edit budget bounds what one proposal may bundle and explores never-exercised components after a stall, a leakage Critic screens each candidate before any measurement is spent, a Pruner reports components whose recent best gain is non-positive as deletion targets, and Algorithm 2 admits a candidate only past a calibrated noise floor and a token-cost rule. Self-contained: ships its own initialization, proposer, critic, training, evaluation and demo-task references |
| Office Productivity | `a2ui` | Rich reply blocks — a choice, a form, steps, a callout, a Mermaid diagram, a chart drawn from data (line, area, bar, pie, scatter, histogram or gauge), or a weather, clock, countdown, metrics or system-resource widget, written as a fenced block inside ordinary Markdown, rendered by the Web App with its own components (a pick fills the composer as plain text) and shown as readable text elsewhere — with STE-style writing rules for Chinese and English, scripts that turn a weather lookup or a system snapshot into a block, and a checker script that validates and scores a draft before it is sent (preinstalled) |
| | `data-analysis` | Complete data-analysis tasks with bounded evidence inspection, explicit answer-changing decisions, native artifact handling and final output verification |
| | `use-firecrawl` | Web search and page scraping into clean markdown via the Firecrawl API |
| | `use-keenable` | Web search and page reading as markdown via Keenable: a keyless MCP server and a curl Skill, with an optional vault key for higher rate limits (not preinstalled: published from the [PenguinHarness Apps](https://github.com/Prism-Shadow/penguin-harness-apps) repository; install it from the plugin market when needed) |
| | `multimodal-tools` | The Project's models as tools, with two Skills: `multimodal-tools` (write text, read an image, search the web, fetch a page, generate an image, a video or speech, or transcribe a recording with `penguin tools`) and `deep-research` (research a question in depth: sub-questions handed to subagents, searches in the sources' own languages, primary sources read with `penguin tools fetch`, a source log, and a Markdown report with numbered sources saved in the Workspace). Agents search and read the web with it before answering from memory whenever the answer depends on the web. Preinstalled: its server module serves `penguin tools` for every Project, and each tool runs on the model bound to it in Project settings › Multimodal models |
| | `browser-automation` | Drive the agent browser with `penguin browser`, the desktop app's [Built-in Browser](/builtin-browser) or [your own Chrome](/builtin-browser#use-your-own-chrome): read pages as simplified HTML or text, act with JavaScript and trusted clicks and typing, and extract data such as Amazon orders, signed in with your own accounts. Agents use it when you ask them to work in a browser or on a site, or when a task needs your signed-in session; looking something up goes through web search instead. Preinstalled, and it carries the browser itself as well — its server module, which every Project lists, the panel and settings in the app, and the `penguin browser` command |
| | `storage` | [Settings › Storage](/settings#storage) and [`penguin storage`](/cli#penguin-storage): what the data root holds by category, Project and agent, and a review-then-delete cleanup of scratchpads, orphaned temporary workspaces and caches. Preinstalled: a server module every Project lists, the page, the command, and a Skill with which an agent tells you what takes space (it never removes anything itself) |
| | `use-bento-slides` | Bento slide decks, with the `bento-slides` Skill and the Slides [workbench](#workbench-plugins) (AI PPT): you edit a deck in Bento's editor while the agent edits the same deck, and both sides' edits are kept. The Skill also writes standalone `.bento.html` files, mapping material to charts, morph transitions and state slides (preinstalled) |
| | `humanizer` | Strip AI-writing tells from prose in any language and rewrite it into the register of books, newspapers and encyclopedias (not preinstalled: install from the library when needed) |
| | `goal` | The stop hook behind [goal mode](/goal-mode): keeps the Session working toward an objective until it is complete, blocked, or out of Token budget (preinstalled on a new `default_agent`; an existing agent installs it from the library) |
| | `plan` | Plan mode, a switch in the composer's **+** menu: while it is on, a prompt follows each message asking the Agent to settle the goal, the alternatives and the trade-offs with you before carrying the work out. No tool is restricted (preinstalled on a new `default_agent`; an existing agent installs it from the library) |
| | `continual-learning` | When a Task ends after more than 30 turns, hands its condensed excerpt to a background subagent that folds the durable findings into the agent's Skills (not preinstalled: install from the library when needed) |
| | `trace-lookup` | Look up an earlier part of a conversation in its Trace file: search for the lines a detail sits on, then read only those, for when a compaction summary or a model switch points at the Trace of the context the agent continues from (preinstalled on a new `default_agent`; an existing agent installs it from the library) |
| | `agent-company` | The whole toolkit of [company mode](/company-mode), with seven Skills: `company-setup` (create an organization with the user: one question at a time, a summary to confirm, then `penguin org create`; it never hires or files tickets), `company-employee` (the protocol every desk and ticket Session follows: trigger blocks, the ticket board, blocking, asking the board before heavy or irreversible work, channel etiquette, budgets), `company-ceo` (mission to tickets, hiring, Workspace partitioning, review, reporting to the board), `company-hr` (calendar coverage, hiring and offboarding, evaluation), `company-finance` (budgets, the daily audit, alerts and pauses), `company-research` (a research organization's authors and reviewers: freeze the evaluation harness and the metric, run the experiment loop inside a resource envelope the board approved, keep only what improves the metric, and put every claim through a reviewer who tries to break it) and `company-mirror` (a company of digital twins: one twin per real colleague, bound to that colleague's bot, relaying instead of filing tickets). The organization installs it when it creates the CEO and hires employees, and an agent that should be able to create an organization installs it from the library |
| | `penguin-support` | PenguinHarness product support, with the `penguin-support` Skill (answer product questions and troubleshoot from the official docs and source code) and a support [workbench](#workbench-plugins): a question list, a new-question dialog and conversation details with follow-ups. The default Project's built-in support agent, PenguinHarness Support, comes with it, and any other agent can install it from the library |
| Utilities | `fridge-keeper` | Track ingredients, quantities, storage locations and best-before dates. |
| | `action-minutes` | Record meeting decisions, follow up on actions and export minutes. |
| Entertainment | `tabletop-desk` | Manage a turn order, roll dice and keep scene notes. |
| | `party-charades` | Play timed charades with two teams sharing one screen. |
| | `daily-draw` | Draw a prompt each day and keep a reflection in the journal. |
| Software Development | `software-development` | Software development end to end, with two Skills: `software-engineering` (investigate, implement and validate with minimal scope) and `web-design` (design web pages and app UIs to the standard of the best products: study references, ask the user once before building about the form and a visual direction, design every state, then render and critique the result; PenguinHarness's own visual language remains one direction to choose) |
| | `use-claude-code` | Run Claude Code on a remote host over SSH: a persistent expect session, headless `-p` with the stdin fix, a tmux-driven interactive TUI and multi-turn continuity (not preinstalled: install from the library when needed) |
| AI App Development | `agent-development` | Agent development on PenguinHarness, with six Skills: `agent-initialization` (set an agent up from a requirement: its `AGENTS.md`, Skills and hooks), `penguin-sdk` (build agent/AI/RAG apps on the SDK, or connect a program to an agent over the Agent API; it asks which way first), `penguin-plugin` (build an app as a plugin package with a workbench, installed on an agent and in the App Center, or a bare workbench on one agent; build, test, share and submit a plugin package — see [Plugins](/plugins#sharing-a-plugin)), `unified-llm-api` (call model APIs through `@prismshadow/mmsp`), `penguin-config` (manage model keys, defaults and Vault secrets) and `penguin-orchestration` (drive agents, Sessions, costs and schedules from a shell) |
| | `model-development` | Model development on your own hardware, with three Skills: `llamafactory` (fine-tune), `ollama` (run local models) and `vllm` (serve behind an OpenAI-compatible endpoint) |
| | `skill-porting` | Port Skills from external sources (plugin marketplaces, skills.sh registries, GitHub repos or local folders) into the agent after review and normalization, or, with its `plugin-porting` Skill, turn a whole Codex or Claude Code plugin into a PenguinHarness plugin package and install it on the server, or, with its `agent-porting` Skill, migrate an agent from Claude Code, Codex, DeepSeek Harness, Qoder, Qwen Code or WorkBuddy into a new agent (see [Import an agent](/agents#import-an-agent)) |
| Agent Sandbox | `sandbox-bwrap`, `sandbox-seatbelt`, `sandbox-wsl`, `sandbox-dsh` | Server plugins rather than library content: the backends that confine every command an agent runs, installed on the server by an admin. See [Server plugins](#server-plugins) and [Settings](/settings#sandbox) |
| Other | `agent-state-git` | A server plugin: native Git writes workbench versions and reads them back, in place of the server's built-in engine. See [Server plugins](#server-plugins) |

## How it works

This section describes the file formats, naming and versioning rules, loading and installation behind the tasks above.

### Plugin file format

A plugin is an npm package. Its `package.json` holds npm's own fields and nothing else. What the plugin carries for an agent is declared in its `src/index.ts`: an empty class whose `@Component` decorator lists, as contributions to the server's `PluginLibraryModule`, the plugin's card, its Skills, its hook package, its MCP servers and its workbenches. The package's build writes that declaration into `ifaces.json`, which is what the server reads; it never runs the package. The content itself stays in files, at the paths the declaration names:

```text
<plugin>/
├── package.json               # npm's fields, the build script and the build's devDependencies
├── tsconfig.json              # what the build compiles: src/
├── src/index.ts               # the declaration: card, Skills, hook package, MCP servers, workbenches
├── ifaces.json                # written by the build; what the server reads
├── icon.svg                   # the plugin's icon (every built-in plugin ships one)
├── README.md                  # optional: what the details show under the description
├── skills/<name>/SKILL.md     # zero or more skills, each with its own date version
└── hooks/*.mjs                # at most one hook package: plain Node scripts
```

```ts
import { Component } from "@prismshadow/penguin-core/plugin";
import type { Plugin } from "@prismshadow/penguin-core/plugin";

@Component({
  contributes: {
    "PluginLibraryModule.cards": [
      {
        id: "goal.card",
        title: "Goal Mode",
        titleZh: "目标模式",
        descriptionZh: "目标模式：…",
        shortDescription: "Loop the session on an objective until it is done.",
        shortDescriptionZh: "让会话循环推进一个目标直到完成。",
        category: "office-productivity",
        icon: "icon.svg",
        quickStart: { prompt: "…", promptZh: "…", goal: true },
      },
    ],
    "PluginLibraryModule.hooks": [
      {
        id: "goal.hooks",
        version: "2026.10.26.1",
        path: "hooks",
        user_prompt: [{ command: "start.mjs", timeout: 60, trigger: "host" }],
        stop: [{ command: "stop.mjs", timeout: 60 }],
      },
    ],
  },
})
export class GoalPlugin {}

export default { modules: [GoalPlugin] } satisfies Plugin;
```

The build is the package's `build` script, `penguin-kit build --project tsconfig.json --out ifaces.json`: the generator ships with `@prismshadow/penguin-core`, which the package lists in its `devDependencies` beside `typescript`, and `ifaces.json` goes in its `files`. A plugin that carries only content has no code: the class has no body, and the package has no bundle and no entry point. Every value in the declaration is written out, because the server reads the table without running the package: the build refuses a constant, a spread or a computed value. After changing the declaration, build again.

npm's fields:

| Field | Meaning |
| --- | --- |
| `name` | Required. A valid npm name; the part after the scope is the plugin name and must match `^[A-Za-z0-9_-]+$` |
| `version` | Required. A release version, such as `1.2.0`: the plugin's version |
| `description` | One-line English description; without it the card says "No description" |
| `keywords` | Optional; `penguin-plugin` is the keyword to find plugins by on npm |
| `author`, `license`, `homepage`, `repository` | Optional; the details show them, and leave out the ones a package lacks |

Contributions, each entry with an `id` that starts with the plugin name (`goal.card`, `agent-development.skill.penguin-config`):

| Contribution | Entry | Meaning |
| --- | --- | --- |
| `PluginLibraryModule.cards` | the card, at most one | How the plugin appears on the Plugins page; its fields are below |
| `PluginLibraryModule.skills` | `{ name, path }` | One Skill: `path` is its directory in the package, such as `skills/a2ui`, and `name` is that directory's name. A Skill directory that no entry names is not installed |
| `PluginLibraryModule.hooks` | `{ version, path, stop, pre_tool_use, user_prompt }`, at most one | The hook package. `version` is its date version, `YYYY.MM.DD.N`, written into the installed `hooks.json`; `path` is the scripts' directory, such as `hooks`; each [hook point](/agent-loop#stop-hooks) lists its commands, `[{ command: "stop.mjs", timeout: 60 }]`, with paths relative to `path` that never leave it and timeouts in seconds. A `user_prompt` command may add `trigger`: `"prompt"` (the default) runs it on every prompt the user submits, `"host"` only when a host starts the package's flow by name |
| `PluginLibraryModule.mcpServers` | `{ name, config, setup }` | One MCP server that installing the plugin adds to an agent; see [MCP servers in a plugin](#mcp-servers-in-a-plugin) |
| `PluginLibraryModule.workbenches` | `{ name, path }` | One workbench app: `path` is its source directory, such as `workbenches/support`; see [Workbench plugins](#workbench-plugins) |

Card fields, all optional:

| Field | Meaning |
| --- | --- |
| `title` / `titleZh` | Display name; without it the card shows the plugin name |
| `descriptionZh` | Chinese description; without it the English one stands in |
| `shortDescription` / `shortDescriptionZh` | Card labels; without them the full description stands in |
| `category` | One of `rsi`, `office-productivity`, `software-development`, `ai-app-development`, or `sandbox` for an Agent Sandbox backend; a missing or unknown category lands in "Other" |
| `icon` | Path of an SVG in the package; without it, `icon.svg` at the package root, and without that the puzzle piece. The SVG must be plain — no script, event handlers, links or external references — and at most 64 KiB, or it is not shown |
| `preinstall` | `false` keeps the plugin out of `default_agent`'s preinstalled set, so it is installed only manually from the library. Leaving it out preinstalls the plugin's Agent content only. A built-in plugin that ships server modules has them listed in every Project only with an explicit `true`: each new Project lists them, and a server lists them once in the Projects it already has |
| `defaultInstall` | `true` marks the plugin as a library default: the create dialog shows it pre-selected, and `penguin agent create --default-plugins` opts into installing it (omitting the flag or passing `--no-default-plugins` leaves it out). Agents that already exist are not changed. Ignored for a plugin an admin installed on the server |
| `composerMode` | `true` offers the hook package as a switch in the chat composer's **+** menu of every Agent that has it, titled by the card: while it is on, each message the user sends runs the package's `"trigger": "host"` `user_prompt` command and its context follows the message. An agent without the package lists the switch greyed, with **Install**. Ignored without such a command |
| `quickStart` | The demo the Plugins page pre-fills into a new-chat draft: `{ prompt: "…", promptZh: "…", skills: ["…"], goal: true }` — a prompt that shows the plugin working once sent, the plugin's own skills to pre-select, and whether the draft opens in goal mode. The page never sends it; without it, quick start pre-selects the first skill |
| `references` | Links to the paper or the upstream implementation, which the website's plugin pages list |

What a package is follows from its table, not from its directories. A package whose `ifaces.json` contributes Skills, a hook package, MCP servers or workbenches is a plugin of the library. A card alone does not make one, which is why the Agent Sandbox backends, which carry cards, are [server plugins](#server-plugins) only. A package with a code entry whose table lists server modules is a server plugin, and one package can be both.

Missing means missing. Only a package without a valid `name` or `version` is refused. Any other field the package lacks shows as missing, and a field of the wrong type is dropped with a warning in the server log. A skill directory whose name does not match `^[A-Za-z0-9_-]+$` is left out with a warning, since no agent could install it, and a file in a skill directory that is not text, such as a PNG, is neither read nor installed. A plugin's `package.json` carries no PenguinHarness fields: the `penguin` block that earlier packages carried is not read, and a package that has one and no `ifaces.json` is left out of the library with a line in the server log. Port it again with the `plugin-porting` Skill.

### MCP servers in a plugin

Each `PluginLibraryModule.mcpServers` entry is one MCP server that installing the plugin adds to an agent. It has the shape of a `tools.mcpServers` entry in `system_config.yaml` (see [MCP Servers](/tools#mcp-servers)), plus an optional `setup`:

```ts
"PluginLibraryModule.mcpServers": [
  {
    id: "cloudflare.mcp.cloudflare-api",
    name: "cloudflare-api",
    config: {
      transport: "http",
      url: "https://mcp.cloudflare.com/mcp",
      headers: { Authorization: "Bearer ${CLOUDFLARE_API_TOKEN}" },
    },
    setup: [
      {
        key: "CLOUDFLARE_API_TOKEN",
        label: "Cloudflare API token",
        labelZh: "Cloudflare API 令牌",
        help: "https://dash.cloudflare.com/profile/api-tokens",
      },
    ],
  },
  {
    id: "cloudflare.mcp.notes",
    name: "notes",
    config: { command: "node", args: ["${PLUGIN_ROOT}/server/index.mjs"] },
  },
],
```

| Field | Meaning |
| --- | --- |
| `name` | Required. The server's name, which prefixes its tools as `mcp__<name>__<tool>`: a letter or digit, then letters, digits, `_` and `-`, unique in the package |
| `config` | Required. The server's configuration exactly as `system_config.yaml` writes it: the transport and its fields, and the optional `connectTimeoutMs`, `timeoutMs`, `maxOutputLength`, `permission` and `oauth` |
| `setup` | Optional. The vault keys a user sets before the server can connect: `[{ key: "…", label: "…", labelZh: "…", help: "…" }]`, where `help` is a URL or one sentence. A key the config references without a `setup` entry is asked for under its own name |

- `${KEY}` in any string value of `config`, where `KEY` is a vault variable name, is read from the agent's vault when the server connects and stays a reference in the agent's configuration. Write every secret this way: a package never carries one. A reference cannot sit in the host of `url`. See [Vault references](/tools#vault-references).
- `${PLUGIN_ROOT}` is not a vault key. Installing the plugin on an agent replaces it with the directory of the plugin's package on the server, for a stdio server whose command ships in the package.
- `config.oauth`, `{ "scopes": […], "client_id": "…", "client_secret": "${…}" }` with every field optional, says the server signs in with OAuth. This version cannot sign in yet: such a server installs, and it connects only when its `headers` carry an `Authorization` of their own, such as a token from the vault; otherwise it is skipped as sign-in required.
- An entry that is not a valid server, has a bad name or repeats a name is left out with a warning, and so is a `setup` key that nothing in the config references.

### Plugin naming and versioning

- The plugin name is its package name without the scope, and must match `^[A-Za-z0-9_-]+$`; a built-in plugin's directory carries the same name.
- A plugin built around someone else's product carries a `use-` prefix (`use-firecrawl`), so the name says what it is for rather than claiming the product.
- A self-evolution toolkit's name ends in `-rsi-toolkit` (`default-rsi-toolkit`, `ape-rsi-toolkit`), so the family reads as what it is; an algorithm toolkit's one Skill carries the plugin's name.
- A plugin's version is its npm version, the `version` of its `package.json`, which follows the release. `computer-use`, which is installed from the plugin market rather than shipped, carries its own version instead: it started at 0.1.0 and rises only when the plugin changes. Each release attaches its package to the GitHub Release and publishes that same file to npm.
- Date versions, `YYYY.MM.DD.N` (the date plus a sequence number for that day), belong to what an agent may edit locally: each Skill's `SKILL.md` carries its own `version`, and the hook package's is the `version` of its hooks contribution. Change a Skill and raise its `version`; change a hook script or the commands of the hooks contribution and raise that contribution's `version`. A change to the card needs neither. CI checks both on every pull request (`scripts/check-plugin-versions.mjs`).
- Date versions are compared by date, then by sequence number: `2026.08.29.10` follows `2026.08.29.9`. An installed copy is behind when one of its parts carries an older version than the library's same part; the update notice and buttons count it once per plugin.
- Every plugin is its own npm package, `@penguinharness/<name>`, at `plugins/<name>/` in the repository. The loader in `@prismshadow/penguin-core` reads the plugin names from the host package's dependency list, the server's, the CLI's or the desktop app's, and resolves each package through Node; core itself depends on no plugin. The desktop app declares the same packages as dependencies, and its installer packs them. At runtime the plugin files and tables are the source of truth for library content and are read on every call. In a checkout of the repository, `pnpm -r build` builds every plugin's table and `pnpm dev` builds the content plugins' first; build a plugin again after changing its `src/index.ts`.

### Skill file format

A Skill's directory name is its authoritative name and must match `^[A-Za-z0-9_-]+$`; it overrides any `name` in the frontmatter.

A library `SKILL.md` has three frontmatter fields. The short descriptions live on the plugin's card.

| Field | Meaning |
| --- | --- |
| `name` | Skill name, matching the directory name |
| `description` | English one-liner injected into the system prompt |
| `version` | The Skill's own date version, `YYYY.MM.DD.N` |

Any `SKILL.md` may also set `disable-model-invocation: true` to exclude the Skill from automatic `{{SKILL_METADATA}}` prompt injection while keeping it selectable in the Web composer and `[use_skills]`.

The installed copy describes itself. At load time the library regenerates each Skill's frontmatter with the card's `shortDescription` and `shortDescriptionZh` added, as `short_description` and `short_description_zh`, the Skill's own `version` kept, and the plugin's npm version added as `plugin_version`, the same way an installed hook package's `hooks.json` is generated from its hooks contribution, and writes that into `agent_state/skills/`. Update checks read the installed frontmatter's `version`, and the Web App reads its short descriptions and, from `plugin_version`, which release of the plugin the copy came from.

Parsing is tolerant: only `key: value` scalar lines inside the first `---` block count. A `version` that is neither `YYYY.MM.DD.N` nor the legacy `YYYY-MM-DD.N` of an older installed copy reads as empty. An empty version is older than any library version, so the library's copy counts as an update. A Skill of a plugin an admin installed may carry no `version` at all; it reads as unversioned, and its installed copy is never offered an update.

### Hook package manifest

An installed hook package is the plugin's `hooks/` directory, installed as `agent_state/hooks/<plugin>/` with a generated `hooks.json` beside the scripts. The manifest holds the plugin's identity fields (`name`; `description`, from npm's `description`; `description_zh`, from the card's `descriptionZh`), the package's own `version` (the `version` of the plugin's hooks contribution), the plugin's npm version as `plugin_version` (display only) and one command list per hook point:

```json
{
  "name": "goal",
  "description": "Goal mode: …",
  "description_zh": "目标模式：…",
  "version": "2026.09.29.1",
  "plugin_version": "0.3.0",
  "stop": [{ "command": "stop.mjs", "timeout": 60 }],
  "pre_tool_use": [],
  "user_prompt": [{ "command": "start.mjs", "timeout": 60, "trigger": "host" }]
}
```

The scripts are plain Node that uses only built-in modules, so they run wherever the harness runs. Each runs as a subprocess that reads JSON on stdin and writes a JSON answer to stdout; [The Agent Loop](/agent-loop#stop-hooks) describes the contract. Every top-level Session of the agent consults the installed hook packages at the loop's hook points. The `hooks.enabled` key in the agent's `system_config.yaml` holds the **Enable hooks** switch; when the key is absent, hooks are on.

A `user_prompt` command runs on every prompt the user submits unless it carries `"trigger": "host"`. A host-triggered command runs only when a host starts the package's own flow by name, through `Session.runUserPromptHook`. The `goal` plugin's `start.mjs` is one: the server runs it when a user starts a goal. See [User-prompt hooks](/agent-loop#user-prompt-hooks) and [Goal Mode](/goal-mode).

A package is not only what an installer writes, so a manifest is read tolerantly:

- A hook point the manifest leaves out has no commands, the same as `[]`.
- An entry without a string `command`, or whose command resolves outside the package directory, is dropped. A `timeout` that is not a positive number falls back to the default, and so does a `trigger` other than `"prompt"` or `"host"`.
- Display fields that are not strings read as empty, and the directory name is the package name whatever `name` says.
- A directory whose `hooks.json` is missing or is not a JSON object is not a hook package.

> [!NOTE]
> A manifest whose `version` is a plugin version older than `2026.09.29.1` predates `user_prompt` commands running on every prompt, so its `user_prompt` commands that name no `trigger` are read as `"host"`. This keeps a `goal` package installed before then from starting a goal on every message; [updating the plugin](#update-installed-plugins) replaces it. When you edit such a package by hand, give each `user_prompt` command an explicit `trigger`, or raise the `version` when the commands should run on every prompt. This reading is kept until 0.3.0.

### Progressive loading

Skills load in two steps: the index first, the body on demand.

- The system prompt's `{{SKILLS}}` placeholder expands to the **Skills prompt**, whose `{{SKILL_METADATA}}` placeholder lists each discovered model-invocable Skill (project, explicit SDK user-home, and installed, excluding `disable-model-invocation: true`). External Skills include their absolute `SKILL.md` path in parentheses. Nothing is injected when **Enable skills** is off or the template has no `{{SKILLS}}` placeholder.
- The prompt tells the model to read the matching `SKILL.md` in full before it follows the Skill — at its absolute path for external Skills, without copying files into `agent_state/skills/`. There is no dedicated Skill tool: reading the body is one `read_file` or shell call; see [Tools & Approval](/tools).
- When you select Skills in a chat, the message starts with a `[use_skills]` block that lists their names. If any selected Skill comes from outside `agent_state/skills/` or sets `disable-model-invocation: true`, the harness appends a resolution note with each selected Skill's exact absolute `SKILL.md` path and tells the model to resolve relative resources there. The earlier `<use_skills>` form is still recognized when old Traces are displayed.

### Installation and storage

Installed Skills live under `agent_state/skills/<name>/`, and hook packages under `agent_state/hooks/<name>/`. Discovered project and SDK user-home Skills stay in their original directories and are never copied into `agent_state/skills/`. The files are the source of truth: every read goes straight to disk with no cache.

- Installing a Skill writes its installable `SKILL.md` (with the regenerated frontmatter), the plugin's `icon.svg`, and the other files in the Skill directory, keeping subdirectories. A Skill you write or import may include its own `icon.svg`, which is copied instead.
- Installing a hook package writes `hooks.json`, the plugin's `icon.svg`, and every file under the plugin's `hooks/`.
- Each install replaces the whole directory, so reinstalling drops files a newer version no longer ships. Reinstalling is how an installed copy is updated.
- Uninstalling deletes the whole `skills/<name>/` or `hooks/<name>/` directory.
- A plugin's MCP servers are entries, not directories: installing appends them at the end of `tools.mcpServers` in the agent's `system_config.yaml`, keeping the file's comments, each with `plugin: <plugin name>` and with `${PLUGIN_ROOT}` resolved. Reinstalling first removes every entry carrying the plugin's name, so a server a newer version dropped goes too, and uninstalling removes them. An entry of the same name that the plugin does not own refuses the whole install before anything is written. The servers connect from the agent's next model context. Restoring the agent's default configuration drops them with the rest of `tools`; **Install on Agent** puts them back.
- A plugin counts as installed on an agent when each of its Skills, its hook package and each of its MCP servers are there. A server still waiting for vault keys or a sign-in does not change that.
- A running Session keeps the hook packages its current model context opened with; the next context, after a compaction or on resume, reads them again. After a hook package is installed, imported or removed through the Web App or the API, or the **Enable hooks** switch changes, the server rebuilds the agent's cached runtimes the next time they are idle, so open conversations pick up the change from their next turn.
- Besides the Web App, plugins can be installed through the SDK.

## Workbench plugins

A plugin declares a workbench with a `PluginLibraryModule.workbenches` entry, `{ name: "<id>", path: "workbenches/<id>" }`, and ships the app's `package.json`, `index.ts` and UI source files in that directory, alongside its Skills. The app's own `package.json` is the workbench's manifest, not the plugin's: it declares `penguin.modules` and a dated `penguin.version` (`YYYY.MM.DD.N`). Include `workbenches` in the npm package's `files` list. Do not ship `state.json`, dot files or `node_modules`.

Installing the plugin copies the workbench into the agent's `agent_state/workbenches/<id>/` directory, inside its Agent State, where the workbenches an agent writes for itself live too. Updates replace shipped source files and retain ticket state and history. A name already used by another plugin or a manually created workbench is refused. Uninstalling removes the workbench and its earlier versions, which are no longer listed; its data folder stays unless the uninstall asks to delete it, so installing the plugin again finds the data.

Every successful load that changes a workbench's source records a version: a commit in `agent_state.git/`, a bare git repository beside the agent's `agent_state/` that the server writes itself, so git does not have to be installed. Only the workbench's source is committed; its `state.json`, the server's `.build/` and `.harness/`, `node_modules/`, the vault and the rest of the Agent State never are. Restoring a version makes the source exactly that version and reloads it, leaving `state.json` as it is. Because the repository sits outside the Agent State, snapshots, exports and imports of the Agent State neither carry nor touch it. With git installed you can read the history, for example `git --git-dir=<agent>/agent_state.git log --oneline -- workbenches/<id>`; never commit to the repository or delete it. A version is authored by the member whose request recorded it (a restore, a reload, an import, a switch, a removal), under their display name; every other field, and every version an agent's own edit records, carries the server's Git identity, read the way git reads it (`GIT_AUTHOR_*` and `GIT_COMMITTER_*`, then `user.*` in the repository's and your global config, then `EMAIL`), or `PenguinHarness <penguin@localhost>`. The server writes these commits itself; the `agent-state-git` [server plugin](#server-plugins) has native Git write them and read versions back instead, which is faster for large workbenches. To switch a workbench off, or to restore, remove, export or import one, see [Workbenches](/agents#workbenches).

A workbench has three folders of its own, which `host.dataPaths()` returns as `{ dataDir, cacheDir, stateDir }` once it has made them. `dataDir`, `<agent>/app/data/<id>/` beside the agent's `agent_state/`, holds the files the workbench and its agent both write: the handler reads and writes them with Node's own `node:fs` (Node's modules are typed for a workbench's server code) and serves what its page needs from its own routes, and the agent edits them with its own file tools at the path the handler names. `cacheDir`, `<agent>/app/cache/<id>/`, holds files that can be made again. `stateDir` holds runtime-only files such as Unix sockets, pipes and locks, at a short path under the data root's `run/`, because a Unix socket path holds at most 103 bytes; `host.socketPath(name)` gives the path to listen on, throws naming the limit when it would be longer, and on Windows gives a named pipe (`\\.\pipe\…`) instead. A write in these folders loads nothing and records no version. Under a `workspace-write` sandbox the agent's commands can write all three, so a handler never follows a link the agent may have left there. The agent export carries `dataDir` only with **With their data**, never the other two, and removing the workbench removes all three. These are the agent level, the default. An app installed from a plugin may also ask for `host.dataPaths("server")`, shared by every copy of that plugin's workbench on this server across its Projects (a TTS model's weights, a local language model), or `host.dataPaths("machine")`, shared by every PenguinHarness of this OS user on this computer (a minimal local server). Only the handler writes those two; the agent's sandboxed commands can read them but not write them. They are never exported, never removed with a workbench, and hold nothing one Project must not see from another.

A workbench can follow the Sessions it starts while the agent works. Its page imports `../sdk/workbench.js`, a page SDK the server serves beside every workbench, and `followSession(sessionId)` reads that Session's [AMSP records](/amsp-records) with the signed-in user's access, so the answer appears as the agent writes it; `abortSession(sessionId)` stops the turn. The workbench's server code gets the same records from `host.subscribe(sessionId, listener)`. Starting turns and saving results stay in the workbench's own handler; reading results with `host.sessionResult` and polling still work. A workbench never needs an Agent API key for this.

Every tool call in a Session a workbench opens runs without asking (`allow-all`), as in a scheduled run: nobody is there to answer an ask. That suits a workbench that has its agent do work. A workbench whose Session only talks, such as a character or a game host, can choose an existing approval mode, `deny-all`, for it with `host.createSession({ approvalMode: "deny-all" })`: every tool call in that Session is denied and the model answers in text, so nothing the user types and nothing the workbench passes on can run a command. No other mode is accepted. Such a Session is archived like any other workbench Session; opened in the Web App, its approval mode can be changed there.

Workbench pages can be written in TSX with the app's own components. Put `app.tsx` beside `index.html` under `ui/`, load it in the page as `app.js`, and import from `react`, `react-dom/client` and `@prismshadow/penguin-ui`. There is nothing to install: the server type-checks the page as strictly as the workbench's server code, compiles it, and serves React and the components itself, so a page runs against the same copy that checked it, offline too. A type error, or an import of anything else, fails the load with the file and line named, and the previous version keeps serving. The exact props of every component are in `.harness/ui/`, which the server writes when it compiles the pages.

```tsx
// ui/app.tsx; ui/index.html has <div id="root"> and <script type="module" src="app.js">
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { Badge, Button } from "@prismshadow/penguin-ui";

function App() {
  const [done, setDone] = useState(false);
  return (
    <div className="status">
      <Badge tone={done ? "done" : "success"}>{done ? "Done" : "Running"}</Badge>
      <Button variant="primary" onClick={() => setDone(true)}>Mark done</Button>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
```

The components follow the user's theme, accent, font and light or dark mode by themselves. Style the page's own elements with a stylesheet of your own that reads the `--ui-*` variables; Tailwind classes on your own markup are not available.

Pages written in plain HTML and JavaScript keep working and take the app's look through `/workbench-ui.css`: its `--wb-*` variables and `wb-*` classes follow the user's theme, accent, font and light or dark mode, and `wb-badge` with a `data-tone` attribute colours a status. The `--wb-*` names are only ever added to; to restyle a page, redeclare them on `:root`. Once a workbench has a TSX page, all of its pages get the components' stylesheet instead, so convert its pages together.

A workbench page is see-through: a page that sets no background of its own shows the app's surface under it, the theme's page colour or your wallpaper, as the conversation does. For a solid page, set `body { background: var(--wb-canvas); }` (in a TSX page's stylesheet, `var(--ui-canvas)`).

A workbench page can keep its own place in the address, so a reload, a link, Back and Forward come back to it: its window carries the place as `at` (`/apps?app=<agentId>/<workbenchId>&at=…`), and so does its full page (`/app/<projectId>/<agentId>/<workbenchId>[/<tab key>]?at=…`). The page and the host trade it with the same `penguin:location` and `penguin:navigate` messages a [system app's page](/plugins#a-page-in-the-app-centers-window) uses, and the page's root carries the same `lang` and `data-project-id`. A page that posts neither message is unaffected.

The built-in `penguin-support` plugin provides the default Project's support Agent with the `penguin-support` Skill and a customer support workbench: a centered question list, a new-question dialog and conversation details with follow-ups. While a question runs, its dialog shows the answer as it is written and what the agent is doing, with a **Stop** button. A new version arrives as a plugin update; an installed copy is only replaced when you update it. It can also be installed on other Agents.

The built-in `rsi-workbench` plugin provides a new Project's `default_agent` with the `benchmark-design` and `agent-evaluation` Skills and the Self-Evolution Workbench, the app for Benchmarks: create, import and export them, evaluate an agent on them and optimize it against the scores, each task started at once as your own conversation. Its Benchmarks are the workbench's data, `app/data/benchmark/` in the Agent's folder, so each Agent it is installed on has its own. See [Self-Evolution Workbench](/self-evolution-workbench).

The built-in `use-bento-slides` plugin adds **Slides** beside chat and **AI Slides** in the App Center. Open or rename saved presentations on the opening page. You and the Agent edit the same JSON deck in the workbench’s data folder, `app/data/slides/` in the Agent’s folder. The editor preserves your pending edits when the Agent saves. Use **History** to restore a previous version, export an editable PowerPoint file, or download a self-contained Bento HTML file that you can import again.
