---
title: Web App
description: Sign in to the Web App, find your way around, manage Projects and members, and run the app in production.
---

PenguinHarness ships with a Web App: multi-user sign-in, streaming chat, agent configuration, and model and usage management all happen in the browser. The desktop app shows the same interface in its own window. This page is the overview; each part of the app has its own guide. For installation and first launch, see the [Quickstart](/quickstart).

- To sign in for the first time, see [Open the Web App and sign in](#open-the-web-app-and-sign-in).
- To find your way around, see [The app layout](#the-app-layout).
- To set up a Project or its members, see [Projects and members](#projects-and-members).
- To let an agent fill in a form for you, see [Create with AI or manually](#create-with-ai-or-manually).
- To run the app for a team, see [Production deployment](#production-deployment).

## Open the Web App and sign in

Start the service from a terminal:

```bash
penguin web
# opens http://localhost:7364
```

`penguin web` starts the service, waits until it is ready, prints the URL, and opens your browser. Add `--no-open` to skip opening the browser. `penguin server` starts the same service without opening a browser. See [penguin server / penguin web](/cli#penguin-server-penguin-web).

> [!NOTE]
> On a local-only server, the app lives at `localhost`. The `127.0.0.1` address is reserved for previews of files the agent writes, and forwards you to `localhost`.

### Sign in for the first time

The initial account is `admin`, and it starts with no password of its own. Until you set one, the server prints a first-login link in a framed notice on every start. Opening the link signs your browser in.

1. Start the server with `penguin web`.
2. Find the framed notice in the server output. It contains the first-login link.
3. Open the link in your browser. You are signed in as `admin`.
4. Set a password: select **Change now** on the banner that appears, or go to **Settings › Account & users**. This first session needs no current password.

> [!NOTE]
> The link can be opened again. It lasts 30 days, or until a password is set. A restart prints a new link and the old one stops working. A link that no longer works lands on the login page with an explanation.

The desktop app does not print the notice. The server also skips it while a password pinned with `PENGUIN_SEED_ADMIN_PASSWORD` still works. For how these mechanisms are secured, see [Security](/security).

### Accounts

The login page asks for a **Username** and a **Password**, and has language and theme switches in its corner.

There is no self-registration. An admin creates accounts under **Users** in **Settings › Account & users**. Every new user automatically gets an independent initial Project named `<userId>-default_project`.

While the initial password is still in use, a banner prompts the user to change it, with a **Change now** link. Closing the banner hides it for good.

After five failed sign-in attempts, the server makes you wait. The wait starts at one second and doubles, up to a minute.

### Passwords

A forgotten password is reset by the admin under **Users** in **Settings › Account & users**, with **Reset password**.

A forgotten **admin** password is reset offline:

**Before you begin**

- The server is stopped.

1. Run `penguin server reset-admin-password`.
2. Start the server again.
3. Open the first-login link from the framed notice, and set a new password.

The command gives the admin account a new random password that nobody sees, and ends every admin session. The next start prints the first-login link again.

### Sign-in sessions

Logins persist for 30 days with sliding renewal: using the app renews the full 30 days.

An admin password reset invalidates all of that user's login sessions. Changing your own password keeps your current session.

**Sign out** is in the account menu and asks for confirmation first. It ends the session in this browser. Conversations that are running keep going on the server.

> [!NOTE]
> The desktop app signs its own window in by itself as the admin, with no password. That window has no **Sign out**, no initial-password banner and no **Change password**.

## The app layout

The sidebar on the left holds everything that is not a conversation. The rest of the window shows the page you open. Each part of the app has its own guide.

### The sidebar

From top to bottom, the sidebar holds:

- The **Development** / **Company** switch, only when company mode is available: an admin has enabled it for the server, and you have not turned it off for yourself. Company mode swaps the page entries below for an organization's pages, and the conversation list for its channels. See [Company mode](/company-mode).
- The Project switcher. See [Projects and members](#projects-and-members).
- The page entries:

| Entry | What it is for | Guide |
| --- | --- | --- |
| **New chat** | Open a new conversation draft | [Chat](/chat) |
| **Agents** | Create agents and edit their prompt, memory, runtime, tools, Skills, hooks, Vault and scheduled tasks | [Agents](/agents) |
| **App Center** | A home screen for the apps of the Project: the system apps, such as **Models** and **Plugins**, and the workbenches of its agents | [The App Center](#the-app-center) |

- **Apps**, while any is open: the apps you opened, one row each. Select a row to return to its app, or × to close it.
- The conversation list, with search and grouping by Workspace, agent or time. See [Chat](/chat).
- Your user row at the bottom, which opens a menu with **Account** and **Sign out**. Beside it are three icons:
  - **Help**, a menu with the documentation, the keyboard shortcuts, the release notes and **About**, which shows the running version and opens **Settings › General & updates**. See [Updates](/updates).
  - **Archived chats**. See [Settings](/settings#archived-chats).
  - **Settings**. See [Settings](/settings).

### Counts on entries

A number beside a page entry, such as **3 updates**, means something is waiting there. While the sidebar is collapsed, the entry's icon has a dot instead.

| Entry | What is counted |
| --- | --- |
| **Agents** | Agents with a new default configuration |
| **App Center** | What waits in the system apps: preset models to add in **Models** (shown to owners), plugin updates in **Plugins**, and unexpected errors in the **Cost Center**. The app's tile has the same mark. |

Pointing at an entry names what is waiting. A software update has a button of its own near the bottom of the sidebar.
### Collapsing the sidebar

The top bar stays in place on every page: the sidebar button, back, forward and search at its start, the open page's title and actions after them, and in a conversation the buttons of the side panel and the bottom panel at its end.

The sidebar button collapses the sidebar to a column of icons and gives the page the room; press it again to bring the sidebar back. The icons stay where they were: the Project switcher, **New chat**, the page entries, your open apps, and at the bottom help, archived chats, Settings and your avatar. In company mode the organization's pages, channels and desks stay as well. Point at an icon to see its name. A dot on an icon means something is waiting there; a dot on the sidebar button means a conversation is waiting for you. The choice is remembered in the browser.

On a narrow window, the sidebar hides behind a menu button in a top bar and opens as a drawer.

### Trace

**Trace** has no sidebar entry: it is a side panel of the chat page, not a page of its own. It shows the open conversation's Trace files, with a summary, per-turn statistics, an execution timeline, and the individual events. **Export** downloads a file. See [Chat](/chat).

### Language and theme

The interface language (English / 中文 / System) can be switched at any time in [Settings › General & updates](/settings#general-updates), and light or dark in [Settings › Appearance](/settings#appearance); both also on the login page. Both are saved with your account, so every browser you sign in from uses them; a choice made on the login page is saved to the account that signs in next.

## The App Center

The **App Center** is the Project's home screen: a grid of tiles. The system apps come first: **Models**, **Plugins**, **Machines** (admins only; see [Manage remote machines over ssh](/security#manage-remote-machines-over-ssh)) and the [Cost Center](/usage). You can move and group them, but not hide them. After them comes one tile for each workbench of the Project's agents that is set to show there. A workbench is a page an agent hosts beside the chat; see [Workbench plugins](/skills#workbench-plugins). A tile is the app's name and its icon. An agent's own workbench has a Lucide drawing on a tinted square: the one it names in its `package.json` (`penguin.appCenter.icon`, with `iconHue`), or one picked from its id when it names none. Type in **Search apps** to find an app by name; Enter opens the first match. **Recently used** above the grid has the apps you opened last.

Select a tile to open the app. It takes the place of the grid, the sidebar stays, and its row under **Apps** there closes it. Leaving the app for another page keeps it running. To open it full screen instead, right-click the tile and choose **Open full screen**; that page's **Exit full screen** button brings you back.

While a workbench is still being built, its tile is dimmed under a turning ring, and it opens once the build is done; the tile turns live on its own. A tile whose last build failed is dimmed and marked with a warning icon. It still opens, and **Show error** in its menu shows what went wrong.

You arrange the tiles yourself. Drag a tile between two others to move it, or drop it onto another tile to make a folder of the two, called **New group** until you rename it; drop a tile onto a folder to add it. While you drag, a line marks where the tile would go, and a ring marks the tile or folder it would join. Select a folder to open it over the grid, and drag a tile out of it to take it out.

To make a folder without dragging, select **New group** at the top of the page. Name the folder and check the apps to put in it; an app that is already in a folder says which one, and leaves it when you check it. The new folder takes the place of the first app you checked.

Your arrangement is kept with your account, for each Project, so it follows you to other browsers. A workbench added later goes at the end. A folder stays as long as it holds an app, even just one, and goes away once it is empty.

Every tile has a menu: right-click it, focus it and press Shift+F10 or the menu key, or press and hold it on a touch screen. Besides opening the workbench, it moves the tile forward or backward, moves it into a new folder, into an existing one or into a new one with another app (**Move to…**), takes it out of its folder, hides it from the App Center, and opens the agent's settings on the Workbenches sub-page of its Plugins tab. A folder's menu opens, renames and ungroups it. The menu of the grid's empty space has **New group…** and **Restore default order**, which clears your arrangement after asking. Every entry shows a key that runs it while the menu is open.

On a focused tile, Delete hides the app from the App Center for the whole Project, or ungroups the folder, and F2 renames a folder. After each change a line offers **Undo** for ten seconds, and Ctrl+Z (⌘Z on a Mac) does the same; undo again for the change before it.

Every workbench appears here unless its own `package.json` sets `penguin.appCenter.show` to `false`. To take one off, select **Hide from the App Center** in its tile's menu. To bring it back, select **Hidden apps** in the page's **…** menu, then **Show in App Center**. A workbench that is turned off on the agent's [Workbenches](/agents#workbenches) sub-page has no tile. With nothing to show yet, the page explains what a workbench is and offers **Create with AI**, which asks an agent to build one and put it here.

The grid holds the workbenches of the server you are signed in to. When the Project uses other machines, admins find the workbenches there in the **Remote machine apps** group at the end of the grid.

## Projects and members

A Project holds its agents, models and conversations. The Project switcher at the top of the sidebar lists the Projects you own or belong to, each with its role (`owner` or `member`), and switches between them. The same menu has **New Project** and **Project settings**.

### Create a Project

Any signed-in user can create a Project and becomes its owner.

1. Open the Project switcher at the top of the sidebar.
2. Select **New Project**.
3. In **Display name**, enter a name. The Project's id is made from it: letters and digits stay, a Chinese name gives its pinyin initials, and an id that is taken gets a number behind it.
4. To choose the id yourself, open **Details** and enter one in **Project id**, or select **Generate with AI** beside the field to derive one from the display name. The current Project's default model writes the proposal, since a Project is not inside a Project.
5. Select **Create**. You are now the Project's owner.

The id is 2–64 characters long. It starts with a lowercase letter and uses only lowercase letters, digits, and underscores. For a user other than the admin, it starts with the username and a hyphen, and only the part after that prefix is typed.

> [!NOTE]
> The Project id cannot be changed later.

### Project settings

**Project settings** has five pages:

| Page | Contents |
| --- | --- |
| **General** | The display name, the **Project ID**, and **Delete Project**, which removes the Project's directory recursively and cannot be undone |
| **Members** | Who belongs to the Project, and with what role. The owner adds an existing user by username (**Add member**) and removes members (**Remove**). |
| **Defaults** | What every new chat starts with: the agent, model, Workspace and approval mode |
| **Multimodal models** | The models for the multimodal jobs and the tools, the same rows as **Used by default** on the **Models** page. See [Set the default model](/models#set-the-default-model) |
| **Security policy** | Command policy rules, off until you turn on **Stop risky commands first**. While it is on, a command matching an enabled rule waits for a person's go-ahead or is refused, as the rule says, whatever the approval mode. See [Command policy](/configuration#command-policy) |

### Roles

Members have two roles: `owner` and `member`. A Project has one owner, its creator. There is no role change and no ownership transfer. Being an admin grants no access to other users' Projects.

The owner alone can:

- Rename or delete the Project, manage its members, and change **Defaults** and **Security policy**. Members see these pages read-only.
- Change models, Vault, and scheduled tasks.
- Delete agents, clear Cost Center errors, and set up remote control.
- Overwrite or replace an agent from a file, and import memory and Traces.

Members can still create agents and conversations, and delete conversations, Skills, hook packages, and memory files.

> [!NOTE]
> `default_project` is shared with the CLI and cannot be deleted from the Web App. The last Project of an account cannot be deleted.

## Create with AI or manually

Many things the Web App creates from a form can also be described to an agent instead. Those places offer both ways in one menu, such as **Have AI create it** and **Fill it in yourself** under **New Agent**, or as two buttons side by side, **Create with AI** and **Create manually**.

| What you can create | Where |
| --- | --- |
| An agent | The Agents page. Its **Import Agent** dialog pairs the two paths for an agent from elsewhere: migrate another framework's agent in a conversation, or import an exported file |
| A model group | The Models page |
| A Benchmark | The Self-Evolution Workbench |
| A key in the vault | An agent's Keys tab |
| A scheduled task | An agent's Schedules tab, or a conversation's Scheduled tasks panel |

Some of these are for Project owners only:

- The Models page and the Keys tab: both ways are for owners only.
- Scheduled tasks: filling in the form is for owners only.

The prompt box comes with clickable examples that fill the draft. When the page adds fixed instructions to what you type, a folded **Full prompt** preview shows them, with **Copy prompt**.

There is one way out: **Open in a new chat**. It opens a new conversation with the Project's `default_agent`, or the first agent when there is none, and prefills the composer with the prompt. Whether to send it is yours to decide. The Self-Evolution Workbench is the exception: its **Create with AI** ends in **Start**, which sends the request at once in a new conversation of yours; see [Start a task](/self-evolution-workbench#start-a-task).

- The prompt survives a reload of that new-chat page.
- Leave the page without editing or sending it, and the prompt is dropped. It cannot resurface in a later conversation.
- Type into it, and it becomes an ordinary draft, kept like anything else you write.

The Scheduled tasks panel is the exception. Its way out is **Edit in this chat**, which fills the current conversation's composer. See [Scheduled tasks](/schedules).

## Production deployment

The server hosts the built SPA itself, on the same origin and with SPA fallback. A single `penguin web` or `penguin server` process is all production needs.

The npm package bundles the frontend build. To serve a custom static directory instead, override it with `PENGUIN_WEB_DIST`. See the [Configuration Reference](/configuration).

The server listens on `127.0.0.1` by default, so it answers only on its own machine. Exposing it on a network, with `HOST`, belongs behind a reverse proxy that terminates TLS. See [Security](/security).
