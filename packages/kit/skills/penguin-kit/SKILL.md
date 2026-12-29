---
name: penguin-kit
description: >
  Read before you write, change or review a PenguinHarness Web App screen (packages/web/src,
  library/*/src/web, plugins/*/src/web) or any code that imports @prismshadow/penguin-kit, also for
  a small change to an existing screen: which component to use, its props, the design rules, whole
  screens to start from, and the rules for each flow (deletes, forms, status, search, approvals,
  empty and loading states, which surface opens). Also for porting shadcn/ui or Radix code to the
  kit, and for a shadcn snippet that fails to type-check against it (asChild, delayDuration,
  type="single"). Not for a Workbench page: penguin-plugin holds what its page needs of the kit.
---

# Penguin Kit

The kit is shadcn/ui’s API (component names, part names, props, `variant` and `size` values) on [Base UI](https://base-ui.com), styled in the PenguinHarness design language. If you know shadcn/ui, your first guess is usually right; this skill lists where it is not.

It is a **package**, not a copy-paste registry. Import every part from `@prismshadow/penguin-kit`. There is no `components/ui/` folder, no `components.json` and no `npx shadcn add`.

## Workflow

1. **Name the flow and read its page.** Deleting, filling in a form, searching, waiting, asking for approval, showing a status, opening a panel: each has one in `plugins/agent-development/skills/penguin-plugin/kit/flows/`, listed under [Patterns](#patterns). It says which surface opens, what the words are and which states to draw. Do this for a small change too, a button or a row.
2. **Look for a whole screen** to start from in [Blocks](#blocks).
3. **Find the components** in the [catalogue](#catalogue). Prefer the obvious composition a shadcn/ui user would write.
4. **Read each one’s page**, `plugins/agent-development/skills/penguin-plugin/kit/<component>.md`: what to import, props, usage, composition, a whole example, and where it differs from shadcn/ui. They are the pages that users’ Agents get, so what they say of an app’s page (providers are set up already) doesn’t hold for a screen of ours. Every example is in `packages/kit-site/src/content/components/<name>.mdx`.
5. **Use each part as it is.** Lay parts out with `className` (`flex`, `gap`, `w-full`); choose their look with `variant` and `size`. No `[&…]` into a part, no `!`, no CSS over a `.pk-` class, no `<button>` or `<input>` of your own, no one-off size or color such as `text-[13px]`. Only a value that is measured, follows the hand or follows the data is yours to set, and a variable that the part’s page names, such as `--stat-gap`. **When a part or a prop is missing, add it to the kit first**: `packages/kit/AGENTS.md`, in a commit of its own, with its page and test. Never draw it in the screen, not for one place and not for now.
6. **Write the code** with the [conventions](#api-conventions) and the [design rules](#design-rules) below.
7. **Check it.** Type-check: most Radix habits fail there, and the three that do not are in [Common mistakes](#common-mistakes). In this repo, also run `node scripts/check-ui-rules.mjs`.

## Install and set up

Full steps: [references/installation.md](references/installation.md). In short, the kit needs React 19 and a bundler that compiles TypeScript from `node_modules` (Vite does). Inside the PenguinHarness repo, depend on `"@prismshadow/penguin-kit": "workspace:*"` and `lucide-react`.

```css title="app.css"
@import "tailwindcss";
@import "@prismshadow/penguin-kit/styles.css";
@import "@prismshadow/penguin-kit/fonts.css";
```

Applications that do not run Tailwind can build the kit first and import `@prismshadow/penguin-kit/prebuilt.css` instead of the Tailwind and Kit CSS entries. Both setups include the kit’s layout utilities.

A plugin’s screen in this repo (`plugins/*/src/web`) is built with the Web App and uses the kit like any other screen. A Workbench page imports it too, and the server sets up the styles and the providers: write one with the `penguin-plugin` skill. A web plugin installed at run time can’t import the kit: it gets React and `@prismshadow/penguin-ui`, and other packages are refused by name. Never import Base UI or a file inside the kit from outside it.

Put `class="style-penguin"` on `<body>` (or any ancestor of the kit). Without it every component renders unstyled and nothing reports an error. Dark mode is a `dark` class on an ancestor, usually `<html>`.

Mount the providers once, at the root:

```tsx title="main.tsx" fragment
import * as React from "react"
import { createRoot } from "react-dom/client"

import { KitProvider, Toaster, TooltipProvider } from "@prismshadow/penguin-kit"

import "./app.css"

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <KitProvider locale="en">
      <TooltipProvider>
        <App />
      </TooltipProvider>
      <Toaster />
    </KitProvider>
  </React.StrictMode>
)
```

- `KitProvider` sets the language of the kit’s own strings (`Close`, `Loading`, screen-reader labels): `locale="zh"` or `"en"`, `strings={{ … }}` to override one. See [references/i18n.md](references/i18n.md).
- `TooltipProvider` shares tooltip delays. `<Toaster />` renders what `toast()` adds; keep it inside `KitProvider`.

## API conventions

- **Names are shadcn/ui’s.** `Dialog`, `DialogTrigger`, `DialogContent`, `DialogHeader`, `DialogTitle`, `DialogDescription`, `DialogFooter`, `DialogClose`. Parts are flat exports, never namespaces (`ToolHeader`, not `Tool.Header`).
- **Composition, not configuration.** Content is children: a dialog’s buttons go in `<DialogFooter>`, a menu’s items are `<DropdownMenuItem>` children. Only these take data: `Combobox`, `Select` and `DataTable` (`items`, `columns`), because shadcn/ui’s do; `LogViewContent` takes `lines: string[]` and no children, because it virtualizes a log of any length; `Markdown` takes its source as a string child and its sources as `citations`.
- **`render`, never `asChild`.** Base UI composes through the `render` prop. When the rendered element is not a `<button>`, add `nativeButton={false}`.

```tsx
import { Button, Dialog, DialogContent, DialogTitle, DialogTrigger } from "@prismshadow/penguin-kit"

export function Example() {
  return (
    <>
      <Dialog>
        <DialogTrigger render={<Button variant="outline" />}>Open</DialogTrigger>
        <DialogContent>
          <DialogTitle>Rename session</DialogTitle>
        </DialogContent>
      </Dialog>
      <Button nativeButton={false} render={<a href="/docs" />}>
        Docs
      </Button>
    </>
  )
}
```

- **`variant` and `size` only, with shadcn/ui’s values.** Button `variant`: `default | outline | secondary | ghost | destructive | link`; `size`: `default | xs | sm | lg | icon | icon-xs | icon-sm | icon-lg`. Other components reuse the words (`<DropdownMenuItem variant="destructive">`, `<Badge variant="outline">`). There are no boolean modes (`danger`, `ghost`, `block`).
- **Controlled state uses Base UI’s names**: `open` / `defaultOpen` / `onOpenChange`, `value` / `defaultValue` / `onValueChange`, `checked` / `onCheckedChange`. Base UI’s values differ from Radix’s: `Accordion` and `ToggleGroup` values are arrays, `Select` passes `string | null`, `Slider` passes `number | readonly number[]`, and `onOpenChange(open, details)` reports why (`details.reason`, `details.cancel()`).

```tsx
import * as React from "react"

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@prismshadow/penguin-kit"

const models = [
  { label: "Opus", value: "opus" },
  { label: "Sonnet", value: "sonnet" },
]

export function Settings() {
  const [model, setModel] = React.useState("opus")
  return (
    <>
      <Select items={models} value={model} onValueChange={(value) => setModel(value ?? "opus")}>
        <SelectTrigger aria-label="Model">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {models.map((m) => (
            <SelectItem key={m.value} value={m.value}>
              {m.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Accordion defaultValue={["general"]}>
        <AccordionItem value="general">
          <AccordionTrigger>General</AccordionTrigger>
          <AccordionContent>Applies to every session.</AccordionContent>
        </AccordionItem>
      </Accordion>
    </>
  )
}
```

- **Icons** are `lucide-react` components passed as children, by their `…Icon` names (`PlusIcon`, not `Plus`). The kit sizes them; pass no `size`.
- **Styling** is `className`, merged with `cn()` so yours wins. There are no `style`-shaped props (`width`, `gap`); `color` on a part names a kind, never a CSS color. Use semantic color classes only.
- **Copy** comes from you: the kit holds no product strings beyond its own labels, which `KitProvider` translates.

Porting Radix-era shadcn/ui code? Every habit that needs a different spelling, and why, is in [references/coming-from-radix.md](references/coming-from-radix.md).

## Kit defaults that differ from shadcn/ui

These are deliberate. A prop you pass always wins over the kit’s default.

<!-- generated:defaults -->
| Component | shadcn/ui | Kit | Where it is recorded | Override |
|---|---|---|---|---|
| `TooltipProvider` | `delay={0}` | `delay={500}` before the first tooltip; neighbours then open at once | DESIGN.md §Motion | `<TooltipProvider delay={0}>` |
| `DialogContent`, `SheetContent` | Base UI’s initial focus: the first tabbable element | the first control outside the footer, else the close button; never a footer action | DESIGN.md §Focus and state | `initialFocus={ref}`, `initialFocus={false}` |
| `PopoverContent` | Base UI’s initial focus | a Calendar inside it gets focus on its selected day, else today | DESIGN.md §Focus and state | `initialFocus` |
| Toast | title and description unclamped | title stops at 3 lines, description at 4, full text in `title` and to screen readers | DESIGN.md §Long content | none: put detail behind the toast’s action |
| `TabsList variant="line"` | each `TabsTrigger` draws its own `after:` underline | one `[data-slot=tabs-indicator]` element, the list’s last child, slides to the active tab | DESIGN.md §Motion | style it with `[&_[data-slot=tabs-indicator]]:bg-primary` on `TabsList` |
| `AvatarFallback` | renders its children only (initials by convention) | with no children, the person glyph, or the people glyph with `kind="group"` | DESIGN.md §Iconography | pass children |
| `DropdownMenuContent`, `ContextMenuContent`, `MenubarContent` | `min-w-32` (menubar `min-w-36`) | at least 11rem wide, 24px between a label and its shortcut | DESIGN.md §Density and spacing | a `min-w-*` class |
| `ComboboxContent` | at least the anchor’s width plus 28px | the anchor’s width; a search field inside it is a borderless row | DESIGN.md §Density and spacing | a `w-*` class |
| `TableRow` | `border-b` on the row | the rule is an inset shadow in each cell, so a row fill never breaks it; a `border-*` class on the row no longer draws the rule | DESIGN.md §Long content | `*:shadow-none` on the row |
| `CardAction` | pulled up with a negative margin | a box of the title’s line height with its child centred | card page | none |
| `TabsList` | does not scroll on its own | scrolls the selected tab into view, on mount and when the selection changes | DESIGN.md §Long content | none |
| `CardFooter`, `DialogFooter`, `AlertDialogFooter` | no wrap | `flex-wrap` (plain, not reversed) | DESIGN.md §Long content | `flex-nowrap` |
| `DialogContent`, `AlertDialogContent` | `grid gap-4` | `flex flex-col gap-4` (the scroll hint needs a flex container); children stretch as before | DESIGN.md §Long content, dialog and alert-dialog pages | none on the content: wrap the children in `<div className="grid grid-cols-2 gap-4">` |
<!-- /generated:defaults -->

## Design rules

The full design language is `packages/kit/DESIGN.md`, long: search its headings and read the section you need. The rules an agent breaks most:

- **Semantic color tokens only**: `bg-primary`, `text-muted-foreground`, `border-border`, `bg-chart-1`. Never palette utilities (`bg-blue-500`), hex or `rgb()`. A chart of one measure takes `var(--chart-1)`; named series and the parts of a whole take `var(--kind-1)` … `var(--kind-7)`, never steps of the ramp.
- **Color on the things, never on the ground.** Badge, IconTile, ItemMedia, EntityCardMedia, EmptyMedia, AvatarFallback and Progress take a `color` (`blue`, `orange`, `teal`, `violet`, `olive`, `pink`, `green`) that tells kinds apart: a category, a machine, a type. `kindColorOf(id)` and `kindColorsOf(ids)` give a thing the same color in a list, on a tag and in a chart. Three or four in one view; beside a status only `blue`, `teal`, `violet` and `pink`; never a tinted page, card or border.
- **One primary action per view.** Primary is ink (`variant="default"`); the rest are `outline`, `secondary` or `ghost`.
- **Gold (`brand`) is the logo**, and at most one primary call to action per view. It never marks a state: no active marker, no “live” dot, no stripe, underline, outline or chart series, and no gold text on white.
- **Status colors** (`success`, `warning`, `destructive`, `info`) go on an icon, a dot or a word that stands alone; beside its icon the word stays muted. Never on a stripe, an outline round a card, an underline or a large tinted panel (an `Alert` keeps the card surface; only its icon takes the hue). A status in a list is an icon and a word, not a badge. Running work stays quiet: color marks what failed or waits for the person. See status (`plugins/agent-development/skills/penguin-plugin/kit/flows/status.md`).
- **No decoration**: no gradients, glows, glass, blur, noise, colored dots that mean nothing, or “→” appended to buttons. What lies behind a dialog is dimmed, never blurred.
- **Text**: sentence case, no all-caps labels, no tracked-out eyebrows, no monospace except code, paths and IDs. `tabular-nums` only where digits line up down a column.
- **Long and Chinese content holds**: never truncate silently (a cut text shows whole on hover; in the Web App every clipped line does by itself, so write no `title`); a button’s label wraps and is never cut; let rows of buttons `flex-wrap`; size a button with `size`, not `h-*`. Chinese text is never letter-spaced or uppercased.
- **Every icon-only control** has an accessible name (`aria-label`) and a tooltip.
- **A “?” only beside a title or a total** (`InfoPopover`, `FieldLabel info`), never alone on its own line; where there’s no title, use a `Fold`. Its panel answers a question in at most two sentences, with a link for more.
- **Density**: controls are 32px by default (`xs` 24, `sm` 28, `lg` 36), list rows 32–40px, card padding 16px. Whitespace groups; it never fills.
- **Forms**: the submit button stays pressable. Pressing it checks the whole form, puts each error under its field and moves the focus to the first. A switch or a lone select saves at once. See forms (`plugins/agent-development/skills/penguin-plugin/kit/flows/forms.md`).
- **A settings page** is a `SettingsHero` over `InsetGroup` cards. A row is an icon tile, the name with what the setting means under it, and the control at the end.
- **A thing has one menu**: a right-click on it and its “…” open the same entries, words without icons, each with its one-letter `hotkey`, delete last. The letters are in `packages/kit/DESIGN.md`.
- **Icons**: Lucide in components, Kubai in the app’s own sidebar, `AppIcon` for an app or a plugin, Simple Icons for a brand. Never two sets in one component, never a letter from a name.
- **Nothing is covered and nothing jumps**: a floating button covers only its own circle, with no band, mask or fade made for it. Hover, a menu or a status that comes and goes moves no line.

## Common mistakes

| You write | What goes wrong | Write instead |
|---|---|---|
| `<Button asChild><a href="/x" /></Button>` | Type error: there is no `asChild`. | `<Button nativeButton={false} render={<a href="/x" />}>Docs</Button>` |
| `<Button render={<a href="/x" />}>` | Renders, then Base UI logs that it expected a `<button>`. | Add `nativeButton={false}`; the same for any trigger rendered as a non-button. |
| `<Select>` with `SelectItem` children and no `items` | The trigger shows the raw value (`opus`), not the label. | `<Select items={[{ label, value }]}>` |
| `<Combobox>` with only `ComboboxItem` children | The list opens but typing does not filter it. | `<Combobox items={list}>` and render `<ComboboxList>{(item) => <ComboboxItem …>}</ComboboxList>` |
| `<Accordion type="single" collapsible>` | Type error. | `<Accordion defaultValue={["a"]}>`; `multiple` for several open. |
| `<TooltipProvider delayDuration={0}>` | Type error. | `<TooltipProvider delay={0}>` |
| `<SelectContent position="popper">` | Type error. | `<SelectContent alignItemWithTrigger={false}>` |
| `import { Button } from "@/components/ui/button"`, `npx shadcn add` | There are no copied files. | `import { Button } from "@prismshadow/penguin-kit"` |
| `className="bg-blue-500 text-white"` | Breaks dark mode and the design language. | Semantic tokens: `bg-primary text-primary-foreground`. |
| `<Button className="h-12">` | Fights the size scale; long labels wrap inside it. | `size="lg"` |
| No `style-penguin` class on an ancestor | Everything renders unstyled, silently. | `<body class="style-penguin">` |
| `<Toaster />` outside `KitProvider` | Its close button and error text stay English. | Render it inside `KitProvider`. |

## Blocks

Whole screens built from the kit, each in one file: `packages/kit-site/src/blocks/<name>.tsx` in this repo, `/blocks.md` on the kit site. Copy the nearest one and change the content.

<!-- generated:blocks -->
- `chat`: The app’s chat: sidebar, conversation, message box
- `cleanup-review`: What can be deleted, checked by the person first
- `dashboard`: One figure, its chart by kind and where it went
- `delete-impact`: Delete confirmation that lists what it affects
- `dock-start-page`: The side panel before anything is open in it
- `edit-dialog`: Form in a dialog that edits one thing
- `file-browser`: File tree with a preview
- `landing-bento`: Bento grid of five features
- `landing-feature-grid`: Grid of six features
- `landing-hero`: Landing hero with an install command
- `landing-logo-wall`: Logo wall of the teams who use it
- `login`: Sign-in page
- `model-library`: Providers on the left, the chosen one’s models beside them
- `plugins`: Catalog with a search, categories and what is installed
- `session-list`: Chat list grouped by workspace or time, with its menus
- `settings-page`: The app’s settings: pages in the sidebar, rows on the right
- `status-page`: Status page with sub-pages
- `system-check`: System check with a fix on each row
<!-- /generated:blocks -->

## Catalogue

Every component, grouped as on the kit site. Each has a page, `plugins/agent-development/skills/penguin-plugin/kit/<name>.md`.

<!-- generated:catalogue -->
### Actions

- `button`: Starts an action. A link can borrow its look.
- `button-group`: Related buttons joined into one control, such as a split button.
- `toggle`: A button that stays pressed, such as Bold.
- `toggle-group`: A row of toggles where one or several stay pressed, such as filters or text styles.
- `copy-button`: A button that copies text to the clipboard and confirms it in place.
- `create-menu`: One button with a plus that makes a new thing, and a menu of the ways to make it.
- `kbd`: A key or shortcut, drawn as a keycap.
- `link`: A text link, inline in a sentence or standing on its own.

### Forms

- `field`: A label, a control, a hint and an error, laid out together.
- `label`: A control’s name, which clicks through to the control.
- `input`: A one-line text box.
- `input-group`: Icons, text and buttons inside an input’s border.
- `search-input`: A search box with a clear button that empties on Escape.
- `password-input`: A password field with a button that shows and hides what was typed.
- `textarea`: Multi-line text input, such as a prompt or a commit message.
- `number-input`: A number box with minus and plus buttons, keyboard stepping and an optional unit.
- `select`: Pick one value from a list behind a button, when there are too many to show.
- `native-select`: The browser’s own select, styled like the kit.
- `combobox`: A field that filters a long list as the person types, such as models or machines.
- `checkbox`: Turns one option on or off, or picks several from a list.
- `radio-group`: Pick exactly one of a few options that should all stay in view.
- `picture-choice`: A choice made by its picture, such as a theme, a typeface or a background.
- `alignment-picker`: Nine points to choose where a picture stands in its box.
- `option-list`: Answers to pick from, one to a full-width row, in a card that asks something.
- `switch`: Turns a setting on or off, and the change takes effect at once.
- `slider`: Set a number in a range by dragging, such as volume or temperature.
- `input-otp`: One box per character for a code, with paste.
- `segmented`: A 2- to 5-way choice drawn as one control, with the chosen option raised.
- `tag-input`: A text box that turns what is typed into removable tags.
- `hotkey-input`: Records a keyboard shortcut and shows it as keycaps.
- `date-picker`: Picks a date, a range or a time in a field that opens a calendar.
- `calendar`: Picks a date or a range from a month grid.
- `color-picker`: Picks a color from an area, a hue slider, a hex box or preset swatches.
- `rating`: A row of stars for a score, five by default.
- `file-upload`: Picks files by browsing or by dropping them, with checks on type, size and count.
- `unsaved-changes`: A form’s draft beside its stored value, and one question before the edits are lost.

### Data display

- `card`: Groups one subject: a header, content and actions.
- `item`: A row with media, a title, a description and actions.
- `glide-highlight`: One hover fill that glides between the items of a list, a nav row or a grid.
- `motion-list`: Animates rows as they are added, removed or reordered.
- `table`: Rows and columns of data, with an optional caption and footer.
- `data-table`: Sortable, filterable tables built with TanStack Table.
- `badge`: A small label for a status, a count or a tag.
- `corner-mark`: A count, a dot or a small icon on the corner of an icon, an avatar or a tile.
- `avatar`: A photo that falls back to a person glyph, or to a penguin for an Agent.
- `typography`: Styles for headings, body text, lists, quotes, tables and code.
- `empty`: What a list or panel shows when there’s nothing in it yet.
- `skeleton`: Shapes that hold the layout while content loads, so nothing jumps when it arrives.
- `chart`: Charts built on Recharts, styled by the kit.
- `description-list`: Label and value pairs, such as the details of a session, a machine or a release.
- `meta-line`: Short facts on one line, such as a version, a status and a count.
- `modalities`: What a model reads or makes, as tiles: text, images, video, audio, files, embeddings.
- `stat`: One reading, such as a count, a spend or a duration, with its label and a line of detail.
- `sparkline`: How one figure moved lately, as a line with no axis.
- `clock-face`: A dial that shows a time of day.
- `animated-number`: A number that counts to its new value when it changes.
- `elapsed-time`: How long something has run, its final duration, or the time until it runs again.
- `tree`: A hierarchy people expand and walk with the keyboard, such as a file tree.
- `org-chart`: Who reports to whom, as boxes joined by lines, fitted to any width.
- `file-icon`: The icon of a file or folder, picked from its name.
- `icon`: Draws an icon by component, by name or from an image.
- `icon-text`: An icon with a few words or a figure beside it: a count, a link out, a reason.
- `icon-tile`: The small square that an icon or a maker’s mark stands on, before a name.
- `app-icon`: An app’s or a plugin’s full-color icon, the same in every theme.
- `timeline`: Events in order on a rail, and spans of time laid out in lanes.
- `entity-card`: A card for one plugin, model or agent in a grid.
- `board`: Cards in columns, one column for each stage of a piece of work.
- `image`: An image with a loading placeholder, a failed state and a lightbox.
- `clamped-text`: Long text cut after a few lines, with Show more to read the rest.
- `match-text`: A text with the letters a search found in it marked.
- `truncate`: One line cut with an ellipsis at the end or in the middle, with the full text on hover.
- `keep-room`: Shows a value in the room of its widest version, so nothing beside it moves.

### Feedback

- `alert`: A message in the page that stays until the problem it reports is gone.
- `progress`: How far a task with a known end has got, such as an upload or an install.
- `usage-bar`: One stacked bar that shows how a total splits into its parts.
- `spinner`: Shows that something is loading, inline or in a button.
- `toast`: A short message about something that just happened, which goes away on its own.
- `status`: A state as an icon and a word, a dot, or an icon alone.
- `staged-progress`: One progress bar for a job that runs in a few stages.

### Overlays

- `dialog`: A window over the page for one short task. The page behind waits until it closes.
- `alert-dialog`: Asks before an action that can’t be undone, and waits for an answer.
- `confirm-dialog`: One question before a step with a consequence, with its two answers.
- `sheet`: A panel that slides in from an edge, for detail or settings beside the page.
- `drawer`: A panel that slides in from an edge of the screen and swipes away.
- `popover`: A panel that opens from a button, for a short note or a few settings beside it.
- `info-popover`: A circled “?” after a title, a column header or a field label that explains it.
- `hover-card`: Preview what a link points to when the pointer rests on it.
- `tooltip`: A short label for a control, shown on hover or keyboard focus.
- `dropdown-menu`: A list of actions or options that opens from a button.
- `context-menu`: The actions for what’s under the pointer, opened with a right-click or a long press.
- `menubar`: A desktop app’s row of window menus.
- `command`: A searchable list of actions, opened from the keyboard.
- `listbox`: The look and roles of a list that one search box drives.

### Navigation and layout

- `tabs`: Switch between views of the same thing, one panel at a time.
- `accordion`: Headings that each open a section below them, for FAQs and settings that most people skip.
- `collapsible`: Shows and hides one panel under its trigger.
- `fold`: A quiet toggle that shows or hides secondary content under a chevron.
- `breadcrumb`: The path to the current page, each step a link back up.
- `pagination`: Page links with previous and next, for a list too long for one screen.
- `navigation-menu`: Top-level links that open panels of destinations, for an app or site header.
- `sidebar`: The app’s side navigation, which collapses to icons or slides off-canvas.
- `resizable`: Panels the person resizes by dragging the handle between them, or with the keyboard.
- `scroll-area`: A scrolling region with a thin scrollbar that looks the same in every browser.
- `separator`: A hairline between groups of content.
- `aspect-ratio`: Keeps media at a fixed width-to-height ratio as it resizes.
- `carousel`: Slides that scroll sideways, one or a few at a time, by swipe or buttons.
- `direction`: Sets left-to-right or right-to-left for the kit’s components in a subtree.
- `stepper`: The steps of a process and where it stands.
- `toc`: A page’s table of contents that follows the section being read.
- `sortable-list`: A list people put in order by dragging, or from the keyboard.
- `destination-grid`: Large cards for the places a person goes to, an app library’s grid.
- `list-detail`: A list of places and the chosen one beside it, or one of the two on a narrow page.
- `covered-pane`: A cover over a pane that can’t be used now, such as a panel of an offline machine.

### Content

- `code-block`: Code, terminal output or a diff, with an optional header, line numbers and copy button.
- `markdown`: Renders Markdown with code, diagrams, math and citations, while it streams.
- `diff`: Two versions of a file, or a patch, with changed lines and words marked.
- `log-view`: Shows command output or a long log as it arrives, with ANSI colors.
- `code-editor`: A CodeMirror 6 field for editing code, loaded on first use.
- `mermaid`: Draws a Mermaid diagram from its source, in the kit’s colors.
- `math-formula`: Typesets a TeX formula with KaTeX, inline or on its own line.
- `html-preview`: Runs an HTML page in a sandboxed frame, with a toggle to its source.
- `document-frame`: A PDF or a web page in the frame of a preview.
- `find-bar`: Find text on a page, with a match counter and previous and next.
- `editable-text`: Text that turns into a text box in place when pressed.
- `citation`: A numbered reference in text that shows its source.
- `qr-code`: Encodes a link or a token as a QR code, with an optional logo and an overlay once expired.
- `video`: A video player with keyboard control, and an embed for YouTube, Vimeo and Bilibili.
- `emoji-picker`: Search or browse emoji, with skin tones, in the page’s language.

### Chat and agent

- `message-scroller`: A chat scroll container that keeps the reader’s place while replies stream.
- `message`: Lays out one turn of a chat: the avatar, the side and the sender’s name around a Bubble.
- `bubble`: One message in a conversation, aligned to the side of who sent it.
- `mention`: A name in a sentence that calls somebody: a colleague, an Agent, everyone.
- `prompt-input`: A message field with attachments and a toolbar, whose send button turns into stop.
- `attachment`: A file on a message, during upload and after, with its preview, size and actions.
- `reasoning`: The model’s thinking, streamed with a clock, then folded to “Thought” and its duration.
- `tool`: One tool call the agent makes, with its input, output, errors and approval.
- `confirmation`: Asks a person to allow or deny a tool call.
- `permission-rule`: One saved rule that allows, asks for or denies a tool.
- `trace`: The building block for reasoning, tool calls, sources and more.
- `plan`: The agent’s plan, as a line with its progress that expands to its steps.
- `questionnaire`: Questions the agent asks one at a time, with the answers sent back as one reply.
- `marker`: A one-line note between messages, such as a status, an app event or a date.
- `suggestions`: A row of prompts the person can send with one press.
- `context`: How full the model’s context window is, as a small ring that opens a breakdown.
- `model-selector`: A trigger showing the chosen model and a searchable list of models grouped by provider.
- `subagent-chip`: The row a spawned subagent leaves in its parent’s conversation, with its status.
- `subagent-tree`: Every agent in a run and who started whom, with each one’s status and cost.
- `compaction`: The line a compaction leaves in the conversation; it opens to what was kept and dropped.
- `changes`: The card that lists the files a task touched, with what changed in each.
- `chat-header`: The bar above a conversation: its title on one side, its actions on the other.

### App shell

- `app-shell`: The window layout for a desktop app.
- `title-bar`: A desktop window’s own title bar, which drags the window and holds the app’s controls.
- `app-title-row`: The title and the buttons of an app’s page, on the window’s top row where there is one.
- `page-header`: A page’s title, description and actions.
- `section`: A titled part of a page, with a rule under its title instead of a box around it.
- `inset-group`: A settings section, its heading over one rounded card of rows divided by inset hairlines.
- `settings-hero`: The top of a settings page, its large icon beside the page title.
- `dock`: A panel at the bottom or end of the page, with closable tabs and a size people drag.
- `tab-bar`: The phone’s bottom tab bar: three to five destinations, each an icon over a short label.
- `floating-panel`: A panel in a corner of the window that leaves the page usable.
- `floating-ball`: A round button over the page that users drag to either side or tuck into the edge.
<!-- /generated:catalogue -->

## Patterns

When to use which component and how a flow behaves (which surface, which notification, how an approval asks), as numbered decision rules with states and en/zh copy. Before you build or change a flow, read its page and apply the behaviour rules. One short file per flow, `plugins/agent-development/skills/penguin-plugin/kit/flows/<name>.md`; [how to read them](references/patterns.md).

<!-- generated:patterns -->
### General

- `choosing-a-surface`: Open things where they cover the least of the page.
- `notification-hierarchy`: Interrupt only as much as the message is worth.
- `forms`: Check on submit, and put each error under its field with the fix.
- `empty-states`: Say in one line what’s missing, and offer the action that fills it.
- `loading`: Show nothing for a short wait, and more the longer it runs.
- `degraded-service`: Keep what still works usable, and mark only the part that failed.
- `disabled-and-read-only`: Say why a control is off, and show what can’t change as text.
- `destructive-actions`: Offer Undo when you can, and confirm first only when you can’t.
- `status`: Show a state with an icon and a word, and keep color for what needs the person.
- `search-and-filter`: Filter in place as the person types, and show every filter that applies.
- `keyboard-shortcuts`: Show each shortcut beside its action, and never take a key the browser or terminal owns.
- `onboarding`: Teach a feature where it’s used, once, and let the person close it for good.
- `long-content`: Cut text where it says the least, and keep the whole of it one step away.

### Agent

- `agent-provenance`: Mark everything the agent wrote, so nobody takes it for the person’s own work.
- `streaming-output`: Follow new text only while the reader is at the end, and never move what they are reading.
- `tool-calls`: Show each call as one line that says what it did, with the details a click away.
- `tool-approval`: Allow what this one command needs, and nothing more.
- `permission-modes`: Let the person choose how much the agent does without asking, and keep it in sight.
- `plan-preview`: Show the plan before the agent acts, and let the person change it before saying yes.
- `background-tasks`: Let the person leave a running task and come back to what it changed.
- `interrupting`: Give each way of stepping in its own control, and say what was kept.
- `review-and-undo`: Show what the agent changed before it’s kept, and let the person rewind to any message.
- `context-window`: Never let the window fill or shrink without the person seeing it.
- `subagents`: Show which agent did what, and which one is asking.
- `tool-results`: Keep tool calls out of the answer’s way until one fails or needs the person.
- `reasoning`: Show that the model is thinking without burying the answer.
- `citations`: Every claim should be one click from its source.
- `verification`: Let the person trust the work only as far as it was checked.
- `asking-the-user`: A question should cost the person one click, not a paragraph.
- `response-feedback`: Let the person rate, retry or branch without losing the response they had.
- `cost-and-usage`: Show what the session costs as it runs, and pause at the limit the person set.
<!-- /generated:patterns -->

## References

- [references/installation.md](references/installation.md): the package, the style sheet, the class and the providers.
- [references/coming-from-radix.md](references/coming-from-radix.md): every Radix habit and its Base UI spelling.
- [references/i18n.md](references/i18n.md): `KitProvider`, `useKitStrings`, every string.
- [references/patterns.md](references/patterns.md): how to read, apply and write the page of a flow.
- `packages/kit/DESIGN.md`: the design language (color, type, shape, elevation, density, long content, focus, motion, voice).
- On the kit site: `/llms.txt` (index), `/llms-full.txt` (everything), and `/docs/components/<slug>.md` for any page with its examples inline.
