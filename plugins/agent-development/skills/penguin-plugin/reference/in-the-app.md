# An app's place in PenguinHarness

## The App Center tile

The App Center (`/apps` in the sidebar) is the Project's home screen: a grid of tiles, each a workbench's icon and name, that open the workbench in a window over the grid (or full screen from the tile's menu). The user arranges the tiles and folders themselves. Every workbench with a tab is on it unless its `package.json` says otherwise; `penguin.appCenter`, beside `penguin.version` and `penguin.modules`, says how it is shown:

```json
"penguin": {
  "version": "2026.11.29.1",
  "appCenter": { "title": "Tickets", "titleZh": "工单", "icon": "ticket", "iconHue": "amber", "colorIcon": "ui/icon.svg", "tab": "main" },
  "modules": [ … ]
}
```

- `show` is optional: `false` keeps the workbench off the App Center, which is what a user who asks for no tile wants; without it, or without `appCenter`, the workbench is shown.
- `title` and `titleZh` are optional, at most 60 characters each; without them the shortcut takes the first tab's titles, then the package name.
- `icon`: set it. It is a [Lucide](https://lucide.dev/icons) icon id, the kebab-case name at the end of the icon's lucide.dev page (`receipt`, `calendar-days`, `file-search`, `square-kanban`). Every tile draws it on a tinted rounded square: 48 px in the App Center, 16 px in the sidebar and the app pickers, a pale tile with deep ink in the light theme and the reverse in the dark. The server checks only the shape (lowercase words joined by hyphens), so spell an id that exists: one Lucide lacks draws the default icon, as does no `icon` at all (a drawing and hue picked from the workbench id). An image path under `ui/` (the earlier form) still loads but no tile draws it; the tile's picture, when you want one, is `colorIcon`.
- `iconHue` is optional: one of `red`, `amber`, `green`, `teal`, `blue`, `violet`, `pink`; without it the workbench id picks one. Anything else is a declaration that does not hold up.
- Choosing the icon (as in PenguinHarness's own App Center):
  - Draw what the app does, not its name or format: an expense log is `receipt`, not `notebook`; a release calendar `calendar-days`; a citation checker `quote`. Prefer a concrete object (`file-search` over `search`).
  - Never an icon that only says "an app": `sparkles`, `box`, `package`, `app-window`, `layout-grid`, `blocks`, `puzzle`, `star`, `zap`.
  - Never a built-in app's icon: `layers` (Models), `shopping-bag` (Plugins), `server` (Machines), `coins` (Cost Center), `brain` (Memory), `activity` (Task Manager), `square-terminal` (Terminal), `globe` (Browser); take a neighbour such as `chart-line`.
  - Hue by meaning, only when one fits: `red` dates and deadlines, `amber` boards and documents, `green` money and growth, `teal` the web and reading, `blue` data, search and infrastructure, `violet` models, writing and review, `pink` images and media. Otherwise leave `iconHue` out. A hue never means a status (red is not "failed").
- `colorIcon` is optional: the app's full-colour icon, a file under `ui/` — SVG, PNG, JPEG, WebP, GIF or AVIF, at most 256 KB, served as an image (never put into the page as markup), never a monochrome SVG. The server checks its bytes, so its extension must match what it is (`.jpg` or `.jpeg` for JPEG), and an SVG must be plain (no script, animation, event handlers, links or external references). It fills the App Center tile and the sidebar's round mark edge to edge, so draw it as a full-bleed square — no rounded corners, border or drop shadow of its own; the tile rounds and shades it — whose subject still reads at 20 px. A bad `colorIcon` costs only itself: the tile draws `icon` instead and `.build/status.json` lists the fix in `hints`. Docks, launchers and the `+` menu keep drawing `icon`, so give an app both.
- `tab` is optional: the key of the tab the shortcut opens; the first tab without it.

When you build an app, give it a `title`, a `titleZh`, an `icon` and a `colorIcon` so its tile reads well, and leave `show` out unless the user asks for no tile. While the server is loading your files the tile shows a building ring and does not open; a failed load leaves it marked, and its menu shows the error from `.build/status.json`. A declaration that does not hold up does not stop the load: the workbench loads, has no shortcut, and `.build/status.json` lists the fix in `hints`. A tile installed from a plugin links to the plugin in the market. The user turns the shortcut on or off with the switch on the workbench's row in the Agent's settings, which rewrites `penguin.appCenter.show` in the installed copy and records a version: read that file before editing it again, and for a plugin's app carry the value into the package's workbench `package.json` before your next sync, or the sync turns it back. For an administrator the App Center also lists the apps of the Project's connected machines, each labelled with its machine; one out of reach keeps the tiles it last showed, which do not open until it answers again.


## See-through, and the app's top row

A page that takes its colors from the kit follows the user through every theme, accent, font and light/dark change by itself. Pick a status the way the app does: `<Status status="running">`, `pending` for what waits, `success`, `warning`, `error`; color stands on the icon, not on the box around it.

**The page is see-through.** In the app a page's body paints nothing, so whatever the app shows under the chat — the theme's page colour, the Frost sheet, the user's wallpaper — shows through the page as it does under the conversation. Leave the body without a background to keep that. For a solid sheet (a drawing surface, a page that must not show an image behind it), give your outermost element `bg-background`. Cards, inputs and buttons keep their own fills.

**A page can put its title and buttons on the app's top row.** In the app's window every page has them there. Yours keeps its own header unless you ask for the row: set `"titleRow": true` beside `src` in the tab's `renderer.iframe`, then post the whole row when the page starts and again each time anything on it changes. The app draws it in its own style and tells you what was pressed.

```js
parent.postMessage({ type: "penguin:title-row", row: {
  title: "Harbour plan",
  status: "Saved",                                   // optional, a few words beside the title
  back: { id: "decks", label: "All decks" },         // optional, the arrow before the title
  buttons: [
    { id: "file", label: "File", menu: [[{ id: "new", label: "New…" }], [{ id: "save", label: "Save", shortcut: "⌘S" }]] },
    { id: "list", label: "History", value: "3", choices: [{ value: "3", label: "Tide tables" }] },
    { id: "rail", label: "Ask AI", icon: "panel", pressed: true },
    { id: "present", label: "Present", icon: "play", primary: true },
  ],
  disabled: false,                                   // true while a dialog of yours is open
} }, location.origin);

addEventListener("message", ({ source, origin, data }) => {
  if (source !== parent || origin !== location.origin || data?.type !== "penguin:title-row-press") return;
  press(data.id, data.value);                        // `value` only for a list of choices
});
```

- `buttons` holds buttons, menus (`menu`, groups of entries) and lists (`choices` with the `value` that holds). `icon` is `panel` or `play`; `primary` marks the one main action. Every button and entry takes `disabled`, and each `id` is used once. A text field never goes on the row: leave a search field in the page.
- A message replaces the one before it: say all of the row again, with the buttons that are there now. `row: null` takes it back.
- While the row shows what you said, the page's root has `data-title-row`. Put your header away with it, `in-data-title-row:hidden` on the `PageHeader`, and keep the header itself: a dock, a phone, the full page and an older app show no such row and set no attribute.
- Until your first message the row has the app's name, so use the same name as the title of the first screen.


## Its place in the address

A page with places of its own — a list, one item, a filter — can keep where it is in the app's address, so a reload, a link, Back and Forward come back to it. The window's address is `/apps?app=<agent>/<workbench>&at=<place>` and the full page's `/app/<project>/<agent>/<workbench>[/<tab key>]?at=<place>`: `at` is a path and query inside the page, starting with `/` (at most 2048 characters, URL-encoded in the address; its root is no `at` at all). Two messages carry it, posted between the page and `window.parent` on the app's own origin:

- `{ type: "penguin:location", at }` goes both ways. The frame's `src` carries the starting place as its fragment (`#<at>`; no fragment is the root), so read `location.hash` when the page starts. Post `parent.postMessage({ type: "penguin:location", at }, location.origin)` each time the page moves inside itself: the host replaces `at` in its address without adding a history entry, so move with `history.replaceState`, never `pushState`. When the host's own address moves (Back, Forward, a pasted address) it posts the same message to the page, which goes there without reloading. An address with no `at` (the tile, the sidebar) brings a running window back where the page already is. A workbench of several pages keeps one place: switching to another page starts that page at its root.
- `{ type: "penguin:navigate", to }` asks the host to take the user to `to`, a path of the Web App that starts with a single `/` and is not under `/api/` — a conversation, `/chat/<sessionId>`, say. The window is minimized first and keeps running, so Back returns to it. A minimized window's request is ignored.

The host takes either message only from its own frame and origin; take one only when `event.source === window.parent` and `event.origin === location.origin`. A page that posts neither is shown as before. The page's root element also carries `lang` (`zh-CN` or `en`) and `data-project-id`, kept current when the user switches language or Project, beside the theme the host writes into it.


## Filling the app

A page can be shown as the whole app — no sidebar, no chat, no tab strip — at `/app/<project>/<agent>/<workbench>[/<tab key>]` (the workbench's first tab when no key is given): the tab's *Fill the app* button goes there, `penguin web --app <project>/<agent>/<workbench>[/<tab key>]` opens the browser straight onto it, and the page itself can ask with `parent.postMessage({ type: "penguin:fill-app" }, "*")`. The floating *Exit full screen* button returns to the same Agent and workbench tab. The command palette also offers *Exit full page*. Its chord is Ctrl+Alt+P (⌥⌘P on macOS) unless the user rebound it under Settings › Keyboard shortcuts. A key pressed inside the page reaches the app only when the page has not handled it, so a page must not intercept that chord.
