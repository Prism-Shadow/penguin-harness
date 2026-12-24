---
title: Settings
description: Manage your profile, preferences, archived chats, storage and password, and, as an admin, users, the proxy, upload limits, company mode, the Agent API and plugins.
---

**Settings** is one dialog for the settings that belong to neither a Project nor an agent: your profile, your interface preferences, your archived chats, the space your data takes and your password, and, for an admin, the server's users, proxy, upload limits, company mode, Agent API and plugins, the sandbox among them.

- Your own settings: [Profile](#profile), [General](#general), [Appearance](#appearance), [Keyboard shortcuts](#keyboard-shortcuts), [Archived chats](#archived-chats), [Storage](#storage) and [Account](#account).
- Server settings, for admins: [Users](#users), [Proxy options](#proxy-options), [Upload limits](#upload-limits), [Company mode](#company-mode), [Agent API](#agent-api) and [Plugins](#plugins).

## Open Settings

1. At the bottom of the sidebar, select your user row; if the sidebar is hidden, show it with its button in the top bar first. The account menu opens.
2. Select **Settings**.

## How the dialog is organized

The dialog shows a rail of pages on the left. Each page is a list of rows, with the title on the left and the control on the right. On a narrow screen the rail becomes a horizontal strip above the page.

The rail is grouped into **Personal** and **Server**:

| Page | Group | Who sees it |
| --- | --- | --- |
| [Profile](#profile) | Personal | Everyone |
| [General](#general) | Personal | Everyone |
| [Appearance](#appearance) | Personal | Everyone |
| [Keyboard shortcuts](#keyboard-shortcuts) | Personal | Everyone |
| [Archived chats](#archived-chats) | Personal | Everyone |
| [Storage](#storage) | Personal | Everyone; an admin also sees the whole data root |
| [Account](#account) | Personal | Only where a password exists to change |
| [Users](#users) | Server | Admin only, and not in the desktop app |
| [Proxy options](#proxy-options) | Server | Admin only |
| [Upload limits](#upload-limits) | Server | Admin only |
| [Company mode](#company-mode) | Server | Admin only |
| [Agent API](#agent-api) | Server | Admin only |
| [Plugins](#plugins) | Server | Admin only |

Personal preferences apply the moment they are touched. There is no Save button and nothing to lose by closing the dialog. The nickname on the Profile page is the one exception: typed text needs a commit, and its **Save** sits beside the field rather than under the page.

Every personal preference is saved to your account: your profile, language, currency, notifications, theme, light or dark, accent, fonts, font size, background image, terminal theme, the shortcuts launcher, tool short names, keyboard shortcuts and your personal Company mode switch. Sign in from another browser or the desktop app and they are all there. Each browser also keeps a copy, so the app opens in your theme straight away. Your unsent drafts follow the account the same way.

What stays in each browser is that screen's own view: panel widths, the dock, sidebar and group folds, where the shortcuts launcher rests, and the notices you closed there.

The Server pages are admin-only and server-global. A non-admin sees neither those entries nor any hint that they exist: they are left with the Personal pages alone, and the rail draws no group headings at all.

The desktop app's own window has no **Account** page: the app signs it in with a session of its own and it holds no password to change. A browser signed into the same server with a password keeps the page.

Rest the pointer on the "?" beside a row's title to see that row's explanation; a "?" beside a page heading explains the whole page. Select the "?" to keep the explanation open, or tap it on a touch screen.

Checking for updates is not a page here. See [Updates](/updates).

## Profile

The **Profile** page holds your **Avatar** and **Nickname**. It is personal and appears in every session, including the desktop app's own window, because neither field needs a password to change.

The page has no footer. Every control writes when it is used, and the button that writes a value stands next to that value.

Both fields start unset. Until you set them, your account shows your user id and the default person avatar on the sidebar's bottom user row and at the head of the account menu they open.

Once set, your avatar and nickname replace that pair in both places. Your user id stays visible under the nickname at the head of the account menu. The nickname also shows under the id in the **Users** list.

### Change your avatar

**Before you begin**

- An image in PNG, JPEG, or WebP format.

1. On the **Profile** page, select **Change avatar**.
2. Choose a PNG, JPEG, or WebP image.

The avatar applies at once. It is centre-cropped to a square and re-encoded at 128×128.

To put the default avatar back, select **Restore default** beside **Change avatar**.

### Change your nickname

1. On the **Profile** page, in **Nickname**, enter a nickname of 1–32 characters.
2. Select **Save**.

The limit counts characters, so a Chinese name may be 32 characters. Saving a blank nickname clears it.

**Restore default**, next to **Save**, puts your nickname back to its default, which is your user id. Both buttons write on click, and each is disabled when it would write what is already stored.

## General

The **General** page is personal.

| Setting | Options | What it does |
| --- | --- | --- |
| **Language** | English / 中文 / System | System follows the browser. |
| **Currency** | USD $ / CNY ¥ / Follow language (default) | Follow language shows prices and costs in USD in English and CNY in Chinese. With System selected, the currency follows the language you see. Choose USD or CNY to keep it fixed. Amounts are stored in USD. |
| **Task completion notifications** | On / Off (off by default) | Shows a system notification when a Task finishes while the window is hidden or unfocused. Clicking the notification opens that Session. Only conversations in the sidebar notify; archived ones stay silent. |
| **Company mode** | On / Off (on by default) | Shown only while an admin has turned company mode on for the server. Off hides your own **Development** / **Company** switch and nothing else; organizations keep running. See [Company mode](/company-mode). |
| **Import a conversation** | — | Turns a Trace file into a conversation. The row is there only if you own a Project. See [Import a Trace](#import-a-trace). |

> [!NOTE]
> Turning on **Task completion notifications** asks the system for permission on the spot. The system asks only once: after a refusal the switch stays off with a hint, and the only way back is the system's own notification settings. A browser without system notifications shows the switch disabled. The switch is saved to your account, but each browser has to allow notifications on its own. If you turned them on elsewhere and this browser can't show them yet, the switch shows as off with a note: turn it on, then choose **Allow** when your browser asks.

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

## Appearance

The **Appearance** page is personal.

| Setting | Options | What it does |
| --- | --- | --- |
| **Theme** | Light / Dark / System | The interface theme. |
| **Terminal theme** | App / Light / Dark | The terminal panel keeps its own light or dark and follows the app theme by default. Pin it to Light or Dark to decouple the two, for prompts and TUIs tuned to one screen. |
| **Font size** | S / M / L | The interface font size. |
| **Accent** | Neutral, Blue, Green, Violet, Rose or Amber | The interface accent color. |
| **Shortcuts launcher** | On / Off | The round button floating on the conversation's right edge that fans out shortcuts to the workbench's panels and the terminal. The fan's **Hide launcher** entry does the same. |
| **Tool short names** | On / Off | Tool cards in a conversation name built-in tools by a short alias (`read_file` reads as "read"). Every other tool, MCP tools included, and the Trace viewer keep the tool's own name. Hovering a short name shows it. |
| **Reasoning display** | Standard / Expanded / Compact (default) | Compact shows the current activity, step count and elapsed time. Open the group to see the steps. Standard lists the steps as they run. Expanded also shows their details. |
| **Tray icon** | On / Off (on by default) | Desktop app only. See below. |

About **Tray icon**: the desktop app keeps an icon in the system tray: the Windows notification area, the macOS menu bar, or the Linux tray. It stays there for as long as the app runs. Click the icon to come back to the window. Right-click it to start a new Session or quit.

Turning it off removes the icon at once, with no restart. Closing the window then no longer hides it there: the app stays in the Dock on macOS, and quits on Windows and Linux.

## Keyboard shortcuts

The **Keyboard shortcuts** page is personal. It lists every command you can rebind, by group, each with its current key combination as your platform writes it: ⌥⌘S on a Mac, Ctrl+Alt+S elsewhere. The defaults are listed under [Keyboard shortcuts](/chat#keyboard-shortcuts) in Chat.

1. Select the combination on a row. The button waits for a new one.
2. Press the new combination. Esc cancels, and Backspace or Delete clears the binding. A combination needs Ctrl or Alt (⌘ or ⌃ on a Mac) unless it is an F key: Shift alone, and Option alone on a Mac, is typing.

A changed row gets a **Restore default** button, and **Reset all** restores every row at once. A change applies at once in every tab of this browser; your other browsers and the desktop app pick it up the next time they load. Bindings are kept per platform, so a Mac and a Windows machine each have their own.

As soon as a binding is set, the line under its row says what stands in its way:

- Another command on the same combination: which of the two fires.
- A combination the browser keeps for itself, such as Ctrl+W or ⌘W: it only works in the desktop app. This note is amber.
- In the desktop app, a combination its menu also carries: the binding overrides that menu item.
- A combination the browser also uses, such as Ctrl+P or ⌘P for printing: in a browser tab, the binding takes over that browser function.

Bindings are shared by your browsers and the desktop app, so the browser's notes show in the desktop app too. No default sits on a combination the browser keeps. Save keeps Ctrl+S / ⌘S and takes over the browser's Save Page while an editor has focus, so its row carries a note; on a Mac so do the two rows whose defaults Chrome also uses, ⌥⌘P and ⌥⌘N.

## Archived chats

The **Archived chats** page is personal. It lists the archived conversations of every Project you own or are a member of: the ones you archived, and the ones a program opened that you have not unarchived, such as Agent API conversations, the new Sessions of scheduled tasks and the Sessions `penguin run` creates. See [Archived conversations](/chat#archived-conversations) in Chat. The page lists this server's conversations only, not those on connected machines.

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

## Storage

The **Storage** page shows how much space this server's data root takes, and cleans up what can be regenerated. A member sees the Projects they own or are a member of. An admin sees the whole data root: the Projects they cannot open are summed into one row, **N Projects of other users**, with no names. Connected machines keep their own data roots, which this page does not measure.

The page comes from the preinstalled `storage` plugin, whose server module every Project lists. While an admin keeps that module stopped (Settings › Plugins), the page is not there. The same figures and cleanup are in the shell as [`penguin storage`](/cli#penguin-storage).

At the top is the space used, when it was measured, and **Measure again**; a member's line says **Your Projects**. The server measures in the background and keeps the figures in memory, so they describe the time shown: a chat deleted elsewhere changes them only at the next measurement. Under the total is a bar of the categories, with each one's size in the legend:

| Category | What it holds |
| --- | --- |
| **Traces** | Each agent's `traces/`, the record of its conversations |
| **Agent State** | Each agent's `agent_state/`, its history (`agent_state.git/`) and its snapshots |
| **Temporary workspaces** | Each agent's `workspaces/`: the folders made for chats started without a Workspace, and the evaluation Skill's Test Workspaces |
| **Scratchpads** | Each agent's `scratchpad/`: one folder per chat, holding its attachments, plans and hand-off files |
| **Caches** | Each agent's tool environments in `shared_env/` and its apps' disposable files in `app/cache/`, and the server's `.cache/` |
| **Logs** | The server's `logs/`, measured but never cleaned here |
| **Plugins** | The installed plugin packages, measured but never cleaned here |
| **Other** | Everything else: the workbenches' data folders (the Self-Evolution Workbench's Benchmarks among them), organizations, the database, the hot-update store, machines and theme packs |

**By Project** lists each Project with its size, largest first; expand one to see its agents. **By folder** shows the data root's path (an admin) or each Project's folder (a member), with **Copy path** and, in the desktop app's own window, **Show in folder**. An admin also has **Server files**, which lists the data root's top-level entries that are not Projects.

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
| **Server caches** | What the server keeps in `.cache/` and fetches again when it is missing. Admins only | Yes |

Tick what to remove and select **Delete**; the confirmation names how many items go and how much space they free. Each item is checked again as it is removed: one that started being used meanwhile is skipped, and the message says so. Nothing a running chat uses is ever removed.

### Clean up old chats and manage chats

**Manage chats** › **All** lists the chats of your Projects by size or by last activity. Filter by agent, by **Archived** or **Not archived**, and by **Last active more than N days ago**. A chat's size is its Trace plus its scratchpad as last measured. A running chat is marked and cannot be chosen. The list shows up to 500 chats.

**Manage chats** › **Idle 30 days** opens the same list with the chats last active more than 30 days ago, archived or not. Nothing is ticked to begin with: tick the chats to delete, or select **Select all … listed** above the list, which leaves out running chats and the ones pinned in your sidebar. The button at the bottom names how many go and how much space they free, and a confirmation follows; for more than ten chats you type their number first. While more than ten are deleted, the dialog counts them and has a **Stop** button: what is deleted by then is gone, and the rest stays, still ticked. Deleting also goes on when you leave the page, and a message says at the end how many went and how many stayed. Deleting removes the chats for good, with their Traces, scratchpads and subagent Sessions, the same way the [Archived chats](#archived-chats) page deletes them. A chat that was used, archived or unarchived after you ticked it, or is in use, stays: the list unticks it when it is read again, and the message at the end counts it.

## Account

The **Account** page holds the **Change password** action.

The page exists only where a password exists to change. The desktop app's own window is signed in by the app with a session of its own and never sees a password, so it has no **Account** page. A browser signed into the same server with a password keeps the page.

> [!NOTE]
> A session signed in through the first-login link can set a password without entering the current one, because that account has never had a password anyone saw.

### Change your password

1. On the **Account** page, select **Change password**.
2. In **Current password**, enter your current password. This field is not shown after a first-login link sign-in.
3. In **New password**, enter the new password (at least 8 characters).
4. In **Confirm new password**, enter it again.
5. Select **Save**.

## Users

The **Users** page lists the server's users. It is admin-only.

From the page you add users, reset passwords, and delete users.

### Add a user

1. On the **Users** page, select **Add user**.
2. Enter a **Username** (2–32 characters: a lowercase letter first, then lowercase letters, digits and underscores) and an **Initial password** (at least 8 characters).
3. Select **Create**.

The new user gets a default Project named `<userId>-default_project`. A user who is still on an initial password carries an **initial password** badge.

### Reset a user's password

1. On the **Users** page, find the user and select **Reset password**.
2. Enter a new **Initial password** and select **Save**.

The reset signs the user out of every sign-in session. They must sign in again with the new password.

### Delete a user

> [!WARNING]
> Deleting a user also deletes every Project they own, data directories included. It cannot be undone.

1. On the **Users** page, find the user and select **Delete**.
2. In the dialog, select **Delete**, then **Confirm**.

Users with the Admin role have no delete action, and the server refuses to delete the built-in admin.

## Proxy options

The **Proxy options** page is admin-only and server-global. It controls which outbound traffic goes through a proxy.

| Setting | Default | What it covers |
| --- | --- | --- |
| **Application uses the proxy** | On | The server's own outbound traffic: LLM requests, the update check, image fetches. |
| **Agent environment uses the proxy** | On | Agent command subprocess environments. |
| **Proxy address** | Empty | Optional, and shared by both switches. Empty means follow the proxy environment variables. |

**Proxy address** accepts any proxy URL undici's dispatcher takes: `http://`, `https://`, `socks5://`, or `socks://`, credentials allowed. A bare `host[:port]` is also accepted and stored normalized to `http://…`. Anything else is refused with the reason shown under the input.

Nothing is written until **Save**. Save applies the whole form in one PUT, so a rejected address writes none of it. A save rebuilds the outbound dispatcher and takes effect on new connections, with no restart. Loopback always goes direct.

### Set a proxy and test it

**Before you begin**

- The address of your proxy, in one of the accepted formats above.

1. On the **Proxy options** page, in **Proxy address**, enter your proxy address. Leave the field empty to follow the proxy environment variables.
2. Toggle **Application uses the proxy** to send the server's own outbound traffic through the proxy. It is on by default.
3. Toggle **Agent environment uses the proxy** to put the proxy into agent command subprocess environments. It is on by default.
4. Select **Save**. If the address is invalid, nothing is written and the reason appears under the input.
5. Below **Save**, select **Test** to run the **Reachability test**.

The test measures this server's own outbound hop to the model providers. It lists its targets before it runs: the model-list endpoints of OpenAI, Anthropic, Gemini, DeepSeek, Z.ai and BigModel. **Test** then sends each target one credential-free GET, and results appear one by one as they arrive. Each target waits at most five seconds.

- Any HTTP answer counts as **Reachable**, 401 and 403 included, because a refused credential still proves that DNS, TCP and TLS all completed. A reachable target shows the time it took.
- A failure is named: Timed out, DNS lookup failed, Connection refused, TLS handshake failed, or Unreachable.

> [!NOTE]
> The test measures the saved settings, because only a save rebuilds the outbound dispatcher. If you edited the address, save it before testing.

## Upload limits

The **Upload limits** page is admin-only and server-global. It sets two sizes, in whole MB:

| Field | Default | Allowed range |
| --- | --- | --- |
| **Max attachment size (MB)** | 100MB | 1–200MB |
| **Max total per message (MB)** | 120MB | 1–200MB |

The total may not sit below the per-file cap, because that combination would make a legal single attachment unsendable. A value outside the range, such as "100GB" typed into a MB field as 102400, is refused with the reason shown under the input rather than accepted. Validation precedes every write: one bad field in a PUT leaves the other fields untouched too.

### Change the upload limits

1. On the **Upload limits** page, in **Max attachment size (MB)**, enter a whole number of MB between 1 and 200.
2. In **Max total per message (MB)**, enter a whole number of MB between 1 and 200, and not below the per-file cap.
3. Select **Save**.

Saving takes effect immediately, with no restart: the attachment validators and the request body cap both read the setting per request.

## Company mode

The **Company mode** page is admin-only and server-global. It holds the **Enable company mode** master switch, off until an admin turns it on here.

The switch applies the moment it is flipped. There is no Save button.

Turning it off stops the organization scheduler and every organization route, and hides the mode switch for everyone. Organizations on disk are untouched. Turning it back on backfills no missed trigger.

> [!NOTE]
> Company mode is a beta. See [Company mode](/company-mode).

## Agent API

The **Agent API** page (**Settings › Server › Agent API**) is admin-only and server-global. It holds the **Allow the Agent API** switch, on by default, over every agent's API: the HTTP API through which programs outside PenguinHarness talk to an agent (see [Agent API](/agent-api)).

The switch applies the moment it is flipped. There is no Save button.

Turning it off asks first, because every program calling an agent fails from then on. Once it is off, every Agent API request is refused with `403` `agent_api_disabled`. Each agent's own switch, approval mode and keys are kept, and work again when the switch is back on. Meanwhile each agent's **API** tab shows its switch disabled, with a note saying why, to every member.

## Plugins

The **Plugins** page is admin-only and server-global. It shows the options each loaded plugin declares, as a form drawn from the plugin's own schema. A plugin that declares no options has no card here. A save reaches the plugin at once, with no restart.

### Sandbox

The **Agent Sandbox** card is the first on the page. It sets the policy a new Session is confined under. One policy governs the commands the agent runs, the hook scripts its Session runs, the MCP Servers it starts over `stdio`, and the file tools (`read_file`, `edit_file`, `write_file`):

- **Enable**: the switch at the top. Off (a fresh install), a new Session has full file and network access and is held only by its approval mode, and the composer's permission menu lists the approval modes alone. While it is off, the card shows the switch alone: the presets, the Advanced fold, the backends' own settings and the card's notices come back when it is turned on, as they were.
- **Presets**: the table of what the permission menu offers, one row per preset: its name, file mode (off, workspace, read-only), network (full, localhost, none) and approval mode, and an **Action** group: a pin for whether the menu lists it, a drag handle, and a "…" menu with **Set as default** and, on presets you added, **Delete**. The default row reads "(Default)" after its name, and each name's "?" says what the row is for — for a preset you added, or a built-in one whose values you changed, what each of its values does. Each header's "?" says what the column (or each icon) means. Drag a row's handle (or press the arrow keys on it) to reorder; the order is the menu's. **Add preset** adds a row; only added rows can be deleted, and not while they are the default. Workspace allows writes to the Session's Workspace, its scratchpad (the plan file, a goal's state file, attachments) and the temporary directory; read-only allows the temporary directory only. The network level applies to the image URLs `read_file` fetches too, and localhost needs a backend that can enforce it. The default row is the one a new Session starts from while the switch is on — its file mode, network and approval mode; Workspace Write until changed. Settings saved before the presets table keep their own file mode and network until you set a default: the card marks as default the row that starts Sessions exactly where they do, and saving pins it. When no row does (a cut or localhost-only network, or masked paths with the file mode off), no row is marked, a notice at the top of the card says what is in effect, and saving other settings keeps it; set a row as default, or add a preset with those values and set it.
- Under **Advanced**, folded by default:
  - **Temporary directory**: whether it stays writable. On by default, in either confining mode, because shells and most tools cannot start without one. Turning it off needs a backend that can close it: with only DSH in use the switch is held on and says why (on Landlock the temporary directory is the host's shared `/tmp`).
  - **Masked paths**: paths hidden from the agent's commands, hook scripts, `stdio` MCP Servers and file tools, reads included; one absolute path per line, at most 64.

Neither confining mode lets the agent write its Agent State: `AGENTS.md`, `system_config.yaml`, Skills, hook packages, memory, the vault and scheduled tasks. To let an agent write memory, write its own Skills or hook packages, or change its configuration, switch that conversation to full access with its **Permissions** button. An MCP Server started over `stdio` is confined the same way when it starts — at a context open or a reconnect — so a Server that must write outside those directories, or reach a network the level cuts, fails to connect in a confining Session; MCP Servers reached over `http` or `sse` are not processes of this machine and are not confined.

A sandbox backend installed as a plugin (bwrap, Seatbelt, WSL, DSH) enforces the policy on all of them: the file tools work through a helper process the same backend wraps (see [File tools](/tools#file-tools)). The card's first line says what this machine enforces and by what — on a default Ubuntu, `Enforced here: file writes, by Landlock (dsh-local)` — and what it does not, with **More info** under it naming each installed backend that is not in use and why ([Sandbox on Ubuntu](/quickstart-cli#sandbox-on-ubuntu)); it says so when there is no backend. A network level or masked paths no backend here enforces are greyed out or refused rather than enforced in part. Without a backend, every mode but off refuses every agent command and file operation, fails every hook and connects no `stdio` MCP Server. Two backends need a word: DSH does not make the scratchpad writable and cannot close the temporary directory — **More info** lists what its rung leaves open, and what `(partial)` means on an older Landlock; WSL runs the file tools' helper on the `nodejs` the distro's initialization now installs — a distro initialized before that has to be initialized again, and until then file operations fail under it rather than running unconfined — and a `stdio` MCP Server runs there only if its command exists inside the distro. WSL runs no hook scripts: a hook script lives on the Windows host, where the distro cannot see it, so under WSL every hook fails, Goal mode's start included, rather than running unconfined; a conversation that needs hooks needs full access.

A backend's own options, such as bwrap's program and its probe timeout of 1–30 seconds, or Seatbelt's program, are drawn inside the same card, and the card's one **Save** stores both. A backend that failed its check, for example on a wrong program path, is loaded again by that save, with no restart.

The settings apply to Sessions created after the save; each Session keeps the policy it was created with. A restart keeps the settings.
