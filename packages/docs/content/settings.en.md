---
title: Settings
description: The eight pages of Settings, from appearance, chats and your account to what agents may do, storage and backup, and, for an admin, the server.
---

**Settings** holds what belongs to neither a Project nor an agent: how the app looks and behaves for you, your account, what agents may do, the space your data takes, and, for an admin, the server.

## Open Settings

1. At the bottom of the sidebar, select your user row, or your avatar when the sidebar is collapsed. The account menu opens.
2. Select **Settings**.

Ctrl+, (⌘, on a Mac, in the desktop app) opens it too.

## How Settings is organized

Settings has eight pages, by purpose. On a phone, the list of pages comes first and opens each one.

| Page | Who sees it | What it holds |
| --- | --- | --- |
| [Appearance](#appearance) | Everyone | Theme, light or dark, accent, font size, background, fonts |
| [Chat & notifications](#chat-notifications) | Everyone | How much of the work shows, how messages are sent, notifications |
| [Keyboard](#keyboard) | Everyone | The key of every command |
| [Account & users](#account-users) | Everyone, as **Account** for a member | Avatar, nickname, password; for an admin, the users and company mode |
| [Agent access](#agent-access) | Everyone; an admin changes the default | What agents may do in a new conversation, and the browser they use |
| [Storage & backup](#storage-backup) | Everyone, as **Storage** for a member | The space your data takes, archived chats, imports; for an admin, the backup |
| [Server](#server) | Admin only | Proxy, speed test, Agent API, limits |
| [General & updates](#general-updates) | Everyone | Language, the desktop app's tray icon, updates, links and licenses |

What fewer people need is folded under **More** or **Advanced** at the end of a page; the fold's title says what is in it.

**Search**, above the pages, finds a setting by its name or by another word for it, in English and Chinese. It also finds what moved: an old page's name leads to where its settings are now, and a link to an old page still opens the right place. See [Moved out of Settings](#moved-out-of-settings) for what has a place elsewhere.

A switch or a choice applies the moment you make it. What you type, such as your nickname or the proxy address, waits for **Save**, which appears with **Reset** once the text differs from what is stored.

Every personal preference is saved to your account, so another browser or the desktop app has them as soon as you sign in. Each browser also keeps a copy, so the app opens in your theme straight away. Your unsent drafts follow the account the same way. What stays in each browser is that screen's own view: panel widths, the dock, sidebar and group folds, where the shortcuts launcher rests, and the notices you closed there. Sidebar transparency stays on its Mac, and the tray icon on its computer.

A heading such as **Everyone on this server** marks what an admin changes for all users.

## Appearance

A small picture of the app at the top shows each choice as you make it. **Undo changes** takes back what you changed since you opened the page.

| Setting | What it does |
| --- | --- |
| **Theme** | The look of the whole app. **Make or import** starts a theme of your own from the one in use, or takes a theme file. |
| **Mode** | Light, dark, or as your system has it. |
| **Accent** | The color of buttons and selections. |
| **Font size** | The size of the interface's text. |
| **Background** | A picture behind the app: one that ships with it, or yours (PNG, JPEG or WebP, up to 20 MB). With one chosen, you set its transparency, display and alignment. |
| **Sidebar transparency** | How much of the desktop shows through the sidebar. Only in the desktop app on a Mac. |
| **Fonts** | The Latin, Chinese and code fonts. You can bring a font of your own. |

Under **More**:

- **Terminal theme**: the terminal follows the app by default. Set it to light or dark for prompts and TUIs made for one of the two.
- **Theme packs**: the packs this server offers. An admin imports and removes them there.

## Chat & notifications

A short conversation at the top shows what the choices do.

| Setting | What it does |
| --- | --- |
| **How much of the work shows** | **Compact** (default) shows only the current step; open it to see the others. **Standard** lists every step as it runs. **Expanded** also opens the thinking and the results. |
| **Send with** | Whether Enter sends a message, or Ctrl+Enter (⌘Enter on a Mac), with Enter for a new line. |
| **Mid-run send mode** | What a message does while a Task runs: **Steer** the run (default), **Queue** until it ends, or **Interrupt** it. See [Chat](/chat#steer-queue-or-interrupt). |
| **Upload original images** | Pictures upload in their full size and quality instead of at most 2000 pixels on the long edge. Off by default. |
| **Shortcuts launcher** | The round button at the conversation's right edge that fans out shortcuts to the panels and the terminal. The fan's **Hide launcher** turns it off too. |
| **Open links in** | Where a click on a conversation's web link opens it. Only in the desktop app, while your agents use the built-in browser. |
| **Task completion notifications** | A system notification when a Task finishes while the window is in the background. Selecting it opens the conversation. Archived conversations stay silent. |

Under **More**, **Tool short names** has tool cards call built-in tools by a short name (`read_file` reads as "read"). Hover a short name to see the tool's own. Every other tool, MCP tools included, and the Trace panel always use the tool's own name.

> [!NOTE]
> The notifications switch is saved to your account, but each browser and each computer has to allow notifications on its own. The line under the switch says where you stand, and **Try it** shows a notification. After a refusal, only the browser's or the system's own settings can allow them again.

## Keyboard

The page lists every command you can rebind, by group, each with its current key combination as your platform writes it: ⌥⌘S on a Mac, Ctrl+Alt+S elsewhere. The defaults are listed under [Keyboard shortcuts](/chat#keyboard-shortcuts) in Chat.

1. Select the combination on a row. The button waits for a new one.
2. Press the new combination. Esc cancels, and Backspace or Delete clears the binding. A combination needs Ctrl or Alt (⌘ or ⌃ on a Mac) unless it is an F key: Shift alone, and Option alone on a Mac, is typing.

A changed row gets a **Restore default** button, and **Reset all** restores every row at once. A change applies at once in every tab of this browser; your other browsers and the desktop app pick it up the next time they load. Bindings are kept per platform, so a Mac and a Windows machine each have their own.

As soon as a binding is set, the line under its row says what stands in its way:

- Another command on the same combination: which of the two fires.
- A combination the browser keeps for itself, such as Ctrl+W or ⌘W: it only works in the desktop app. This note is amber.
- In the desktop app, a combination its menu also carries: the binding overrides that menu item.
- A combination the browser also uses, such as Ctrl+P or ⌘P for printing: in a browser tab, the binding takes over that browser function.

Bindings are shared by your browsers and the desktop app, so the browser's notes show in the desktop app too. No default sits on a combination the browser keeps. Save keeps Ctrl+S / ⌘S and takes over the browser's Save Page while an editor has focus, so its row carries a note; on a Mac so do the two rows whose defaults Chrome also uses, ⌥⌘P and ⌥⌘N.

## Account & users

A member's page is called **Account** and holds only their own things.

### Change your avatar

1. Under **Profile**, select **Change avatar**.
2. Choose a PNG, JPEG or WebP image.

The avatar applies at once. It is cropped to a square around its center. **Restore default** puts the default picture back, after a question.

### Change your nickname

1. In **Nickname**, enter 1–32 characters. A Chinese name may have 32 characters too.
2. Select **Save**.

The sidebar and your chats show the nickname; saved blank, they show your username. Your username stays visible at the head of the account menu and in the **Users** list.

### Change your password

1. Under **Sign-in**, select **Change password**.
2. In **Current password**, enter your current password. This field is not shown after a first-login link sign-in.
3. In **New password**, enter the new password (at least 8 characters).
4. In **Confirm new password**, enter it again.
5. Select **Save**.

The row is there only where a password exists to change. The desktop app signs its own window in and has no password, so it has neither this row nor **Sign out**. A browser signed into the same server with a password has both.

> [!NOTE]
> A session signed in through the first-login link can set a password without entering the current one, because that account has never had a password anyone saw.

### Users

An admin sees the server's users here, and adds them, resets their passwords and deletes them.

### Add a user

1. In the **Add user** row under **Users**, select **Create**.
2. Enter a **Username** (2–32 characters: a lowercase letter first, then lowercase letters, digits and underscores) and an **Initial password** (at least 8 characters).
3. Select **Create**.

The new user gets a default Project named `<userId>-default_project`. A user who is still on an initial password carries an **initial password** badge.

### Reset a user's password

1. Under **Users**, open the user's "…" menu and select **Reset password**.
2. Enter a new **Initial password** and select **Save**.

The reset signs the user out of every sign-in session. They must sign in again with the new password.

### Delete a user

> [!WARNING]
> Deleting a user also deletes every Project they own, data directories included. It cannot be undone.

1. Under **Users**, open the user's "…" menu and select **Delete**.
2. In the dialog, select **Delete**, then **Confirm**.

Users with the Admin role have no delete action, and the server refuses to delete the built-in admin.

### Company mode

- **Open to everyone on this server** is an admin's, and off until an admin turns it on. Turning it off asks first: it stops the organization scheduler and every organization route, and hides company mode for everyone. Organizations on disk are kept; turning it on again makes up for no missed trigger.
- **Show in my Project menu** is your own, and is there while the first is on. Off hides **Company** under **Work mode** in your Project menu and nothing else.

> [!NOTE]
> Company mode is a beta. See [Company mode](/company-mode).

## Agent access

A table at the top says what agents may do in a new conversation. Each row is a permission, such as changing files in the workspace, going online or running commands; each column is one default permission. A cell says yes, no, or **Asks**: the agent may, once you said yes.

An admin selects a column to make it the default for everyone's new conversations. If that lets agents do more, a question first says what. Everyone else sees the default that holds for them. Existing conversations keep theirs; you change a single one with the permission button under its message box.

If the default needs a sandbox and this machine has none that works, a warning at the top says that agents can't run any command, and what puts it right.

### Browser

- **Browser agents use**: in the desktop app, the built-in browser or your own Chrome. On any other server there is only Chrome.
- **Let me use the browser while the Agent drives**: off, the page takes no clicks or keys from you until you select **Take control**.
- **Paired Chromes**: the Chromes you connected. Connect another, or revoke one.
- **Allow Chrome extension connections**: an admin's, for every user of the server.

See [Built-in browser](/builtin-browser).

### Sandbox

An admin finds the sandbox under **Advanced**: its switch, the presets the table above offers, the temporary folder, masked paths and a page for each sandbox backend. It sets the policy a new Session is confined under. One policy governs the commands the agent runs, the hook scripts its Session runs, the MCP Servers it starts over `stdio`, and the file tools (`read_file`, `edit_file`, `write_file`):

- **Sandbox**: the switch. Off (a fresh install), a new Session has full file and network access and is held only by its approval mode, and the composer's permission menu lists the approval modes alone. While it is off, only the switch shows: the presets, the folder settings and the notices come back when it is turned on, as they were.
- **Presets**: the table of what the permission menu offers, one row per preset: its **Name**, **Files** (**Full access**, **Workspace write only** or **Read-only**), **Network** (**Full access**, **Localhost only** or **No network**) and **Ask mode**, and an **Action** group: a pin for whether the menu lists it, a drag handle, and a "…" menu with **Set as default** and, on presets you added, **Delete**. The default row reads "(Default)" after its name, and each name's "?" says what the row is for — for a preset you added, or a built-in one whose values you changed, what each of its values does. Each header's "?" says what the column (or each icon) means. Drag a row's handle (or press the arrow keys on it) to reorder; the order is the menu's. **Add preset** adds a row; only added rows can be deleted, and not while they are the default. **Workspace write only** allows writes to the Session's Workspace, its scratchpad (the plan file, a goal's state file, attachments) and the temporary folder; **Read-only** allows the temporary folder only. The network level applies to the image URLs `read_file` fetches too, and **Localhost only** needs a backend that can enforce it. The default row is the one a new Session starts from while the switch is on — its files, network and ask mode; Workspace write until changed. Settings saved before the presets table keep their own files and network until you set a default: the list marks as default the row that starts Sessions exactly where they do, and saving pins it. When no row does (a cut or localhost-only network, or masked paths with full access to files), no row is marked, a notice says what is in effect, and saving other settings keeps it; set a row as default, or add a preset with those values and set it.
- **Temporary folder writable**: whether the temporary folder can be written to. On by default, in either confining mode, because shells and most tools cannot start without one. Turning it off needs a backend that can close it: with only DSH in use the switch is held on and says why (on Landlock the temporary folder is the host's shared `/tmp`).
- **Masked paths**: paths hidden from the agent's commands, hook scripts, `stdio` MCP Servers and file tools, reads included; one absolute path per line, at most 64.

Neither confining mode lets the agent write its Agent State: `AGENTS.md`, `system_config.yaml`, Skills, hook packages, memory, the vault and scheduled tasks. To let an agent write memory, write its own Skills or hook packages, or change its configuration, switch that conversation to full access with its **Permissions** button. An MCP Server started over `stdio` is confined the same way when it starts — at a context open or a reconnect — so a Server that must write outside those directories, or reach a network the level cuts, fails to connect in a confining Session; MCP Servers reached over `http` or `sse` are not processes of this machine and are not confined.

A sandbox backend installed as a plugin (bwrap, Seatbelt, WSL, DSH) enforces the policy on all of them: the file tools work through a helper process the same backend wraps (see [File tools](/tools#file-tools)). The page says what this machine enforces and by what — on a default Ubuntu, `Enforced here: file writes, by Landlock (dsh-local)` — and what it does not, with **More info** under it naming each installed backend that is not in use and why ([Sandbox on Ubuntu](/quickstart-cli#sandbox-on-ubuntu)); it says so when there is no backend. A network level or masked paths no backend here enforces are greyed out or refused rather than enforced in part. Without a backend, every mode but off refuses every agent command and file operation, fails every hook and connects no `stdio` MCP Server. Two backends need a word: DSH does not make the scratchpad writable and cannot close the temporary folder — **More info** lists what its rung leaves open, and what `(partial)` means on an older Landlock; WSL runs the file tools' helper on the `nodejs` the distro's initialization now installs — a distro initialized before that has to be initialized again, and until then file operations fail under it rather than running unconfined — and a `stdio` MCP Server runs there only if its command exists inside the distro. WSL runs no hook scripts: a hook script lives on the Windows host, where the distro cannot see it, so under WSL every hook fails, Goal mode's start included, rather than running unconfined; a conversation that needs hooks needs full access.

A backend's own options, such as bwrap's program and its probe timeout of 1–30 seconds, or Seatbelt's program, are under **Advanced** on the backend's own page (**Linux Sandbox**, **macOS Sandbox**, **Windows Sandbox**, **DSH Sandbox**), with a **Save** of their own. A backend that failed its check, for example on a wrong program path, is loaded again by that save, with no restart.

The settings apply to Sessions created after the save; each Session keeps the policy it was created with. A restart keeps the settings.

## Storage & backup

A member's page is called **Storage** and has no backup.

### Storage

The page shows how much space this server's data root takes, and cleans up what can be regenerated. A member sees the Projects they own or are a member of. An admin sees the whole data root: the Projects they cannot open are summed into one row, **N Projects of other users**, with no names. Connected machines keep their own data roots, which it does not measure.

This part comes from the preinstalled `storage` plugin, whose server module every Project lists. While an admin keeps that module stopped (**Plugins › Module requests**), it is not there. The same figures and cleanup are in the shell as [`penguin storage`](/cli#penguin-storage).

At the top is the space used, when it was measured, and **Measure again**; a member's line says **Your Projects**. The server measures in the background and keeps the figures in memory, so they describe the time shown: a chat deleted elsewhere changes them only at the next measurement. Under the total is a bar of the categories, with each one's size in the legend:

| Category | What it holds |
| --- | --- |
| **Traces** | Each agent's `traces/`, the record of its conversations |
| **Agent State** | Each agent's `agent_state/`, its history (`agent_state.git/`) and its snapshots |
| **Temporary workspaces** | Each agent's `workspaces/`: the folders made for chats started without a Workspace, and the evaluation Skill's Test Workspaces |
| **Scratchpads** | Each agent's `scratchpad/`: one folder per chat, holding its attachments, plans and hand-off files |
| **Caches** | Each agent's tool environments in `shared_env/` and its apps' disposable files in `app/cache/`, the server's `.cache/`, and the copy of the app that is installed on other machines (`machines/release-image/`) |
| **Logs** | The server's `logs/`, measured but never cleaned here |
| **App and plugins** | The installed plugin packages, and PenguinHarness's own files: its updates (`hmr/`), their history and its docs. Measured but never cleaned here |
| **Other** | Everything else: the workbenches' data folders (the Self-Evolution Workbench's Benchmarks among them), organizations, the database, what is kept about machines, and theme packs |

**By Project and folder**, folded at the end of the page, has two lists. **By Project** lists each Project with its size, largest first; expand one to see its agents. **By folder** shows the data root's path (an admin) or each Project's folder (a member), with **Copy path** and, in the desktop app's own window, **Show in folder**. An admin also has **Server files**, which lists the data root's top-level entries that are not Projects.

### Free up space

**Free up space** has a row for each way to make room, with the most it can give back:

- **Caches and temporary files**: see [Clean up temporary files](#clean-up-temporary-files).
- **Manage chats**: **Idle 30 days**, with how many chats that is, and **All**. See [Clean up old chats and manage chats](#clean-up-old-chats-and-manage-chats).
- **Archived chats** › **Open**: the [Archived chats](#archived-chats) page, where chats can also be restored.

The amounts come from the last measurement. Nothing is deleted from here: each row opens a page where you check what goes.

### Clean up temporary files

**Caches and temporary files** › **Review** measures again and lists what can be removed safely right now, grouped by kind. Groups with nothing in them are hidden:

| Group | What it lists | Ticked to begin with |
| --- | --- | --- |
| **Scratchpads of deleted chats** | Scratchpads whose chat is gone, untouched for a day | Yes |
| **Scratchpads of idle chats** | Scratchpads of chats that are not running and were last active before the number of days at the top (7 by default). Attached images and files in those chats stop showing, and a continued chat can no longer find its plans and attachments | No |
| **Orphaned temporary workspaces** | Temporary workspaces no chat works in, untouched for a day. A temporary workspace a chat still has is never listed, since without it the chat cannot continue; delete the chat first | Yes |
| **Agent caches** | An agent's tool environments and its apps' caches, while none of its chats is running. The agent or the app makes them again the next time they are needed | No |
| **Server caches** | What the server keeps in `.cache/` and fetches again when it is missing, and the copy of the app for your other machines (about 110 MB), while no other machine uses it. Admins only | Yes |

Tick what to remove and select **Delete**; the confirmation names how many items go and how much space they free. Each item is checked again as it is removed: one that started being used meanwhile is skipped, and the message says so. Nothing a running chat uses is ever removed.

### Clean up old chats and manage chats

**Manage chats** › **All** lists the chats of your Projects by size or by last activity. Filter by agent, by **Archived** or **Not archived**, and by **Last active more than N days ago**. A chat's size is its Trace plus its scratchpad as last measured. A running chat is marked and cannot be chosen. The list shows up to 500 chats.

**Manage chats** › **Idle 30 days** opens the same list with the chats last active more than 30 days ago, archived or not. Nothing is ticked to begin with: tick the chats to delete, or select **Select all … listed** above the list, which leaves out running chats and the ones pinned in your sidebar. The button at the bottom names how many go and how much space they free, and a confirmation follows; for more than ten chats you type their number first. While more than ten are deleted, the dialog counts them and has a **Stop** button: what is deleted by then is gone, and the rest stays, still ticked. Deleting also goes on when you leave the page, and a message says at the end how many went and how many stayed. Deleting removes the chats for good, with their Traces, scratchpads and subagent Sessions, the same way the [Archived chats](#archived-chats) page deletes them. A chat that was used, archived or unarchived after you ticked it, or is in use, stays: the list unticks it when it is read again, and the message at the end counts it.

### Archived chats

**Archived chats** › **Open** leads to a page of its own. It lists the archived conversations of every Project you own or are a member of: the ones you archived, and the ones a program opened that you have not unarchived, such as Agent API conversations, the new Sessions of scheduled tasks and the Sessions `penguin run` creates. See [Archived conversations](/chat#archived-conversations) in Chat. The page lists this server's conversations only, not those on connected machines.

At the top are **Search archived chats**, which matches titles regardless of case, and two filters:

| Filter | Options |
| --- | --- |
| Source | **All sources**, **User** (the conversations you archived yourself), **API**, **Scheduled** or **CLI** |
| Project | **All projects**, or one Project by name |

The conversations are grouped by Workspace under their Project. Each group's header names both, as **Project › Workspace**, and the group with the latest activity comes first; temporary workspaces form one group, as in the sidebar. The header also shows how many chats the group holds, such as **3 chats**, and **Select all**. Each row shows the title and the time of the last activity, with:

- a pill naming who opened a conversation a program opened: **API**, **Scheduled** or **CLI** (a conversation you started has none);
- a running mark while the conversation runs;
- a **Delete** icon and an **Unarchive** button at the end.

A group shows 10 chats at first. **Show N more chats** reveals 10 more, and **Show less** folds back to 10. Only the first 20 groups show at first; **More groups (N)** below them reveals more.

With no archived conversations the page reads **No archived chats**; when the search or a filter matches nothing, it reads **No matching chats**.

### Unarchive or delete chats

- **Unarchive** on a row puts the conversation back in the sidebar at once. A conversation a program opened then stays in the sidebar through its later runs.
- To act on several, select their rows: a row's box shows when you point at the row or tab to the box, and always on a touch screen. A bar above the list then reads **N selected**, with **Unarchive**, **Delete** and **Clear selection**; it stays in view, with the search and the filters, while the list scrolls.
- **Select all** in a group's header selects every chat in the group, including the ones not shown yet, and reads **Deselect all** while they all are. Unticking one row afterwards leaves the rest selected. What **Select all** chose covers the chats its header counted, and no other: a chat archived or opened after the count, or one that ran since, is left alone, and **Delete** skips a chat that is running. A row you ticked yourself is protected the same way: **Delete** leaves a chat that was used after you ticked it or is in use, and a message says how many stayed. A row's own **Delete** also leaves a chat that was used since the page read it; one the page shows running is stopped and deleted.

Unarchiving does not ask. Deleting always asks first, and a batch delete names how many chats it removes. While more than ten are deleted, the dialog counts them and has a **Stop** button: what is deleted by then is gone, and the rest stays, still selected. Deleting removes the conversations' messages and Traces for good, along with their subagent Sessions.

The page keeps up with changes made elsewhere: it updates when a conversation is archived, unarchived or deleted, or when a program opens a new one, and a row's running mark comes and goes with its run.

### Backup

An admin ticks what goes into the file, and selects **Back up everything**, or **Back up** with the number of parts ticked:

| Part | What it holds |
| --- | --- |
| **Projects** | Models and settings, without API keys |
| **Plugin list** | Which plugins are installed; a restore downloads them again |
| **Agents** | Instructions, Skills, memory and apps, without vault values |
| **Conversations** | The Traces; a restore puts them in **Archived chats** |

Accounts, keys, messaging bots, usage history and the files in Workspaces are not in a backup. A backup can hold conversations and your agents' memory: keep the file private.

**Restore from a file…** reads a backup made here or on another computer, and shows what it would add before anything is written. What is already here is kept unless you choose otherwise. In the shell, see [`penguin backup`](/cli#penguin-backup).

### Import a Trace

**Import a conversation** turns a `.jsonl` Trace file into a conversation of an agent.

**Before you begin**

- A `.jsonl` Trace exported from another install, at most 14MB.
- You must be an owner of the destination Project.

The file is chosen first, then a dialog asks for the Project and the agent it goes to. The agent is asked for because a Trace file cannot name a local agent of its own; the Project because it need not be the open one. Only the Projects you own are listed, since importing is an owner's action; with none owned, the row is absent.

1. In **Import a conversation**, select **Choose file…** and pick your `.jsonl` file.
2. Select the **Project**. It defaults to the open Project when you own it, and otherwise to the first Project you own.
3. Select the **Agent**. It defaults to the Project's `default_agent`.
4. Select **Import**.

The Trace becomes a new conversation of that agent. An import is refused when that agent already has a Session with the same id.

Exporting is the other direction of the same road. It lives with the file it downloads, in a conversation's Trace panel.

## Server

This page is an admin's, and holds for everyone on the server.

### Proxy

| Setting | Default | What it covers |
| --- | --- | --- |
| **Proxy address** | Empty | Both switches share it. Empty follows the system proxy. |
| **The app itself uses the proxy** | On | The server's own requests, such as model calls, update checks and plugin downloads. |
| **The Agents' commands use the proxy** | On | The commands agents run get `HTTP_PROXY` and `HTTPS_PROXY` in their environment. |

The address may start with `http://`, `https://`, `socks5://` or `socks://`, and may hold a username and password. Without one of these, `host:port` is saved as `http://…`. Anything else is refused, with the reason under the field. A saved password is shown as dots.

The switches apply at once; the address waits for **Save**. Either way it holds for new connections, with no restart. The app itself always reaches this computer and the local network directly.

### Speed test

**Test** sends one request without a key from this server to each of OpenAI, Anthropic, Gemini, DeepSeek, Z.AI and BigModel, the way the app's own requests go. Nothing is sent before you select it; the "?" beside the name lists the addresses.

The results appear below as they come in, each within five seconds:

- A time means that the provider answered. An answer that refuses the missing key counts, because it proves that the connection works.
- A failure is named: Timed out, DNS lookup failed, Connection refused, TLS handshake failed, or Unreachable.
- **Not measured** means that your browser's request to this server failed, so nothing is known about that provider.

The test uses the saved address: save a new one first.

### Agent API

**Allow the Agent API**, on by default, is the switch over every agent's API: the HTTP API through which programs outside PenguinHarness talk to an agent (see [Agent API](/agent-api)). Each agent has a switch of its own in its settings, under **API**.

Turning it off asks first, because every program calling an agent fails from then on. Once it is off, every Agent API request is refused with `403` `agent_api_disabled`. Each agent's own switch, approval mode and keys are kept, and work again when the switch is back on. Meanwhile each agent's **API** tab shows its switch disabled, with a note saying why, to every member.

### Upload limits

Under **Advanced**, two sizes in whole MB:

| Field | Default | Allowed range |
| --- | --- | --- |
| **Max attachment size (MB)** | 100MB | 1–200MB |
| **Max total per message (MB)** | 120MB | 1–200MB |

The total may not sit below the per-file cap, because that combination would make a legal single attachment unsendable. A value outside the range, such as "100GB" typed into a MB field as 102400, is refused with the reason shown under the input rather than accepted. Validation precedes every write: one bad field in a PUT leaves the other fields untouched too.

Both wait for **Save**, and hold from the next message on, with no restart.

### Terminal and browser limits

Also under **Advanced**: how many terminals a user may have running (12 by default), and how many pages each built-in browser backend may have open (20 by default). Lowering a limit closes nothing that is open.

### Version history

Also under **Advanced**: which Git keeps the saved versions of agents' workbenches. **Auto** suits almost everyone; the line under the name says which one is in use. See [Workbenches](/agents#workbenches).

## General & updates

- **Language**: English, 中文, or as your system or browser has it.
- **Tray icon**: only in the desktop app, and on by default. The icon stays in the Windows notification area, the macOS menu bar or the Linux tray while the app runs. Click it to come back to the window; right-click it to start a new Session or quit. Without it, closing the window no longer hides the app there: it stays in the Dock on macOS, and quits on Windows and Linux.
- **Command-line tool**: only in the desktop app, for an admin. Installs the `penguin` command.
- **Software Update**: the version, and **Check for updates**. See [Updates](/updates).
- **Links**, the release notes under **What's new**, and the licenses of the app, its fonts and its icons.

## Moved out of Settings

These are now where you use them. The search in Settings still finds them.

| Setting | Where it is |
| --- | --- |
| **Currency** | In the [Cost Center](/usage), at the right end of the filters. Prices are stored in USD. |
| **Plugin sources**, for an admin | On the **Plugins** page. |
| **Module requests**, for an admin | On the **Plugins** page. This is also where a server module is stopped. |
| A plugin's own options, for an admin | On the **Plugins** page, in the menu of the plugin's card: **Options**. |
| **Collect CPU and memory**, for an admin | On the **Task Manager** page. |
