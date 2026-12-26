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

The kit is shadcn/ui's API (component names, part names, props, `variant` and `size` values) on [Base UI](https://base-ui.com), styled in the PenguinHarness design language. If you know shadcn/ui, your first guess is usually right; this skill lists where it is not.

It is a **package**, not a copy-paste registry. Import every part from `@prismshadow/penguin-kit`. There is no `components/ui/` folder, no `components.json` and no `npx shadcn add`.

## Workflow

1. **Name the flow and read its page.** Deleting, filling in a form, searching, waiting, asking for approval, showing a status, opening a panel: each has one in `references/patterns/`, listed under [Patterns](#patterns). It says which surface opens, what the words are and which states to draw. Do this for a small change too, a button or a row.
2. **Look for a whole screen** to start from in [Blocks](#blocks).
3. **Find the components** in the [catalogue](#catalogue). Prefer the obvious composition a shadcn/ui user would write.
4. **Read each one's entry** in `references/<group>.md`: exports, usage, composition, and where it differs from shadcn/ui. Search the file for `## <Component>`; don't read the whole group. Every example is in `packages/kit-site/src/content/components/<name>.mdx` in this repo, and at `/docs/components/<slug>.md` on the kit site.
5. **Use each part as it is.** Lay parts out with `className` (`flex`, `gap`, `w-full`); choose their look with `variant` and `size`. No `[&…]` into a part, no `!`, no CSS over a `.pk-` class, no `<button>` or `<input>` of your own, no one-off size or color such as `text-[13px]`. Only a value that is measured, follows the hand or follows the data is yours to set, and a variable that the part's page names, such as `--stat-gap`. **When a part or a prop is missing, add it to the kit first**: `packages/kit/AGENTS.md`, in a commit of its own, with its page and test. Never draw it in the screen, not for one place and not for now.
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

A plugin's screen in this repo (`plugins/*/src/web`) is built with the Web App and uses the kit like any other screen. A Workbench page imports it too, and the server sets up the styles and the providers: write one with the `penguin-plugin` skill. A web plugin installed at run time can't import the kit: it gets React and `@prismshadow/penguin-ui`, and other packages are refused by name. Never import Base UI or a file inside the kit from outside it.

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

- `KitProvider` sets the language of the kit's own strings (`Close`, `Loading`, screen-reader labels): `locale="zh"` or `"en"`, `strings={{ … }}` to override one. See [references/i18n.md](references/i18n.md).
- `TooltipProvider` shares tooltip delays. `<Toaster />` renders what `toast()` adds; keep it inside `KitProvider`.

## API conventions

- **Names are shadcn/ui's.** `Dialog`, `DialogTrigger`, `DialogContent`, `DialogHeader`, `DialogTitle`, `DialogDescription`, `DialogFooter`, `DialogClose`. Parts are flat exports, never namespaces (`ToolHeader`, not `Tool.Header`).
- **Composition, not configuration.** Content is children: a dialog's buttons go in `<DialogFooter>`, a menu's items are `<DropdownMenuItem>` children. Only these take data: `Combobox`, `Select` and `DataTable` (`items`, `columns`), because shadcn/ui's do; `LogViewContent` takes `lines: string[]` and no children, because it virtualizes a log of any length; `Markdown` takes its source as a string child and its sources as `citations`.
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

- **`variant` and `size` only, with shadcn/ui's values.** Button `variant`: `default | outline | secondary | ghost | destructive | link`; `size`: `default | xs | sm | lg | icon | icon-xs | icon-sm | icon-lg`. Other components reuse the words (`<DropdownMenuItem variant="destructive">`, `<Badge variant="outline">`). There are no boolean modes (`danger`, `ghost`, `block`).
- **Controlled state uses Base UI's names**: `open` / `defaultOpen` / `onOpenChange`, `value` / `defaultValue` / `onValueChange`, `checked` / `onCheckedChange`. Base UI's values differ from Radix's: `Accordion` and `ToggleGroup` values are arrays, `Select` passes `string | null`, `Slider` passes `number | readonly number[]`, and `onOpenChange(open, details)` reports why (`details.reason`, `details.cancel()`).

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

These are deliberate. A prop you pass always wins over the kit's default.

<!-- generated:defaults -->
| Component | shadcn/ui | Kit | Where it is recorded | Override |
|---|---|---|---|---|
| `TooltipProvider` | `delay={0}` | `delay={500}` before the first tooltip; neighbours then open at once | design.md §Motion | `<TooltipProvider delay={0}>` |
| `DialogContent`, `SheetContent` | Base UI's initial focus: the first tabbable element | the first control outside the footer, else the close button; never a footer action | design.md §Focus and state | `initialFocus={ref}`, `initialFocus={false}` |
| `PopoverContent` | Base UI's initial focus | a Calendar inside it gets focus on its selected day, else today | design.md §Focus and state | `initialFocus` |
| Toast | title and description unclamped | title stops at 3 lines, description at 4, full text in `title` and to screen readers | design.md §Long content | none: put detail behind the toast's action |
| `TabsList variant="line"` | each `TabsTrigger` draws its own `after:` underline | one `[data-slot=tabs-indicator]` element, the list's last child, slides to the active tab | design.md §Motion | style it with `[&_[data-slot=tabs-indicator]]:bg-primary` on `TabsList` |
| `AvatarFallback` | renders its children only (initials by convention) | with no children, the person glyph, or the people glyph with `kind="group"` | design.md §Iconography | pass children |
| `DropdownMenuContent`, `ContextMenuContent`, `MenubarContent` | `min-w-32` (menubar `min-w-36`) | at least 11rem wide, 24px between a label and its shortcut | design.md §Density and spacing | a `min-w-*` class |
| `ComboboxContent` | at least the anchor's width plus 28px | the anchor's width; a search field inside it is a borderless row | design.md §Density and spacing | a `w-*` class |
| `TableRow` | `border-b` on the row | the rule is an inset shadow in each cell, so a row fill never breaks it; a `border-*` class on the row no longer draws the rule | design.md §Long content | `*:shadow-none` on the row |
| `CardAction` | pulled up with a negative margin | a box of the title's line height with its child centred | card page | none |
| `TabsList` | does not scroll on its own | scrolls the selected tab into view, on mount and when the selection changes | design.md §Long content | none |
| `CardFooter`, `DialogFooter`, `AlertDialogFooter` | no wrap | `flex-wrap` (plain, not reversed) | design.md §Long content | `flex-nowrap` |
| `DialogContent`, `AlertDialogContent` | `grid gap-4` | `flex flex-col gap-4` (the scroll hint needs a flex container); children stretch as before | design.md §Long content, dialog and alert-dialog pages | none on the content: wrap the children in `<div className="grid grid-cols-2 gap-4">` |
<!-- /generated:defaults -->

## Design rules

The full design language is [references/design.md](references/design.md), long: search its headings and read the section you need. The rules an agent breaks most:

- **Semantic color tokens only**: `bg-primary`, `text-muted-foreground`, `border-border`, `bg-chart-1`. Never palette utilities (`bg-blue-500`), hex or `rgb()`. A chart of one measure takes `var(--chart-1)`; named series and the parts of a whole take `var(--kind-1)` … `var(--kind-7)`, never steps of the ramp.
- **Color on the things, never on the ground.** Badge, IconTile, ItemMedia, EntityCardMedia, EmptyMedia, AvatarFallback and Progress take a `color` (`blue`, `orange`, `teal`, `violet`, `olive`, `pink`, `green`) that tells kinds apart: a category, a machine, a type. `kindColorOf(id)` and `kindColorsOf(ids)` give a thing the same color in a list, on a tag and in a chart. Three or four in one view; beside a status only `blue`, `teal`, `violet` and `pink`; never a tinted page, card or border.
- **One primary action per view.** Primary is ink (`variant="default"`); the rest are `outline`, `secondary` or `ghost`.
- **Gold (`brand`) is the logo**, and at most one primary call to action per view. It never marks a state: no active marker, no “live” dot, no stripe, underline, outline or chart series, and no gold text on white.
- **Status colors** (`success`, `warning`, `destructive`, `info`) go on an icon, a dot or a word that stands alone; beside its icon the word stays muted. Never on a stripe, an outline round a card, an underline or a large tinted panel (an `Alert` keeps the card surface; only its icon takes the hue). A status in a list is an icon and a word, not a badge. Running work stays quiet: color marks what failed or waits for the person. See [status](references/patterns/status.md).
- **No decoration**: no gradients, glows, glass, blur, noise, colored dots that mean nothing, or "→" appended to buttons. What lies behind a dialog is dimmed, never blurred.
- **Text**: sentence case, no all-caps labels, no tracked-out eyebrows, no monospace except code, paths and IDs. `tabular-nums` only where digits line up down a column.
- **Long and Chinese content holds**: never truncate silently (a cut text shows whole on hover; in the Web App every clipped line does by itself, so write no `title`); a button's label wraps and is never cut; let rows of buttons `flex-wrap`; size a button with `size`, not `h-*`. Chinese text is never letter-spaced or uppercased.
- **Every icon-only control** has an accessible name (`aria-label`) and a tooltip.
- **A "?" only beside a title or a total** (`InfoPopover`, `FieldLabel info`), never alone on its own line; where there's no title, use a `Fold`. Its panel answers a question in at most two sentences, with a link for more.
- **Density**: controls are 32px by default (`xs` 24, `sm` 28, `lg` 36), list rows 32–40px, card padding 16px. Whitespace groups; it never fills.
- **Forms**: the submit button stays pressable. Pressing it checks the whole form, puts each error under its field and moves the focus to the first. A switch or a lone select saves at once. See [forms](references/patterns/forms.md).
- **A settings page** is a `SettingsHero` over `InsetGroup` cards. A row is an icon tile, the name with what the setting means under it, and the control at the end.
- **A thing has one menu**: a right-click on it and its “…” open the same entries, words without icons, each with its one-letter `hotkey`, delete last. The letters are in [references/design.md](references/design.md#menus).
- **Icons**: Lucide in components, Kubai in the app's own sidebar, `AppIcon` for an app or a plugin, Simple Icons for a brand. Never two sets in one component, never a letter from a name.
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

Every component, grouped as on the kit site. Each group's reference holds the exports, usage and differences of its components.

<!-- generated:catalogue -->
### Actions

Reference: [references/actions.md](references/actions.md)

- **Button** ([button](references/actions.md#button)): Starts an action. A link can borrow its look.
- **Button Group** ([button-group](references/actions.md#button-group)): Related buttons joined into one control, such as a split button.
- **Toggle** ([toggle](references/actions.md#toggle)): A button that stays pressed, such as Bold.
- **Toggle Group** ([toggle-group](references/actions.md#toggle-group)): A row of toggles where one or several stay pressed, such as filters or text styles.
- **Copy Button** ([copy-button](references/actions.md#copy-button)): A button that copies text to the clipboard and confirms it in place.
- **Create Menu** ([create-menu](references/actions.md#create-menu)): One button with a plus that makes a new thing, and a menu of the ways to make it.
- **Kbd** ([kbd](references/actions.md#kbd)): A key or shortcut, drawn as a keycap.
- **Link** ([link](references/actions.md#link)): A text link, inline in a sentence or standing on its own.

### Forms

Reference: [references/forms.md](references/forms.md)

- **Field** ([field](references/forms.md#field)): A label, a control, a hint and an error, laid out together.
- **Label** ([label](references/forms.md#label)): A control’s name, which clicks through to the control.
- **Input** ([input](references/forms.md#input)): A one-line text box.
- **Input Group** ([input-group](references/forms.md#input-group)): Icons, text and buttons inside an input’s border.
- **Search Input** ([search-input](references/forms.md#search-input)): A search box with a clear button that empties on Escape.
- **Password Input** ([password-input](references/forms.md#password-input)): A password field with a button that shows and hides what was typed.
- **Textarea** ([textarea](references/forms.md#textarea)): Multi-line text input, such as a prompt or a commit message.
- **Number Input** ([number-input](references/forms.md#number-input)): A number box with minus and plus buttons, keyboard stepping and an optional unit.
- **Select** ([select](references/forms.md#select)): Pick one value from a list behind a button, when there are too many to show.
- **Native Select** ([native-select](references/forms.md#native-select)): The browser’s own select, styled like the kit.
- **Combobox** ([combobox](references/forms.md#combobox)): A field that filters a long list as the person types, such as models or machines.
- **Checkbox** ([checkbox](references/forms.md#checkbox)): Turns one option on or off, or picks several from a list.
- **Radio Group** ([radio-group](references/forms.md#radio-group)): Pick exactly one of a few options that should all stay in view.
- **Picture Choice** ([picture-choice](references/forms.md#picture-choice)): A choice made by its picture, such as a theme, a typeface or a background.
- **Alignment Picker** ([alignment-picker](references/forms.md#alignment-picker)): Nine points to choose where a picture stands in its box.
- **Option List** ([option-list](references/forms.md#option-list)): Answers to pick from, one to a full-width row, in a card that asks something.
- **Switch** ([switch](references/forms.md#switch)): Turns a setting on or off, and the change takes effect at once.
- **Slider** ([slider](references/forms.md#slider)): Set a number in a range by dragging, such as volume or temperature.
- **Input OTP** ([input-otp](references/forms.md#input-otp)): One box per character for a code, with paste.
- **Segmented** ([segmented](references/forms.md#segmented)): A 2- to 5-way choice drawn as one control, with the chosen option raised.
- **Tag Input** ([tag-input](references/forms.md#tag-input)): A text box that turns what is typed into removable tags.
- **Hotkey Input** ([hotkey-input](references/forms.md#hotkey-input)): Records a keyboard shortcut and shows it as keycaps.
- **Date Picker** ([date-picker](references/forms.md#date-picker)): Picks a date, a range or a time in a field that opens a calendar.
- **Calendar** ([calendar](references/forms.md#calendar)): Picks a date or a range from a month grid.
- **Color Picker** ([color-picker](references/forms.md#color-picker)): Picks a color from an area, a hue slider, a hex box or preset swatches.
- **Rating** ([rating](references/forms.md#rating)): A row of stars for a score, five by default.
- **File Upload** ([file-upload](references/forms.md#file-upload)): Picks files by browsing or by dropping them, with checks on type, size and count.
- **Unsaved Changes** ([unsaved-changes](references/forms.md#unsaved-changes)): A form’s draft beside its stored value, and one question before the edits are lost.

### Data display

Reference: [references/data-display.md](references/data-display.md)

- **Card** ([card](references/data-display.md#card)): Groups one subject: a header, content and actions.
- **Item** ([item](references/data-display.md#item)): A row with media, a title, a description and actions.
- **Glide Highlight** ([glide-highlight](references/data-display.md#glide-highlight)): One hover fill that glides between the items of a list, a nav row or a grid.
- **Motion List** ([motion-list](references/data-display.md#motion-list)): Animates rows as they are added, removed or reordered.
- **Table** ([table](references/data-display.md#table)): Rows and columns of data, with an optional caption and footer.
- **Data Table** ([data-table](references/data-display.md#data-table)): Sortable, filterable tables built with TanStack Table.
- **Badge** ([badge](references/data-display.md#badge)): A small label for a status, a count or a tag.
- **Corner Mark** ([corner-mark](references/data-display.md#corner-mark)): A count, a dot or a small icon on the corner of an icon, an avatar or a tile.
- **Avatar** ([avatar](references/data-display.md#avatar)): A photo that falls back to a person glyph, or to a penguin for an Agent.
- **Typography** ([typography](references/data-display.md#typography)): Styles for headings, body text, lists, quotes, tables and code.
- **Empty** ([empty](references/data-display.md#empty)): What a list or panel shows when there’s nothing in it yet.
- **Skeleton** ([skeleton](references/data-display.md#skeleton)): Shapes that hold the layout while content loads, so nothing jumps when it arrives.
- **Chart** ([chart](references/data-display.md#chart)): Charts built on Recharts, styled by the kit.
- **Description List** ([description-list](references/data-display.md#description-list)): Label and value pairs, such as the details of a session, a machine or a release.
- **Meta Line** ([meta-line](references/data-display.md#meta-line)): Short facts on one line, such as a version, a status and a count.
- **Modalities** ([modalities](references/data-display.md#modalities)): What a model reads or makes, as tiles: text, images, video, audio, files, embeddings.
- **Stat** ([stat](references/data-display.md#stat)): One reading, such as a count, a spend or a duration, with its label and a line of detail.
- **Sparkline** ([sparkline](references/data-display.md#sparkline)): How one figure moved lately, as a line with no axis.
- **Clock Face** ([clock-face](references/data-display.md#clock-face)): A dial that shows a time of day.
- **Animated Number** ([animated-number](references/data-display.md#animated-number)): A number that counts to its new value when it changes.
- **Elapsed Time** ([elapsed-time](references/data-display.md#elapsed-time)): How long something has run, its final duration, or the time until it runs again.
- **Tree** ([tree](references/data-display.md#tree)): A hierarchy people expand and walk with the keyboard, such as a file tree.
- **Org Chart** ([org-chart](references/data-display.md#org-chart)): Who reports to whom, as boxes joined by lines, fitted to any width.
- **File Icon** ([file-icon](references/data-display.md#file-icon)): The icon of a file or folder, picked from its name.
- **Icon** ([icon](references/data-display.md#icon)): Draws an icon by component, by name or from an image.
- **Icon Text** ([icon-text](references/data-display.md#icon-text)): An icon with a few words or a figure beside it: a count, a link out, a reason.
- **Icon Tile** ([icon-tile](references/data-display.md#icon-tile)): The small square that an icon or a maker’s mark stands on, before a name.
- **App Icon** ([app-icon](references/data-display.md#app-icon)): An app’s or a plugin’s full-colour icon, the same in every theme.
- **Timeline** ([timeline](references/data-display.md#timeline)): Events in order on a rail, and spans of time laid out in lanes.
- **Entity Card** ([entity-card](references/data-display.md#entity-card)): A card for one plugin, model or agent in a grid.
- **Board** ([board](references/data-display.md#board)): Cards in columns, one column for each stage of a piece of work.
- **Image** ([image](references/data-display.md#image)): An image with a loading placeholder, a failed state and a lightbox.
- **Clamped Text** ([clamped-text](references/data-display.md#clamped-text)): Long text cut after a few lines, with Show more to read the rest.
- **Match Text** ([match-text](references/data-display.md#match-text)): A text with the letters a search found in it marked.
- **Truncate** ([truncate](references/data-display.md#truncate)): One line cut with an ellipsis at the end or in the middle, with the full text on hover.
- **Keep Room** ([keep-room](references/data-display.md#keep-room)): Shows a value in the room of its widest version, so nothing beside it moves.

### Feedback

Reference: [references/feedback.md](references/feedback.md)

- **Alert** ([alert](references/feedback.md#alert)): A message in the page that stays until the problem it reports is gone.
- **Progress** ([progress](references/feedback.md#progress)): How far a task with a known end has got, such as an upload or an install.
- **Usage Bar** ([usage-bar](references/feedback.md#usage-bar)): One stacked bar that shows how a total splits into its parts.
- **Spinner** ([spinner](references/feedback.md#spinner)): Shows that something is loading, inline or in a button.
- **Toast** ([toast](references/feedback.md#toast)): A short message about something that just happened, which goes away on its own.
- **Status** ([status](references/feedback.md#status)): A state as an icon and a word, a dot, or an icon alone.
- **Staged Progress** ([staged-progress](references/feedback.md#staged-progress)): One progress bar for a job that runs in a few stages.

### Overlays

Reference: [references/overlays.md](references/overlays.md)

- **Dialog** ([dialog](references/overlays.md#dialog)): A window over the page for one short task. The page behind waits until it closes.
- **Alert Dialog** ([alert-dialog](references/overlays.md#alert-dialog)): Asks before an action that can’t be undone, and waits for an answer.
- **Confirm Dialog** ([confirm-dialog](references/overlays.md#confirm-dialog)): One question before a step with a consequence, with its two answers.
- **Sheet** ([sheet](references/overlays.md#sheet)): A panel that slides in from an edge, for detail or settings beside the page.
- **Drawer** ([drawer](references/overlays.md#drawer)): A panel that slides in from an edge of the screen and swipes away.
- **Popover** ([popover](references/overlays.md#popover)): A panel that opens from a button, for a short note or a few settings beside it.
- **Info Popover** ([info-popover](references/overlays.md#info-popover)): A circled “?” after a title, a column header or a field label that explains it.
- **Hover Card** ([hover-card](references/overlays.md#hover-card)): Preview what a link points to when the pointer rests on it.
- **Tooltip** ([tooltip](references/overlays.md#tooltip)): A short label for a control, shown on hover or keyboard focus.
- **Dropdown Menu** ([dropdown-menu](references/overlays.md#dropdown-menu)): A list of actions or options that opens from a button.
- **Context Menu** ([context-menu](references/overlays.md#context-menu)): The actions for what’s under the pointer, opened with a right-click or a long press.
- **Menubar** ([menubar](references/overlays.md#menubar)): A desktop app’s row of window menus.
- **Command** ([command](references/overlays.md#command)): A searchable list of actions, opened from the keyboard.
- **Listbox** ([listbox](references/overlays.md#listbox)): The look and roles of a list that one search box drives.

### Navigation and layout

Reference: [references/navigation.md](references/navigation.md)

- **Tabs** ([tabs](references/navigation.md#tabs)): Switch between views of the same thing, one panel at a time.
- **Accordion** ([accordion](references/navigation.md#accordion)): Headings that each open a section below them, for FAQs and settings that most people skip.
- **Collapsible** ([collapsible](references/navigation.md#collapsible)): Shows and hides one panel under its trigger.
- **Fold** ([fold](references/navigation.md#fold)): A quiet toggle that shows or hides secondary content under a chevron.
- **Breadcrumb** ([breadcrumb](references/navigation.md#breadcrumb)): The path to the current page, each step a link back up.
- **Pagination** ([pagination](references/navigation.md#pagination)): Page links with previous and next, for a list too long for one screen.
- **Navigation Menu** ([navigation-menu](references/navigation.md#navigation-menu)): Top-level links that open panels of destinations, for an app or site header.
- **Sidebar** ([sidebar](references/navigation.md#sidebar)): The app’s side navigation, which collapses to icons or slides off-canvas.
- **Resizable** ([resizable](references/navigation.md#resizable)): Panels the person resizes by dragging the handle between them, or with the keyboard.
- **Scroll Area** ([scroll-area](references/navigation.md#scroll-area)): A scrolling region with a thin scrollbar that looks the same in every browser.
- **Separator** ([separator](references/navigation.md#separator)): A hairline between groups of content.
- **Aspect Ratio** ([aspect-ratio](references/navigation.md#aspect-ratio)): Keeps media at a fixed width-to-height ratio as it resizes.
- **Carousel** ([carousel](references/navigation.md#carousel)): Slides that scroll sideways, one or a few at a time, by swipe or buttons.
- **Direction** ([direction](references/navigation.md#direction)): Sets left-to-right or right-to-left for the kit’s components in a subtree.
- **Stepper** ([stepper](references/navigation.md#stepper)): The steps of a process and where it stands.
- **Toc** ([toc](references/navigation.md#toc)): A page’s table of contents that follows the section being read.
- **Sortable List** ([sortable-list](references/navigation.md#sortable-list)): A list people put in order by dragging, or from the keyboard.
- **Destination Grid** ([destination-grid](references/navigation.md#destination-grid)): Large cards for the places a person goes to, an app library’s grid.
- **List Detail** ([list-detail](references/navigation.md#list-detail)): A list of places and the chosen one beside it, or one of the two on a narrow page.
- **Covered Pane** ([covered-pane](references/navigation.md#covered-pane)): A cover over a pane that can’t be used now, such as a panel of an offline machine.

### Content

Reference: [references/content.md](references/content.md)

- **Code Block** ([code-block](references/content.md#code-block)): Code, terminal output or a diff, with an optional header, line numbers and copy button.
- **Markdown** ([markdown](references/content.md#markdown)): Renders Markdown with code, diagrams, math and citations, while it streams.
- **Diff** ([diff](references/content.md#diff)): Two versions of a file, or a patch, with changed lines and words marked.
- **Log View** ([log-view](references/content.md#log-view)): Shows command output or a long log as it arrives, with ANSI colors.
- **Code Editor** ([code-editor](references/content.md#code-editor)): A CodeMirror 6 field for editing code, loaded on first use.
- **Mermaid** ([mermaid](references/content.md#mermaid)): Draws a Mermaid diagram from its source, in the kit’s colors.
- **Math Formula** ([math-formula](references/content.md#math-formula)): Typesets a TeX formula with KaTeX, inline or on its own line.
- **HTML Preview** ([html-preview](references/content.md#html-preview)): Runs an HTML page in a sandboxed frame, with a toggle to its source.
- **Document Frame** ([document-frame](references/content.md#document-frame)): A PDF or a web page in the frame of a preview.
- **Find Bar** ([find-bar](references/content.md#find-bar)): Find text on a page, with a match counter and previous and next.
- **Editable Text** ([editable-text](references/content.md#editable-text)): Text that turns into a text box in place when pressed.
- **Citation** ([citation](references/content.md#citation)): A numbered reference in text that shows its source.
- **QR Code** ([qr-code](references/content.md#qr-code)): Encodes a link or a token as a QR code, with an optional logo and an overlay once expired.
- **Video** ([video](references/content.md#video)): A video player with keyboard control, and an embed for YouTube, Vimeo and Bilibili.
- **Emoji Picker** ([emoji-picker](references/content.md#emoji-picker)): Search or browse emoji, with skin tones, in the page’s language.

### Chat and agent

Reference: [references/chat.md](references/chat.md)

- **Message Scroller** ([message-scroller](references/chat.md#message-scroller)): A chat scroll container that keeps the reader’s place while replies stream.
- **Message** ([message](references/chat.md#message)): Lays out one turn of a chat: the avatar, the side and the sender’s name around a Bubble.
- **Bubble** ([bubble](references/chat.md#bubble)): One message in a conversation, aligned to the side of who sent it.
- **Mention** ([mention](references/chat.md#mention)): A name in a sentence that calls somebody: a colleague, an Agent, everyone.
- **Prompt Input** ([prompt-input](references/chat.md#prompt-input)): A message field with attachments and a toolbar, whose send button turns into stop.
- **Attachment** ([attachment](references/chat.md#attachment)): A file on a message, during upload and after, with its preview, size and actions.
- **Reasoning** ([reasoning](references/chat.md#reasoning)): The model’s thinking, streamed with a clock, then folded to “Thought” and its duration.
- **Tool** ([tool](references/chat.md#tool)): One tool call the agent makes, with its input, output, errors and approval.
- **Confirmation** ([confirmation](references/chat.md#confirmation)): Asks a person to allow or deny a tool call.
- **Permission Rule** ([permission-rule](references/chat.md#permission-rule)): One saved rule that allows, asks for or denies a tool.
- **Trace** ([trace](references/chat.md#trace)): The building block for reasoning, tool calls, sources and more.
- **Plan** ([plan](references/chat.md#plan)): The agent’s plan, as a line with its progress that expands to its steps.
- **Questionnaire** ([questionnaire](references/chat.md#questionnaire)): Questions the agent asks one at a time, with the answers sent back as one reply.
- **Marker** ([marker](references/chat.md#marker)): A one-line note between messages, such as a status, an app event or a date.
- **Suggestions** ([suggestions](references/chat.md#suggestions)): A row of prompts the person can send with one press.
- **Context** ([context](references/chat.md#context)): How full the model’s context window is, as a small ring that opens a breakdown.
- **Model Selector** ([model-selector](references/chat.md#model-selector)): A trigger showing the chosen model and a searchable list of models grouped by provider.
- **Subagent Chip** ([subagent-chip](references/chat.md#subagent-chip)): The row a spawned subagent leaves in its parent’s conversation, with its status.
- **Subagent Tree** ([subagent-tree](references/chat.md#subagent-tree)): Every agent in a run and who started whom, with each one’s status and cost.
- **Compaction** ([compaction](references/chat.md#compaction)): The line a compaction leaves in the conversation; it opens to what was kept and dropped.
- **Changes** ([changes](references/chat.md#changes)): The card that lists the files a task touched, with what changed in each.
- **Chat Header** ([chat-header](references/chat.md#chat-header)): The bar above a conversation: its title on one side, its actions on the other.

### App shell

Reference: [references/app-shell.md](references/app-shell.md)

- **App Shell** ([app-shell](references/app-shell.md#app-shell)): The window layout for a desktop app.
- **Title Bar** ([title-bar](references/app-shell.md#title-bar)): A desktop window’s own title bar, which drags the window and holds the app’s controls.
- **App Title Row** ([app-title-row](references/app-shell.md#app-title-row)): The title and the buttons of an app’s page, on the window’s top row where there is one.
- **Page Header** ([page-header](references/app-shell.md#page-header)): A page’s title, description and actions.
- **Section** ([section](references/app-shell.md#section)): A titled part of a page, with a rule under its title instead of a box around it.
- **Inset Group** ([inset-group](references/app-shell.md#inset-group)): A settings section, its heading over one rounded card of rows divided by inset hairlines.
- **Settings Hero** ([settings-hero](references/app-shell.md#settings-hero)): The top of a settings page, its large icon beside the page title.
- **Dock** ([dock](references/app-shell.md#dock)): A panel at the bottom or end of the page, with closable tabs and a size people drag.
- **Tab Bar** ([tab-bar](references/app-shell.md#tab-bar)): The phone’s bottom tab bar: three to five destinations, each an icon over a short label.
- **Floating Panel** ([floating-panel](references/app-shell.md#floating-panel)): A panel in a corner of the window that leaves the page usable.
- **Floating Ball** ([floating-ball](references/app-shell.md#floating-ball)): A round button over the page that users drag to either side or tuck into the edge.
<!-- /generated:catalogue -->

## Patterns

When to use which component and how a flow behaves (which surface, which notification, how an approval asks), as numbered decision rules with states and en/zh copy. Before you build or change a flow, read its page and apply the behaviour rules. One short file per flow; [how to read them](references/patterns/about.md).

<!-- generated:patterns -->
### General

- **Surfaces** ([choosing-a-surface](references/patterns/choosing-a-surface.md)): Open things where they cover the least of the page.
- **Notifications** ([notification-hierarchy](references/patterns/notification-hierarchy.md)): Interrupt only as much as the message is worth.
- **Forms** ([forms](references/patterns/forms.md)): Check on submit, and put each error under its field with the fix.
- **Empty states** ([empty-states](references/patterns/empty-states.md)): Say in one line what’s missing, and offer the action that fills it.
- **Loading** ([loading](references/patterns/loading.md)): Show nothing for a short wait, and more the longer it runs.
- **Degraded service** ([degraded-service](references/patterns/degraded-service.md)): Keep what still works usable, and mark only the part that failed.
- **Disabled and read-only** ([disabled-and-read-only](references/patterns/disabled-and-read-only.md)): Say why a control is off, and show what can’t change as text.
- **Destructive actions** ([destructive-actions](references/patterns/destructive-actions.md)): Offer Undo when you can, and confirm first only when you can’t.
- **Status** ([status](references/patterns/status.md)): Show a state with an icon and a word, and keep color for what needs the person.
- **Search and filter** ([search-and-filter](references/patterns/search-and-filter.md)): Filter in place as the person types, and show every filter that applies.
- **Keyboard shortcuts** ([keyboard-shortcuts](references/patterns/keyboard-shortcuts.md)): Show each shortcut beside its action, and never take a key the browser or terminal owns.
- **Onboarding** ([onboarding](references/patterns/onboarding.md)): Teach a feature where it’s used, once, and let the person close it for good.
- **Long content** ([long-content](references/patterns/long-content.md)): Cut text where it says the least, and keep the whole of it one step away.

### Agent

- **Who did what** ([agent-provenance](references/patterns/agent-provenance.md)): Mark everything the agent wrote, so nobody takes it for the person’s own work.
- **Streaming** ([streaming-output](references/patterns/streaming-output.md)): Follow new text only while the reader is at the end, and never move what they are reading.
- **Tool calls** ([tool-calls](references/patterns/tool-calls.md)): Show each call as one line that says what it did, with the details a click away.
- **Tool approval** ([tool-approval](references/patterns/tool-approval.md)): Allow what this one command needs, and nothing more.
- **Permission modes** ([permission-modes](references/patterns/permission-modes.md)): Let the person choose how much the agent does without asking, and keep it in sight.
- **Plan preview** ([plan-preview](references/patterns/plan-preview.md)): Show the plan before the agent acts, and let the person change it before saying yes.
- **Background tasks** ([background-tasks](references/patterns/background-tasks.md)): Let the person leave a running task and come back to what it changed.
- **Interrupt and retry** ([interrupting](references/patterns/interrupting.md)): Give each way of stepping in its own control, and say what was kept.
- **Review and undo** ([review-and-undo](references/patterns/review-and-undo.md)): Show what the agent changed before it’s kept, and let the person rewind to any message.
- **Context window** ([context-window](references/patterns/context-window.md)): Never let the window fill or shrink without the person seeing it.
- **Sub-agents** ([subagents](references/patterns/subagents.md)): Show which agent did what, and which one is asking.
- **Tool results** ([tool-results](references/patterns/tool-results.md)): Keep tool calls out of the answer’s way until one fails or needs the person.
- **Reasoning** ([reasoning](references/patterns/reasoning.md)): Show that the model is thinking without burying the answer.
- **Citations** ([citations](references/patterns/citations.md)): Every claim should be one click from its source.
- **Verification** ([verification](references/patterns/verification.md)): Let the person trust the work only as far as it was checked.
- **Asking the user** ([asking-the-user](references/patterns/asking-the-user.md)): A question should cost the person one click, not a paragraph.
- **Feedback** ([response-feedback](references/patterns/response-feedback.md)): Let the person rate, retry or branch without losing the response they had.
- **Cost and usage** ([cost-and-usage](references/patterns/cost-and-usage.md)): Show what the session costs as it runs, and pause at the limit the person set.
<!-- /generated:patterns -->

## References

- `references/patterns/<flow>.md`: one pattern page (summary, components, states, behaviour rules, copy, do and don't).
- [references/installation.md](references/installation.md): the package, the style sheet, the class and the providers.
- [references/coming-from-radix.md](references/coming-from-radix.md): every Radix habit and its Base UI spelling.
- [references/i18n.md](references/i18n.md): `KitProvider`, `useKitStrings`, every string.
- [references/design.md](references/design.md): the design language (color, type, shape, elevation, density, long content, focus, motion, voice).
- `references/<group>.md`: the components of one catalogue group.
- On the kit site: `/llms.txt` (index), `/llms-full.txt` (everything), and `/docs/components/<slug>.md` for any page with its examples inline.
