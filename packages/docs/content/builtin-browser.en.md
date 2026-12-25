---
title: Built-in Browser
description: The browser you and your agents share, in the dock — the desktop app's built-in browser, your own Chrome, or a Chrome on the server's machine — with automation through penguin browser.
---

The **Browser** panel in the dock holds the browser your agents drive from their shell with `penguin browser`: they read pages, click and type, and pull out data such as your Amazon orders, signed in with your own accounts. It has three backends:

- **The built-in browser**, a web browser inside the desktop app. You browse in it like in any browser, and the agents drive the same tabs. It keeps its own sign-ins and history, separate from your system browser, and can import both from Chrome, Edge, Brave, Arc, Vivaldi, Opera, Chromium or Firefox.
- **Your own Chrome**, through the PenguinHarness Browser extension, in the desktop app and in the Web App alike. The agents work in tabs of a **Penguin** tab group in your Chrome, signed in as you already are, and never touch your other tabs.
- **The Chrome on the server's machine** (`hosted`): a headless Chrome the server starts and drives itself, on whichever machine it runs. It is the browser for a Workspace on a remote machine: the agent opens pages from where its shell runs, and you watch and use the same pages in the Browser panel.

Where to go:

- To get started, see [Open the Browser panel](#open-the-browser-panel).
- To let agents use your Chrome, see [Use your own Chrome](#use-your-own-chrome).
- To give agents a browser on a remote machine or a server without the desktop app, see [Use the Chrome on the server's machine](#use-the-chrome-on-the-servers-machine).
- To let an agent use your accounts in the built-in browser, see [Sign in](#sign-in) and [Import from your browser](#import-from-your-browser).
- To automate it yourself or understand what an agent does, see [Drive it from the command line](#drive-it-from-the-command-line).
- If the built-in browser gets heavy or a page crashes, see [Performance](#performance).

## Before you begin

- **The built-in browser** is part of the desktop app on macOS, Windows and Linux. A browser window signed in to a server (`penguin web`), Docker or a remote machine has none.
- **Your own Chrome** works on any server whose administrator allows it, which is the default. It needs Chrome 116 or later and the PenguinHarness Browser extension.
- **The Chrome on the server's machine** needs Google Chrome or Chromium installed on that machine, and is for administrators.
- The desktop app uses the built-in browser until you [switch](#switch-between-backends). On any other server an administrator who has paired no Chrome of their own gets the Chrome on the server's machine when it has one; everyone else gets their own Chrome. Your agents never choose the backend, and a backend that is unavailable never falls back to another.
- An agent drives the browser of the person driving its conversation: the one who sent the message that started the run, or, for a scheduled task, the person who created it. On a server with several accounts, everyone pairs their own Chrome, and an agent never uses anyone else's.
- The browser comes with the preinstalled `browser-automation` plugin: its server module, its panel and settings in the app, the `penguin browser` command and the Skill. Every Project lists the server module, so the browser is on by default. An administrator can stop the module under **Settings › Plugins**, or take it out of a Project's plugin list; while no Project on the server runs it, the **Browser** panel, the two Browser settings pages and the link menu's **Open in built-in browser** are gone, and `penguin browser status` says the browser is off.

## Open the Browser panel

Open the panel from the top right of the chat toolbar: select **Right sidebar** or **Bottom panel**, then choose **Browser**. If the dock already shows other panels, use its **Add panel** menu. See [Use side panels](/chat#use-side-panels).

The built-in browser keeps a separate set of tabs and an active page for each Session. The panel shows only the current Session's pages, and its automation cannot operate on another Session's tab IDs. Switching conversations hides their pages without reloading them or interrupting playback. Popups belong to the Session that opened them.

Cookies, sign-ins and website storage are shared by Sessions in the same Project. Different Projects use separate browser profiles. After upgrading from the shared browser profile, sign in again or import cookies in each Project; the old global data is retained and is not copied into Project profiles. Browsing history remains shared across the built-in browser.

The sections from [Browse](#browse) to [Clear browsing data](#clear-browsing-data) describe the built-in browser. When agents use your own Chrome, the panel shows [your Chrome's tabs](#in-the-browser-panel) instead.

When an agent opens a page from a conversation you are looking at, the dock switches to the Browser panel by itself, so you can watch.

## Browse

- The tab strip shows each tab's icon and title. Select **+** to open a new tab and **×** to close one.
- The panel always has a tab. When it has none, the first time you open it, after the app restarts, or after the last tab closes, it opens a new tab at once. If an agent closes the last tab while the panel is out of sight, the new tab opens when you show the panel again.
- The toolbar has **Back**, **Forward**, **Reload** (**Stop loading** while a page loads) and the address bar. Type a URL to open it. A bare domain such as `amazon.com` opens over `https://`. Anything else is searched with Bing. While you type, pages from the browser's history are suggested; use the arrow keys and Enter to pick one.
- The toolbar's menu holds **Import from browser…**, **Clear browsing data…**, **Set homepage…**, **Open in system browser** and **Developer tools**.
- A link that opens a new window, and a page's pop-up, open as new tabs. A page can open at most three tabs every five seconds; more are ignored.
- A download asks where to save the file, as the system browser does.

The panel follows the app's light or dark theme; the pages themselves keep their own colors.

## Set a homepage

The homepage is the page every new tab opens: the one **+** opens, the one the panel opens when it has no tab, and a new tab an agent opens without an address. While it loads, the tab already shows the homepage's address. Without a homepage, a new tab shows a start page of common sites (Google, Bing, Baidu, GitHub, Stack Overflow and Wikipedia): select one to open it in that tab, or type into the address bar, which is ready for an address. Each site shows its own icon. PenguinHarness reads the icon from that site and refreshes it once a week; it asks no other site and no icon service. A site it cannot reach shows a plain symbol instead.

1. In the toolbar's menu, select **Set homepage…**.
2. Enter an address. It is read as the address bar reads one: a bare domain such as `example.com` opens over `https://`, and the field shows the page it will open. To take the page on screen, select **Use current page**.
3. Select **Save**.

While a homepage is set, a **Home** button beside **Reload** goes to it. To remove the homepage, select **Clear** in the same dialog and save the empty field.

## Open links from a conversation

In the desktop app, clicking a web link in a conversation opens it in a new tab of the built-in browser and brings the Browser panel up in that conversation's dock; the conversation stays where it is, and one click on it takes you back. To open links in the system browser instead, set **Open links in** to **System browser** on the browser-automation plugin's settings page (it appears only in the desktop app, while agents use the built-in browser). A Ctrl- or ⌘-click, a middle click, or any click while agents use your Chrome always opens the link in the system browser; in a browser window, links keep opening in a new tab.

This covers the links in replies and the web addresses in a tool's output, in notice lines such as **[Aborted]**, and in the messages you send: a tool's output gets its links once it has finished arriving.

A tab opened this way is your page: an agent's command that names no tab never acts on it, and `penguin browser tabs` marks it `[user]`.

Right-click a web link in a conversation, or press Shift+F10 or the Menu key while the link has focus, to open its menu:

- **Open in built-in browser** opens the link in a new tab and brings the Browser panel up in that conversation's dock. It appears while the browser is available. When agents use your Chrome, it reads **Open in agent's Chrome tab** and opens the tab in your Chrome's Penguin group.
- **Open in system browser** opens the link in your default browser. In a browser window, the item reads **Open in new tab**.
- **Copy link address** copies the link.

When text in the conversation is selected as well, **Copy** and **Add to conversation** follow below a divider. Links to files in the Workspace keep opening in the Files panel, and a right-click anywhere else in the conversation keeps the menu for selected text.

## When an agent uses the browser

While an agent is working in a tab, a slow pulsing ring runs around the page, and a bar between the toolbar and the page says what the agent is doing. The agent's commands act on the page through the browser's developer tools, not through your mouse and keyboard, so you can watch without anything moving on your screen. Before an agent types into a page, the keyboard focus moves into that page, the same as when the agent clicks, so its text never lands in the composer or the address bar. If you were typing a message, click back into the composer to go on.

From the agent's first browser command until its reply ends, the tabs it uses are its own. Its pointer is drawn over the page as a dark arrow labelled **Agent** and what it is doing, gliding along the path the agent's mouse takes (to the field it types into too). The bar above the page stays between its commands, and switching tabs in the panel does not move it to the tab you chose.

### Take control

By default the page ignores your clicks, scrolling and keys while the agent holds it, so you cannot change the page under it by accident. Over the page your pointer shows that it is not allowed, and the bar above the page offers **Take control** the whole time; select it to act on the page yourself. The agent's pointer goes, and an action it had under way stops before its next click or key. The agent's turn goes on, but its browser commands wait for you: it says in the conversation what it needs you to do. When you are done, select **Hand back to Agent** on the same bar. The agent asks you to take control itself for steps that are yours alone, such as a CAPTCHA, a two-factor code or a payment confirmation.

To use the page alongside the agent instead, turn on **Let me use the browser while the Agent drives** in **Plugins › Browser automation**. The agent's pointer and its hold on the tab stay, but nothing blocks your input; what the agent sees change on the page then includes what you did. The setting is yours alone, and an agent cannot change it.

A dialog the page opens while an agent acts is answered for it, so the page does not wait on you: an alert is accepted, and a confirmation or a leave-page dialog is dismissed unless the agent asked to accept it. Dialogs that appear while you browse show as usual.

The page on screen is laid out at the size of the panel, so in a narrow panel a site may show its mobile layout. A page you are not looking at, in another tab or while the dock is closed, stays loaded at the size it was last shown at, or at 1280×800 if it was never shown, and the agent keeps working in it.

## Sign in

Sign in to websites in the panel as you would in any browser. Sign-ins and site data are kept between restarts, in the browser's own profile: signing in here does not sign you in to your system browser, and the other way round.

Agents never type your passwords. When a page an agent needs asks for a sign-in, the `browser-automation` skill has it stop and ask you to sign in in the panel, or to import your sign-in from the browser you normally use. In your own Chrome, your sign-ins already apply; when one is missing, the agent asks you to sign in in its Penguin tab.

## Import from your browser

Import copies cookies (which hold your sign-ins) into the current Project’s browser profile and history into the built-in browser’s shared history. The source is one profile of a browser installed on this machine.

1. In the toolbar's menu, select **Import from browser…**.
2. Pick a profile. Profiles are grouped by browser and named as the browser names them.
3. Choose **Cookies & sign-ins**, **History**, or both.
4. Optionally, list the sites to import cookies for, separated by commas, such as `amazon.com, github.com`. A site includes its subdomains. Leave the field empty to import the cookies of every site.
5. Start the import. The dialog shows how many cookies and history entries were found and imported, why each skipped cookie stayed behind (each reason with its count), and anything else worth knowing.

| Browser | macOS | Windows | Linux |
| --- | --- | --- | --- |
| Chrome, Edge, Brave, Vivaldi, Opera, Chromium | Yes | Yes | Yes |
| Arc | Yes | — | — |
| Firefox | Yes | Yes | Yes |

What to expect on each platform:

- **macOS**: Chromium-based browsers encrypt cookies with a key kept in your Keychain, so macOS asks whether PenguinHarness may use the Keychain item named after the browser, such as "Chrome Safe Storage". Allow it; if you deny it, the encrypted cookies are skipped and the result says so.
- **Windows**: Chrome 127 and later protect most cookies with app-bound encryption, which only Chrome itself can read. Those cookies are skipped and counted. To bring them over, [import through your Chrome extension](#import-through-your-chrome-extension), or sign in in the panel. A browser that is running may also hold its cookie file open; close it and import again.
- **Linux**: newer cookies are encrypted with a password kept in the desktop keyring, read through `secret-tool` (from the `libsecret-tools` package on Debian and Ubuntu). Without it those cookies are skipped with a warning.
- **Firefox** stores cookies unencrypted. Cookies kept for a container or partitioned to another site are left out.

### Import through your Chrome extension

When [your own Chrome](#use-your-own-chrome) is connected, the import dialog also lists it under **Through the Chrome extension**. Chrome reads its own cookies and hands them over, so this brings the cookies that app-bound encryption keeps from the import above. It imports cookies only, from the Chrome profile the extension is installed in, into the same Project as any other import.

Chrome then opens a page that names the server asking for the cookies. Nothing is sent until you select **Allow** there. Select **Deny**, close the page, or leave it for two minutes, and nothing is sent. When an import from a profile skipped app-bound cookies and your Chrome is connected, **Import through the Chrome extension** in the result takes you straight to this option.

Only this import needs the `cookies` permission and access to all sites, so the extension does not ask for them when you install it. When you select **Allow**, it asks Chrome for both; if Chrome asks you and you decline, nothing is sent. Chrome keeps them for later imports, which ask on the page above only.

Import only reads: every file is copied to a temporary directory, read there and deleted, and nothing is written to the other browser. Imported history is kept together with the built-in browser's own, up to the newest 5,000 pages. Import is available to administrators only.

From a shell, `penguin browser import --list` lists the profiles and `penguin browser import --from chrome --cookies --domain amazon.com` imports one site's sign-in; `--from chrome-extension` imports through your connected Chrome. See [penguin browser](/cli#penguin-browser).

## Clear browsing data

Select **Clear browsing data…** in the toolbar's menu and choose what to remove: cookies and sign-ins, cached files, site storage, or the browsing history. Cookies, cache and site storage are cleared only for the current Project; clearing history removes it from the built-in browser’s shared history. Other Projects’ sign-ins remain intact.

## Use your own Chrome

Your agents can work in your own Chrome instead of the built-in browser: with your sign-ins, extensions and settings, from the desktop app or from the Web App on any server. The PenguinHarness Browser extension connects your Chrome to the server, and the agents drive only the tabs you let them have.

### Install the extension

We recommend installing from the Chrome Web Store, which keeps the extension up to date:

1. Open [PenguinHarness Browser](https://chromewebstore.google.com/detail/penguinharness-browser/dodgfhpcbmkjfcbgnoidablfgjjhhmgp) in the Chrome Web Store and select **Add to Chrome**.
2. Pin **PenguinHarness Browser** to the toolbar from the extensions menu, so its icon shows whether it is connected.

Where the Chrome Web Store cannot be reached, install the zip file published with each release instead:

1. Download [penguin-browser-extension.zip](https://github.com/Prism-Shadow/penguin-harness/releases/latest/download/penguin-browser-extension.zip) and unzip it.
2. In Chrome, open `chrome://extensions` and turn on **Developer mode** at the top right.
3. Select **Load unpacked** and pick the unzipped folder.
4. Pin the extension to the toolbar as above.

Chrome reminds you about extensions in developer mode when it starts; the extension keeps working. To update, unzip the new release over the same folder and select the reload icon on the extension's card.

Either way, Chrome opens the extension's pairing page once it is installed. Both carry the same extension ID, so Chrome holds only one of them: to move from the zip to the store, remove the loaded copy in `chrome://extensions` first, then install from the store and pair it again.

The extension's pages follow Chrome's language (Chinese in a Chinese Chrome, English otherwise) and your system's light or dark setting. The globe and the theme button at the top of the pairing page and the popup change either one; the choice reaches both pages at once, and a language choice also the toolbar icon's tooltip.

### Pair it with the server

Pairing gives your Chrome a key to your account on one server. You need the server address and a one-time pairing code from the Web App.

1. In the Web App, open the **Browser** panel. When the agents use your Chrome and none is paired, the panel shows the pairing steps itself; otherwise select **Connect your Chrome** or **Connect another Chrome** in **Settings › Browser**.
2. The **Connect your Chrome** dialog shows the **Server address** and the **Pairing code**, each with a copy button. The code works once, for 10 minutes; **New code** replaces it.
3. In Chrome, select the extension's icon, then **Settings**, which opens the pairing page. Paste the server address and the code, and select **Connect**.

The dialog's **Waiting for Chrome…** turns into **Connected** and the dialog closes. The server address is the one your browser shows for the Web App, so a server behind a reverse proxy pairs at its public address. The desktop app's address is `http://localhost:<port>`; if the port ever changes, pair again.

Settings › **Browser** lists your paired Chromes with their name, extension version, last connection and a dot that shows the one connected now. **Revoke** asks first, then disconnects that Chrome and ends its key: agents can no longer use it, and it has to be paired again.

### In the Browser panel

When agents use your Chrome, the panel shows their tabs rather than pages:

- The tab strip lists the tabs the agents drive in your Chrome. **+** opens a new tab there, at the homepage or a blank page, and **×** closes one.
- The toolbar has the address bar, which opens an address in the active tab, and the menu.
- In place of the page, the panel says **This tab is open in your Chrome**. **Show in Chrome** brings Chrome to the front on that tab.
- While an agent acts in a tab, a pulsing ring and an icon in the toolbar say so.
- When your Chrome is not connected, the panel says **Chrome is not connected**, names the paired Chrome, and offers **Reconnect help**. When an administrator has turned Chrome connections off, it says **Chrome connections are off**.

The menu's status row reads **Chrome: connected · <name>**, **Chrome: not connected**, **No Chrome paired** or **Chrome connections are off**, with **Connect your Chrome…** or **Manage…** beside it.

### What the agent can reach

The agent drives only these tabs:

- The tabs it opens. They open in a blue tab group named **Penguin**, one per window (**Penguin · <server>** when Chrome is paired with several servers).
- A tab you hand over: select the extension's icon on that tab, then **Add this tab**. It moves into the Penguin group.
- Pages those tabs open, such as a pop-up or a link opened in a new tab.

It cannot see or touch your other tabs and windows, your passwords, your history or your downloads, and it cannot read or change Chrome's cookies directly. The one exception is an [import into the built-in browser](#import-through-your-chrome-extension) that you allow on the page Chrome shows. Raw DevTools commands that would reach them are refused (`cdp_refused`). Chrome's own pages (`chrome://`), the Chrome Web Store and local files cannot be driven at all. Import, clearing browsing data and the browsing history belong to the built-in browser; Chrome keeps its own.

What reaches the server is what the agent asks of a driven tab, as with the built-in browser: the page as simplified HTML or text, the values its scripts return, screenshots and the text of dialogs. A script in the page can read the cookies the page itself can read; HttpOnly session cookies leave Chrome only through an import you allow.

### Take a tab back or stop the agent

- While the agent works, Chrome shows a bar saying **PenguinHarness Browser started debugging this browser**. It goes away a minute after the agent's last command, and comes back with the next one. **Cancel** on that bar takes every tab back at once; the agent cannot use them again until you hand them over.
- To take one tab back, drag it out of the Penguin group, close it, or select the extension's icon on it and choose **Release this tab**. The agent's next command on it fails with `tab_released`, and it opens a new tab instead.
- **Take control** in the extension's popup, or on the tab's card in the Browser panel, lets you use a tab the agent holds while its input is blocked, as in [the built-in browser](#take-control). The agent waits until you select **Hand back to Agent**. While the agent holds a tab, Chrome's debugging bar stays.
- **Pause** in the extension's popup stops every command until you select **Resume**. The tabs stay where they are.
- **Revoke** the Chrome in **Settings › Browser**, turn the extension off in `chrome://extensions`, or, in the desktop app, switch back to the built-in browser.

### Several servers and several Chromes

One extension can be paired with several servers, such as the desktop app and a hosted Web App. Each server's tabs get a group of their own. You can pair several Chromes with your account, on different computers: one is connected at a time, and the last one to connect takes over.

### Behind a reverse proxy

The extension connects to the server over a WebSocket at `/api/builtin-browser/extension/ws`. A reverse proxy must forward the `Upgrade` header for that path, as it does for the terminal stream. The pairing request comes from the extension's own origin, and the server answers it for that origin alone.

## Use the Chrome on the server's machine

The server can run a Chrome of its own: a headless one, on the machine the server runs on, with no window on that machine's screen. It is what makes the browser work for a Workspace on a remote machine. The agent's shell and its browser are on the same machine, so `http://localhost:3000` in the browser is the dev server the agent just started there.

### What it needs

- Google Chrome or Chromium on the server's machine. The server looks for `google-chrome`, `google-chrome-stable`, `chromium`, `chromium-browser` and `chrome` on its `PATH`, then in the standard install locations of macOS, Windows and Linux. It never downloads a browser.
- To use another one, an administrator sets its path: `PUT /api/builtin-browser/settings` with `{"chromePath": "<path>"}`, an absolute path on that machine (`null` goes back to looking for one).
- An administrator account. This Chrome browses from the server's own place on the network, like the built-in browser on the desktop, so members are not offered it. An agent uses it when the person driving its conversation is an administrator; through the hub, you reach a machine as its administrator.

When the machine has no Chrome, the browser is unavailable with `hosted_no_chrome`. When the one found does not start, it is unavailable with `hosted_launch_failed`, and the status carries Chrome's own error line. The server never turns Chrome's sandbox off, so a server running as root cannot start it: run the server as an ordinary user.

### When it is used

- It is the default for an administrator who has chosen nothing, is not in the desktop app and has paired no Chrome of their own, on a machine that has a Chrome. This is the case on a remote machine, in Docker and under `penguin web`.
- Otherwise choose it yourself: see [Switch between backends](#switch-between-backends).

Chrome starts with the first command that needs it; asking for the status or the tab list does not start it. It stops by itself after ten minutes with no tab open, and with the server. If it exits unexpectedly, its tabs are gone and the next command starts it again.

### Watch and use its tabs

The panel shows the tabs of that Chrome, and, in place of a page, a live picture of the selected tab. Click, scroll and type on the picture as you would on the page: your input goes to the page on the server's machine. The page is laid out to the size of your panel. The picture is sent only while somebody is looking, at most 15 times a second, and only when the page changes.

To sign in to a website for an agent, open the sign-in page (or let the agent open it) and sign in on the picture. The sign-in stays in this Chrome's own profile, `builtin-browser/hosted-profile` in the data root, which holds none of the sign-ins you have elsewhere. On Linux its cookies are not encrypted with a desktop keyring's key (a server has no keyring); the directory is readable by the server's user only.

### What the agent can do

Everything `penguin browser` does, as on the other backends. Import, history and clearing data belong to the built-in browser and answer `not_supported` here. Raw DevTools Protocol commands are not restricted beyond the tab itself, since the profile holds only what was done in this Chrome.

## Switch between backends

You choose which browser your agents use:

- In **Settings › Browser**, under **Browser agents use**.
- In the menu of a machine's **Browser** panel — and of this server's while its agents use the Chrome on this machine — the same choice, for an administrator: **Built-in**, **System Chrome**, **Chrome on this machine**.

A notice confirms the switch, such as **Agents now use your Chrome**. While an agent is acting in the browser, the switch is refused with **An agent is using the browser; switch once it is done**. Switching closes nothing: the built-in browser's tabs stay open in the background, the Penguin tabs stay in Chrome, and the server's Chrome keeps its tabs. Every window of the app follows the switch. The built-in browser is offered only in the desktop app, and to administrators; the Chrome on the server's machine only to administrators. A member has only their own Chrome, and the choice does not appear.

## Turn Chrome connections off

An administrator can stop every user's Chrome from connecting: in **Settings › Chrome extension**, turn off **Allow Chrome extension connections**. It is on by default. Turning it off asks first, then disconnects every connected extension at once, and the Chrome backend is unavailable for everyone (`extension_disabled`). Pairings are kept: turning it back on lets the extensions reconnect, within an hour.

## Drive it from the command line

`penguin browser` drives the tabs from a shell, and it is how agents use the browser, on every backend alike. The preinstalled `browser-automation` plugin teaches them the loop: open a page, read it, act with JavaScript, and check what changed. `penguin browser status` names the backend in use; agents cannot change it.

```bash
penguin browser open https://www.amazon.com/your-orders/orders
penguin browser scan --text
penguin browser exec <<'EOF'
return [...document.querySelectorAll('.order-card')].length;
EOF
```

- `scan` prints what is in the viewport as simplified HTML, or as text with `--text`, each interactive element marked with a ref such as `[@12]` that `click`, `type` and `wait` take; `--full` reads the whole page, where long lists are cut to three items with a hint naming the selector of the rest, and `--within` one element. Hidden, floating and covered elements are dropped; a closed menu stays as one line marked `hidden`.
- `exec` runs JavaScript in the page and reports its return value, how many elements changed, messages that appeared and vanished, and tabs that opened.
- `click` and `type` send real mouse and keyboard input, which pages cannot tell from a person's.
- `screenshot`, `cdp` (a raw Chrome DevTools Protocol command) and `history` cover the rest.

Every command and its output format are in the [CLI Reference](/cli#penguin-browser).

## Performance

This section is about the built-in browser; your own Chrome manages its own tabs.

Every tab is a whole web page with memory of its own: a busy shopping or news site takes 100 to 300 MB, and some take more than 1 GB. The app watches how much the browser uses and tells you before it gets too much.

- **A warning before trouble.** When the tabs together use more than 1.5 GB of memory, when this computer has less than 10% of its memory free (not measured on macOS), or when more than 12 tabs are open, an amber warning icon appears in the browser's toolbar. Its tooltip says how much memory the browser uses and in how many tabs. A notice pops up once when the warning starts, and the tabs using the most memory carry a small warning mark in the tab strip. Close the tabs you no longer need. `penguin browser status` prints the same figures on a `memory:` line, and a `warning:` line while the warning lasts.
- **Background tabs run slower.** A tab no agent is using may have its timers slowed to about once a second while it is out of sight, as a browser does with background tabs. A tab an agent works in runs at full speed, during each action and for 30 seconds after it, and so does a new tab while it loads.
- **A crashed page stays a tab.** When a page's process ends (it crashed, or the system took its memory back), its tab shows **This page crashed** with a **Reload** button instead of an empty area, and the rest of the app carries on. An agent that uses that tab gets `tab_crashed` at once. If the app's own window fails, it reloads, waiting longer between tries if it keeps failing; the browser's tabs close with it.
- **A log for bug reports.** The desktop app records what its processes do in `desktop.log`, including every process that ends unexpectedly and why. The file stops at 5 MB and starts again, keeping the previous one as `desktop.log.1`. Attach both when you report a crash:

| System | Log file |
| --- | --- |
| macOS | `~/Library/Application Support/PenguinHarness/logs/desktop.log` |
| Windows | `%APPDATA%\PenguinHarness\logs\desktop.log` |
| Linux | `~/.config/PenguinHarness/logs/desktop.log` |

## How it works

- Each tab is a Chromium page hosted by the desktop app. Pages in one Project share a persistent profile; different Projects have separate profiles. Pages see an ordinary Chrome browser.
- The server drives pages through the Chrome DevTools Protocol, relayed by the desktop app. Reading, running scripts, clicking and typing all happen on the server's side of that link, so they improve with server updates.
- Pages are read and changes are tracked by scripts adapted from [GenericAgent](https://github.com/lsdefine/genericagent) (MIT): its DOM simplification and its `web_scan` / `web_execute_js` design.
- The history and the homepage are files in the data root, `builtin-browser/history.json` and `builtin-browser/settings.json`. Cookies and site storage live in the desktop app's own profile directory.
- With your own Chrome, the server sends the same commands over the extension's WebSocket, and the extension relays them through Chrome's debugger to the tab. Each paired Chrome has its own key, which travels in the WebSocket's subprotocol, never in an address; the server stores only a hash of it. The extension asks for no access to page content of its own and adds nothing to the pages.
- With the Chrome on the server's machine, the server starts Chrome headless with `--remote-debugging-pipe` and speaks the DevTools Protocol to it over that pipe. No debugging port is opened, so no other process on the machine can attach. The picture in the panel is Chrome's screencast, sent as an event stream (`GET /api/builtin-browser/tabs/:id/view`), and your input goes back as `POST /api/builtin-browser/tabs/:id/input`; through the hub, both travel the same proxy as every other request to the machine.
- Everything goes through the server's `/api/builtin-browser` routes. The built-in browser, the Chrome on the server's machine, import, history and clearing data are for administrators; any signed-in user can pair and use their own Chrome. See [Agent Browser](/server-api#agent-browser).

## Limits

| Limit | Value |
| --- | --- |
| Where it works | Built-in: the desktop app only. Your own Chrome: any server that allows it, Chrome 116 or later. The server's Chrome: any server whose machine has Chrome or Chromium, for administrators |
| Tabs | 20 at most per backend; a new tab beyond them is refused (`too_many_tabs`) |
| Connected Chromes | One per user at a time; the last one to connect takes over |
| Pages your Chrome cannot drive | `chrome://` pages, the Chrome Web Store, local files |
| Import, clear data, history | The built-in browser only (`not_supported` on the other backends) |
| The server's Chrome | Always headless; stops after 10 minutes with no tab; never started without its sandbox |
| The picture of a tab | JPEG frames, at most 15 a second, only while somebody watches |
| Pairing code | Works once, for 10 minutes; five wrong tries end it |
| Load warning | Over 1.5 GB of memory in the tabs, under 10% of this computer's memory free, or over 12 tabs |
| `scan` body | 12,000 characters by default for the viewport, 35,000 with `--full` or `--within` (`--max-chars`); a third of that with `--text` |
| `exec` return value shown | 8,000 characters; `--save` writes all of it to a file |
| `exec` script time | 15 seconds by default (`--timeout`) |
| Page load wait | 15 seconds for `open` |
| History | The newest 5,000 pages, imported ones included |
| Windows cookie import | Chrome's app-bound cookies (Chrome 127 and later) cannot be read from its files; import them through the Chrome extension |
