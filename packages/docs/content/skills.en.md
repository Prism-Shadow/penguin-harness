---
title: Skills & Hooks
description: Use Skills in a chat, manage and import an agent's Skills and hook packages, write and improve your own Skills, and understand their file formats and loading.
---

A **Skill** is a set of reusable instructions that an agent reads when a task calls for it. A **hook package** is a set of scripts that the harness runs at fixed points of the agent loop. Both live in an agent's Agent State (`agent_state/skills/` and `agent_state/hooks/`). They are often installed together through a [plugin](/plugins) — see [Plugins](/plugins) to browse, install, update, import, export, or build plugins (including MCP servers, workbenches, and server plugins).

- **Want the agent to use a specific Skill?** See [Use a Skill in a chat](#use-a-skill-in-a-chat).
- **Managing or importing an agent's Skills?** See [Manage an agent's Skills](#manage-an-agents-skills) and [Import a Skill](#import-a-skill).
- **Working with hook packages?** See [Hook packages](#hook-packages) and [Import a hook package](#import-a-hook-package).
- **Writing or improving your own Skill?** See [Write a Skill](#write-a-skill) and [Improve Skills over time](#improve-skills-over-time).
- **Looking for file formats and internals?** See [How it works](#how-it-works).
- **Looking for plugins, the built-in library, workbenches, or server plugins?** See [Plugins](/plugins).

## Use a Skill in a chat

An agent sees the name and description of every installed Skill, and reads a Skill's full instructions when a task calls for it. To make sure it uses a particular Skill:

1. In the message box, select **Skills**, then select one or more Skills. You can also type `/` followed by the Skill's name to select it.
2. Type your task and send the message.

The selected Skills appear as chips above the text, and the sent message shows "Using skill: *name*". If you send the Skills without any text, the message becomes "use the *name* skill". When a message names a Skill but gives no task, the agent asks what you need before it starts.

The **Skills** menu lists only the Skills installed on the current agent, and it is unavailable while a Task is running.

**Quick start** on a plugin's card on the **Plugins** page does the same in one step: it opens a new chat draft with the Skill selected and "use the *name* skill" filled in, without sending it. See [Browse plugins](/plugins#browse-plugins).

## Manage an agent's Skills

To see the Skills installed on one agent, open **Agents**, select the agent, and open the **Skills** sub-page of the **Plugins** tab. Every Skill is listed there; select one to read its files read-only. One from a plugin shows a puzzle icon after its name, which names the plugin and highlights its row on the **Plugins** sub-page.

- Each row shows a Skill's name, short description and version, with two actions: **Export** downloads the Skill as a zip file, and **Uninstall** deletes its directory.
- **Enable skills** controls whether the agent's system prompt lists the installed Skills. With it off, the agent is not told which Skills exist, but Skills you select in a chat still work. Only the Project owner can change it and the **Skills prompt**.
- **Skills prompt** is the text that introduces the Skill list in the system prompt. Its `{{SKILL_METADATA}}` placeholder becomes one line per installed Skill.

To update a plugin's Skills, select **Update** on the plugin's row on the **Plugins** sub-page, or update it on the **Plugins** page (see [Update installed plugins](/plugins#update-installed-plugins)). Install plugins from the library on either of them.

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

## Write a Skill

A Skill is a directory under the agent's `agent_state/skills/` that contains a `SKILL.md` file and any other files the `SKILL.md` refers to.

1. Create the directory `agent_state/skills/<name>/`. The directory name is the Skill's name and must match `^[A-Za-z0-9_-]+$`.
2. In the directory, create `SKILL.md`: a frontmatter block with `name` and `description`, followed by the instructions. See the example below.
3. Add any other files the `SKILL.md` refers to, such as a `reference/` directory it links to.

```md
---
name: my-skill
description: One-line English description injected into the system prompt.
---

# My Skill

Concrete steps, boundaries and acceptance criteria...
```

The agent picks up the Skill the next time its system prompt is assembled. A directory without a `SKILL.md` is not a Skill. Because every read goes straight to the files, you can also edit an installed Skill in place.

A Skill has no icon of its own. An installed Skill or hook package shows the icon of the plugin it came from. One with no plugin icon, such as a Skill you wrote yourself, shows a book for a Skill or a hook for a hook package.

### Improve Skills over time

An agent can rewrite its own `SKILL.md` as part of a Task. Combined with Benchmark evaluation and optimization, this closes the improvement loop; see [Self-Improvement](/self-improvement). When you change a Skill, set `version` to today's date with the next sequence number.

Long Tasks can also feed their lessons back. With the `continual-learning` plugin installed, when a Task ends after more than 30 turns, its stop hook hands a condensed excerpt of the Task to a background subagent. The subagent folds the lasting findings into the relevant `SKILL.md` files; see [The Agent Loop](/agent-loop#stop-hooks).

## How it works

This section describes the file formats, progressive loading, and storage behind Skills and hook packages. For the plugin package format, MCP servers, workbenches, and server modules, see [Plugins](/plugins#plugin-file-format).

### Skill file format

A Skill's directory name is its authoritative name and must match `^[A-Za-z0-9_-]+$`; it overrides any `name` in the frontmatter.

A library `SKILL.md` has three frontmatter fields. The short descriptions live on the plugin's card.

| Field | Meaning |
| --- | --- |
| `name` | Skill name, matching the directory name |
| `description` | English one-liner injected into the system prompt |
| `version` | The Skill's own date version, `YYYY.MM.DD.N` |

The installed copy describes itself. At load time the library regenerates each Skill's frontmatter with the card's `shortDescription` and `shortDescriptionZh` added, as `short_description` and `short_description_zh`, and the Skill's own `version` kept, the same way an installed hook package's `hooks.json` is generated from its hooks contribution, and writes that into `agent_state/skills/`. Update checks read the installed frontmatter's `version`, and the Web App reads its short descriptions.

Parsing is tolerant: only `key: value` scalar lines inside the first `---` block count. A `version` that is neither `YYYY.MM.DD.N` nor the legacy `YYYY-MM-DD.N` of an older installed copy reads as empty. An empty version is older than any library version, so the library's copy counts as an update. A Skill of a plugin an admin installed may carry no `version` at all; it reads as unversioned, and its installed copy is never offered an update.

### Hook package manifest

An installed hook package is the plugin's `hooks/` directory, installed as `agent_state/hooks/<plugin>/` with a generated `hooks.json` beside the scripts. The manifest holds the plugin's identity fields (`name`; `description`, from npm's `description`; `description_zh`, from the card's `descriptionZh`), the package's own `version` (the `version` of the plugin's hooks contribution) and one command list per hook point:

```json
{
  "name": "goal",
  "description": "Goal mode: …",
  "description_zh": "目标模式：…",
  "version": "2026.09.29.1",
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
> A manifest whose `version` is a plugin version older than `2026.09.29.1` predates `user_prompt` commands running on every prompt, so its `user_prompt` commands that name no `trigger` are read as `"host"`. This keeps a `goal` package installed before then from starting a goal on every message; [updating the plugin](/plugins#update-installed-plugins) replaces it. When you edit such a package by hand, give each `user_prompt` command an explicit `trigger`, or raise the `version` when the commands should run on every prompt. This reading is kept until 0.3.0.

### Progressive loading

Skills load in two steps: the index first, the body on demand.

- The system prompt's `{{SKILLS}}` placeholder expands to the **Skills prompt**, whose `{{SKILL_METADATA}}` placeholder lists each installed Skill's name and description. Nothing is injected when **Enable skills** is off or the template has no `{{SKILLS}}` placeholder.
- The prompt tells the model to read the matching `SKILL.md` in full before it follows the Skill. There is no dedicated Skill tool: reading the body is one `read_file` or shell call; see [Tools & Approval](/tools).
- When you select Skills in a chat, the message starts with a `[use_skills]` block that lists their names. The earlier `<use_skills>` form is still recognized when old Traces are displayed.

### Installation and storage

Installed Skills live under `agent_state/skills/<name>/`, and hook packages under `agent_state/hooks/<name>/`. The files are the source of truth: every read goes straight to disk with no cache.

- Installing a Skill writes its installable `SKILL.md` (with the regenerated frontmatter), the plugin's `icon.svg`, and the other files in the Skill directory, keeping subdirectories. A Skill you write or import may include its own `icon.svg`, which is copied instead.
- Installing a hook package writes `hooks.json`, the plugin's `icon.svg`, and every file under the plugin's `hooks/`.
- Each install replaces the whole directory, so reinstalling drops files a newer version no longer ships. Reinstalling is how an installed copy is updated.
- Uninstalling deletes the whole `skills/<name>/` or `hooks/<name>/` directory.
- A running Session keeps the hook packages its current model context opened with; the next context, after a compaction or on resume, reads them again. After a hook package is installed, imported or removed through the Web App or the API, or the **Enable hooks** switch changes, the server rebuilds the agent's cached runtimes the next time they are idle, so open conversations pick up the change from their next turn.
- For how a plugin installs MCP servers into `system_config.yaml` and workbenches into `agent_state/workbenches/`, see [MCP servers in a plugin](/plugins#mcp-servers-in-a-plugin) and [Workbench plugins](/plugins#workbench-plugins).
