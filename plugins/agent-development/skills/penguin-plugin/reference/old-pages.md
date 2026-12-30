# Pages that exist already

Only for an app that was built before `@prismshadow/penguin-kit`: it keeps running, and a small change
stays in the way it is written. A new page, and an old one you rebuild, is written as SKILL.md says
under *The page*. One library per workbench: never both on its pages.

## TSX with `@prismshadow/penguin-ui`

The components and their props are in the workbench's own folder since its page was first loaded: search
`.harness/ui/node_modules/@prismshadow/penguin-ui/index.d.ts` for the name; it is too long to read whole.

Once `ui/` holds a `.tsx` file, every HTML page under it gets the components' stylesheet instead of `/workbench-ui.css`, so plain pages beside it lose their `wb-*` look: convert a workbench's pages together.

**A TSX page** gets the components' stylesheet from the server, and the Web App leaves `/workbench-ui.css` out of it: no `--wb-*` variables, no `wb-*` classes. The components follow the theme by themselves and take their look from props such as `variant`, `tone` and `size` (`<Badge tone="done">Resolved</Badge>`). Style your own elements in a stylesheet of your own, under class names of your own, reading the tokens the components paint with: `--ui-canvas`, `--ui-surface`, `--ui-fg`, `--ui-fg-muted`, `--ui-line`, `--ui-accent`, `--ui-accent-fg`, `--ui-radius-md`, `--ui-font-mono`, `--ui-tone-<tone>-fg`, `-bg` and `-line`, and for a focus ring the whole line, `outline: var(--ui-focus-ring)`. No Tailwind classes on your own elements: only the classes the components use are compiled, so some would work by chance and the rest silently do nothing. No rules on bare elements (`button`, `input`, `table`): yours would beat the components' own, which sit in cascade layers, and for the same reason never link `/workbench-ui.css` into a TSX page.

## Plain JS

**A plain-JS page** gets `/workbench-ui.css` injected first in the head: a base stylesheet that styles plain HTML (headings, lists, forms, tables, code) to match the app and exposes `--wb-bg`, `--wb-surface`, `--wb-fg`, `--wb-muted`, `--wb-border`, `--wb-hover`, `--wb-accent`, `--wb-accent-fg`, `--wb-radius` (a box radius, not a pill), `--wb-font`, `--wb-mono`, the tone colours `--wb-tone-<tone>-fg`, `-bg` and `-line`, plus the classes `wb-primary` (a button), `wb-card`, `wb-rows`, `wb-row`, `wb-muted` and `wb-badge`, a status pill coloured by `data-tone` (`neutral` without one), e.g. `<span class="wb-badge" data-tone="done">Resolved</span>`. The `--wb-*` names are only ever added to, never renamed. The `--ui-*` tokens underneath are readable too, but they follow the app's token contract and can be renamed with it, and as inline styles on the root no stylesheet of yours overrides them: to restyle, redeclare `--wb-*` on `:root`. Your rules for an element or a class win over `/workbench-ui.css`, except that a `wb-primary` button keeps its colours; so any other button without a background, or with one of yours, needs its own hover. Write no `outline: none` for `:focus` without a ring of your own. Linking `/workbench-ui.css` yourself makes the page look right when opened outside the app too.

The body paints nothing in either kind. For a solid sheet: `body { background: var(--wb-canvas); }` on a
plain page, `var(--ui-canvas)` in a TSX page's stylesheet.

## The app's top row, without the kit

**A page can put its title and buttons on the app's top row.** In the app's window every page has them there. An old page keeps its own header unless it asks for the row: set `"titleRow": true` beside `src` in the tab's `renderer.iframe`, then post the whole row when the page starts and again each time anything on it changes. The app draws it in its own style and tells you what was pressed.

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
- While the row shows what you said, the page's root has `data-title-row`. Put your header away by it (`:root[data-title-row] header { display: none; }`), and keep the header itself: a dock, a phone, the full page and an older app show no such row and set no attribute.
- Until your first message the row has the app's name, so use the same name as the title of the first screen.
