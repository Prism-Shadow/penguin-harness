---
name: penguin-kit
description: >
  Build React UI with Penguin Kit (@prismshadow/penguin-kit), the PenguinHarness component kit:
  shadcn/ui's component API on Base UI, in the PenguinHarness design language. Use when writing,
  reviewing or fixing code that imports @prismshadow/penguin-kit, building a PenguinHarness screen,
  Workbench page or plugin UI, choosing a kit component, or porting shadcn/ui or Radix code to the
  kit. Trigger on: penguin-kit, Penguin Kit, PenguinHarness UI, "style-penguin", KitProvider,
  a shadcn snippet that fails to type-check against the kit (asChild, delayDuration, type="single").
---

# Penguin Kit

The kit is shadcn/ui's API (component names, part names, props, `variant` and `size` values) on [Base UI](https://base-ui.com), styled in the PenguinHarness design language. If you know shadcn/ui, your first guess is usually right; this skill lists where it is not.

It is a **package**, not a copy-paste registry. Import every part from `@prismshadow/penguin-kit`. There is no `components/ui/` folder, no `components.json` and no `npx shadcn add`.

## Workflow

1. Find the component in the [catalogue](#catalogue) below. Prefer the obvious composition a shadcn/ui user would write.
2. Read its entry in `references/<group>.md`: exports, usage, composition, and where it differs from shadcn/ui. For every example of a component, read the page's Markdown on the kit site (`/docs/components/<slug>.md`; `/llms.txt` lists them all).
3. Write the code with the [conventions](#api-conventions) and the [design rules](#design-rules) below.
4. Type-check. Most Radix habits fail there; the three that do not are in [Common mistakes](#common-mistakes).

## Install and set up

Full steps: [references/installation.md](references/installation.md). In short, the kit needs React 19, Tailwind CSS v4 and a bundler that compiles TypeScript from `node_modules` (Vite does). Inside the PenguinHarness repo, depend on `"@prismshadow/penguin-kit": "workspace:*"` and `lucide-react`.

```css title="app.css"
@import "tailwindcss";
@import "@prismshadow/penguin-kit/styles.css";
@import "@prismshadow/penguin-kit/fonts.css";
```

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
- **Styling** is `className`, merged with `cn()` so yours wins. There are no `style`-shaped props (`width`, `gap`, `color`). Use semantic color classes only.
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
| `CardFooter`, `DialogFooter`, `AlertDialogFooter` | no wrap | `flex-wrap` (plain, not reversed) | design.md §Long content | `flex-nowrap` |
| `DialogContent`, `AlertDialogContent` | `grid gap-4` | `flex flex-col gap-4` (the scroll hint needs a flex container); children stretch as before | design.md §Long content, dialog and alert-dialog pages | none on the content: wrap the children in `<div className="grid grid-cols-2 gap-4">` |
<!-- /generated:defaults -->

## Design rules

The full design language is [references/design.md](references/design.md). The rules an agent breaks most:

- **Semantic color tokens only**: `bg-primary`, `text-muted-foreground`, `border-border`, `bg-chart-1`. Never palette utilities (`bg-blue-500`), hex or `rgb()`. Chart series take `var(--chart-1)` … `var(--chart-5)`.
- **One primary action per view.** Primary is ink (`variant="default"`); the rest are `outline`, `secondary` or `ghost`.
- **Gold (`brand`) is a mark, never a fill**: the brand mark, the active marker and "live" state. Never gold text on white, never a large gold area.
- **Status colors** (`success`, `warning`, `destructive`, `info`) sit on an icon, a small badge or a thin bar, never a large tinted panel (an `Alert` keeps the card surface; only its icon takes the hue).
- **No decoration**: no gradients, glows, glass, noise, colored dots that mean nothing, or "→" appended to buttons.
- **Text**: sentence case, no all-caps labels, no tracked-out eyebrows, no monospace except code, paths and IDs. `tabular-nums` only where digits line up down a column.
- **Long and Chinese content holds**: never truncate silently (a cut label gets a `title`); let rows of buttons `flex-wrap`; size a button with `size`, not `h-*`. Chinese text is never letter-spaced or uppercased.
- **Every icon-only control** has an accessible name (`aria-label`) and a tooltip.
- **Density**: controls are 32px by default (`sm` 28, `lg` 36), list rows 32–40px, card padding 16px. Whitespace groups; it never fills.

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

## Catalogue

Every component, grouped as on the kit site. Each group's reference holds the exports, usage and differences of its components.

<!-- generated:catalogue -->
### Actions

Reference: [references/actions.md](references/actions.md)

- **Button** ([button](references/actions.md#button)): Starts an action. A link can borrow its look.
- **Button Group** ([button-group](references/actions.md#button-group)): A container that groups related buttons together with consistent styling.
- **Toggle** ([toggle](references/actions.md#toggle)): A two-state button that can be either on or off.
- **Toggle Group** ([toggle-group](references/actions.md#toggle-group)): A set of two-state buttons that can be toggled on or off.
- **Copy Button** ([copy-button](references/actions.md#copy-button)): A button that copies text to the clipboard and confirms it in place.
- **Kbd** ([kbd](references/actions.md#kbd)): Used to display textual user input from keyboard.
- **Link** ([link](references/actions.md#link)): A text link, inline in a sentence or standing on its own.

### Forms

Reference: [references/forms.md](references/forms.md)

- **Field** ([field](references/forms.md#field)): Combine labels, controls, and help text to compose accessible form fields and grouped inputs.
- **Label** ([label](references/forms.md#label)): Renders an accessible label associated with controls.
- **Input** ([input](references/forms.md#input)): A text input component for forms and user data entry with built-in styling and accessibility features.
- **Input Group** ([input-group](references/forms.md#input-group)): Add addons, buttons, and helper content to inputs.
- **Search Input** ([search-input](references/forms.md#search-input)): A search box with a clear button that empties on Escape.
- **Password Input** ([password-input](references/forms.md#password-input)): A password field with a button that shows and hides what was typed.
- **Textarea** ([textarea](references/forms.md#textarea)): Displays a form textarea or a component that looks like a textarea.
- **Number Input** ([number-input](references/forms.md#number-input)): A number box with minus and plus buttons, keyboard stepping and an optional unit.
- **Select** ([select](references/forms.md#select)): Displays a list of options for the user to pick from—triggered by a button.
- **Native Select** ([native-select](references/forms.md#native-select)): A styled native HTML select element with consistent design system integration.
- **Combobox** ([combobox](references/forms.md#combobox)): Autocomplete input with a list of suggestions.
- **Checkbox** ([checkbox](references/forms.md#checkbox)): A control that allows the user to toggle between checked and not checked.
- **Radio Group** ([radio-group](references/forms.md#radio-group)): A set of checkable buttons—known as radio buttons—where no more than one of the buttons can be checked at a time.
- **Switch** ([switch](references/forms.md#switch)): A control that allows the user to toggle between checked and not checked.
- **Slider** ([slider](references/forms.md#slider)): An input where the user selects a value from within a given range.
- **Input OTP** ([input-otp](references/forms.md#input-otp)): Accessible one-time password component with copy-paste functionality.
- **Segmented** ([segmented](references/forms.md#segmented)): A 2- to 5-way choice drawn as one control, with the chosen option raised.
- **Tag Input** ([tag-input](references/forms.md#tag-input)): A text box that turns what is typed into removable tags.
- **Hotkey Input** ([hotkey-input](references/forms.md#hotkey-input)): Records a keyboard shortcut and shows it as keycaps.
- **Date Picker** ([date-picker](references/forms.md#date-picker)): Picks a date, a range or a time in a field that opens a calendar.
- **Calendar** ([calendar](references/forms.md#calendar)): Picks a date or a range from a month grid.
- **Color Picker** ([color-picker](references/forms.md#color-picker)): Picks a color from an area, a hue slider, a hex box or preset swatches.
- **Rating** ([rating](references/forms.md#rating)): A row of stars for a score, five by default.
- **File Upload** ([file-upload](references/forms.md#file-upload)): Picks files by browsing or by dropping them, with checks on type, size and count.

### Data display

Reference: [references/data-display.md](references/data-display.md)

- **Card** ([card](references/data-display.md#card)): Displays a card with header, content, and footer.
- **Item** ([item](references/data-display.md#item)): A versatile component for displaying content with media, title, description, and actions.
- **Glide Highlight** ([glide-highlight](references/data-display.md#glide-highlight)): One hover fill that glides between the items of a list, a nav row or a grid.
- **Motion List** ([motion-list](references/data-display.md#motion-list)): Animates rows as they are added, removed or reordered.
- **Table** ([table](references/data-display.md#table)): Rows and columns of data, with an optional caption and footer.
- **Data Table** ([data-table](references/data-display.md#data-table)): Sortable, filterable tables built with TanStack Table.
- **Badge** ([badge](references/data-display.md#badge)): A small label for a status, a count or a tag.
- **Avatar** ([avatar](references/data-display.md#avatar)): An image element with a fallback for representing the user.
- **Typography** ([typography](references/data-display.md#typography)): Styles for headings, body text, lists, quotes, tables and code.
- **Empty** ([empty](references/data-display.md#empty)): Use the Empty component to display an empty state.
- **Skeleton** ([skeleton](references/data-display.md#skeleton)): Shapes that hold the layout in place while its content loads, so nothing jumps when it arrives.
- **Chart** ([chart](references/data-display.md#chart)): Charts built on Recharts, styled by the kit.
- **Description List** ([description-list](references/data-display.md#description-list)): Label and value pairs, such as the details of a session, a machine or a release.
- **Meta Line** ([meta-line](references/data-display.md#meta-line)): Short facts on one line, such as a version, a status and a count.
- **Stat** ([stat](references/data-display.md#stat)): One reading, such as a count, a spend or a duration, with its label and a line of detail.
- **Animated Number** ([animated-number](references/data-display.md#animated-number)): A number that counts to its new value when it changes.
- **Elapsed Time** ([elapsed-time](references/data-display.md#elapsed-time)): How long something has been running, its final duration, or the time left until it runs again.
- **Tree** ([tree](references/data-display.md#tree)): A hierarchy people expand and walk with the keyboard, such as a file tree.
- **File Icon** ([file-icon](references/data-display.md#file-icon)): The icon of a file or folder, picked from its name.
- **Icon** ([icon](references/data-display.md#icon)): Draws an icon by component, by name or from an image.
- **Timeline** ([timeline](references/data-display.md#timeline)): Events in order on a rail, and spans of time laid out in lanes.
- **Entity Card** ([entity-card](references/data-display.md#entity-card)): A card for one plugin, model or agent in a grid.
- **Image** ([image](references/data-display.md#image)): An image with a loading placeholder, a failed state and a lightbox.
- **Clamped Text** ([clamped-text](references/data-display.md#clamped-text)): Long text cut after a few lines, with Show more to read the rest.
- **Truncate** ([truncate](references/data-display.md#truncate)): One line of text cut with an ellipsis, at the end or in the middle, with the full text on hover.

### Feedback

Reference: [references/feedback.md](references/feedback.md)

- **Alert** ([alert](references/feedback.md#alert)): Displays a callout for user attention.
- **Progress** ([progress](references/feedback.md#progress)): Displays an indicator showing the completion progress of a task, typically displayed as a progress bar.
- **Usage Bar** ([usage-bar](references/feedback.md#usage-bar)): One stacked bar that shows how a total splits into its parts.
- **Spinner** ([spinner](references/feedback.md#spinner)): An indicator that can be used to show a loading state.
- **Toast** ([toast](references/feedback.md#toast)): A succinct message that is displayed temporarily.
- **Status** ([status](references/feedback.md#status)): A state as an icon and a word, a dot, or an icon alone.
- **Staged Progress** ([staged-progress](references/feedback.md#staged-progress)): One progress bar for a job that runs in a few stages.

### Overlays

Reference: [references/overlays.md](references/overlays.md)

- **Dialog** ([dialog](references/overlays.md#dialog)): A window over the page for one short task. The page behind waits until it closes.
- **Alert Dialog** ([alert-dialog](references/overlays.md#alert-dialog)): A modal dialog that interrupts the user with important content and expects a response.
- **Sheet** ([sheet](references/overlays.md#sheet)): Extends the Dialog component to display content that complements the main content of the screen.
- **Drawer** ([drawer](references/overlays.md#drawer)): A panel that slides in from an edge of the screen and swipes away.
- **Popover** ([popover](references/overlays.md#popover)): A panel that opens from a button, for a short note or a few settings beside it.
- **Hover Card** ([hover-card](references/overlays.md#hover-card)): Preview what a link points to when the pointer rests on it.
- **Tooltip** ([tooltip](references/overlays.md#tooltip)): A popup that displays information related to an element when the element receives keyboard focus or the mouse hovers over it.
- **Dropdown Menu** ([dropdown-menu](references/overlays.md#dropdown-menu)): A list of actions or options that opens from a button.
- **Context Menu** ([context-menu](references/overlays.md#context-menu)): The actions for what’s under the pointer, opened with a right-click or a long press.
- **Menubar** ([menubar](references/overlays.md#menubar)): A visually persistent menu common in desktop applications that provides quick access to a consistent set of commands.
- **Command** ([command](references/overlays.md#command)): Command menu for search and quick actions.

### Navigation and layout

Reference: [references/navigation.md](references/navigation.md)

- **Tabs** ([tabs](references/navigation.md#tabs)): A set of layered sections of content—known as tab panels—that are displayed one at a time.
- **Accordion** ([accordion](references/navigation.md#accordion)): A vertically stacked set of interactive headings that each reveal a section of content.
- **Collapsible** ([collapsible](references/navigation.md#collapsible)): Shows and hides one panel under its trigger.
- **Breadcrumb** ([breadcrumb](references/navigation.md#breadcrumb)): Displays the path to the current resource using a hierarchy of links.
- **Pagination** ([pagination](references/navigation.md#pagination)): Pagination with page navigation, next and previous links.
- **Navigation Menu** ([navigation-menu](references/navigation.md#navigation-menu)): Top-level links that open panels of destinations, for an app or site header.
- **Sidebar** ([sidebar](references/navigation.md#sidebar)): The app’s side navigation, built from groups and menus, that collapses to icons or slides off-canvas.
- **Resizable** ([resizable](references/navigation.md#resizable)): Accessible resizable panel groups and layouts with keyboard support.
- **Scroll Area** ([scroll-area](references/navigation.md#scroll-area)): Augments native scroll functionality for custom, cross-browser styling.
- **Separator** ([separator](references/navigation.md#separator)): Visually or semantically separates content.
- **Aspect Ratio** ([aspect-ratio](references/navigation.md#aspect-ratio)): Displays content within a desired ratio.
- **Carousel** ([carousel](references/navigation.md#carousel)): A carousel with motion and swipe built using Embla.
- **Direction** ([direction](references/navigation.md#direction)): A provider component that sets the text direction for your application.
- **Stepper** ([stepper](references/navigation.md#stepper)): The steps of a process and where it stands.
- **Toc** ([toc](references/navigation.md#toc)): A page’s table of contents that follows the section being read.
- **Sortable List** ([sortable-list](references/navigation.md#sortable-list)): A list people put in order by dragging, or from the keyboard.

### Content

Reference: [references/content.md](references/content.md)

- **Code Block** ([code-block](references/content.md#code-block)): Displays code, terminal output and diffs with an optional header, line numbers and a copy button.
- **Markdown** ([markdown](references/content.md#markdown)): Renders Markdown with code, diagrams, math and citations, while it streams.
- **Diff** ([diff](references/content.md#diff)): Shows the difference between two versions of a file, or a patch, with highlighting and changed words marked.
- **Log View** ([log-view](references/content.md#log-view)): Shows command output or a long log as it arrives, with ANSI colors.
- **Code Editor** ([code-editor](references/content.md#code-editor)): Edits code with CodeMirror 6, with syntax highlighting and line numbers. Loads on first use.
- **Mermaid** ([mermaid](references/content.md#mermaid)): Draws a Mermaid diagram from its source, in the kit’s colors.
- **Math Formula** ([math-formula](references/content.md#math-formula)): Typesets a TeX formula with KaTeX, inline or on its own line.
- **HTML Preview** ([html-preview](references/content.md#html-preview)): Runs an HTML page in a sandboxed frame, with a toggle to its source.
- **Find Bar** ([find-bar](references/content.md#find-bar)): Find text on a page, with a match counter and previous and next.
- **Editable Text** ([editable-text](references/content.md#editable-text)): Text that turns into a text box in place when pressed.
- **Citation** ([citation](references/content.md#citation)): A numbered reference in text that shows its source.
- **QR Code** ([qr-code](references/content.md#qr-code)): Encodes a link or a token as a QR code, with an optional logo and an overlay for expired codes.
- **Video** ([video](references/content.md#video)): A video player built from parts, with keyboard control, and an embed for YouTube, Vimeo and Bilibili.
- **Emoji Picker** ([emoji-picker](references/content.md#emoji-picker)): Search or browse emoji, with skin tones, in the page’s language.

### Chat and agent

Reference: [references/chat.md](references/chat.md)

- **Message Scroller** ([message-scroller](references/chat.md#message-scroller)): A chat scroll container that keeps the reader’s place while replies stream.
- **Message** ([message](references/chat.md#message)): Displays a message in a conversation, with optional avatar, header, footer, and alignment.
- **Bubble** ([bubble](references/chat.md#bubble)): Displays conversational content in a message bubble. Supports variants, alignment, grouping, reactions, and collapsible content.
- **Prompt Input** ([prompt-input](references/chat.md#prompt-input)): A message field with attachments, a toolbar and a send button that turns into a stop button.
- **Attachment** ([attachment](references/chat.md#attachment)): Displays a file or image attachment with media, metadata, upload state, and actions.
- **Reasoning** ([reasoning](references/chat.md#reasoning)): The model’s thinking, as one line that streams with a live clock and folds to “Thought for 12s”.
- **Tool** ([tool](references/chat.md#tool)): A tool call the agent makes, from its input to its output, including errors and calls that wait for approval.
- **Confirmation** ([confirmation](references/chat.md#confirmation)): Asks a person to allow or deny a tool call.
- **Permission Rule** ([permission-rule](references/chat.md#permission-rule)): One saved rule that allows, asks for or denies a tool.
- **Trace** ([trace](references/chat.md#trace)): The building block for reasoning, tool calls, sources and more.
- **Plan** ([plan](references/chat.md#plan)): The agent’s plan, as a line with its progress that expands to its steps.
- **Questionnaire** ([questionnaire](references/chat.md#questionnaire)): A multi-step questionnaire with single-choice, multiple-choice, freeform, and skippable questions.
- **Marker** ([marker](references/chat.md#marker)): Displays an inline status, system note, bordered row, or labeled separator in a conversation.
- **Suggestions** ([suggestions](references/chat.md#suggestions)): A row of prompts the person can send with one press.
- **Context** ([context](references/chat.md#context)): How full the model’s context window is, as a small ring that opens a breakdown.
- **Model Selector** ([model-selector](references/chat.md#model-selector)): A trigger showing the chosen model and a searchable list of models grouped by provider.
- **Subagent Chip** ([subagent-chip](references/chat.md#subagent-chip)): The row a spawned subagent leaves in its parent’s conversation, with its status.
- **Subagent Tree** ([subagent-tree](references/chat.md#subagent-tree)): Every agent in a run and who started whom, with each one’s status and cost.
- **Compaction** ([compaction](references/chat.md#compaction)): The line a compaction leaves in the conversation, opening to what was kept and what was dropped.
- **Changes** ([changes](references/chat.md#changes)): The card that lists the files a task touched, with what changed in each.
- **Chat Header** ([chat-header](references/chat.md#chat-header)): The bar above a conversation: its title on one side, its actions on the other.

### App shell

Reference: [references/app-shell.md](references/app-shell.md)

- **App Shell** ([app-shell](references/app-shell.md#app-shell)): The window layout for a desktop app.
- **Title Bar** ([title-bar](references/app-shell.md#title-bar)): A desktop window’s own title bar, which drags the window and holds the app’s controls.
- **Page Header** ([page-header](references/app-shell.md#page-header)): A page’s title, description and actions.
- **Section** ([section](references/app-shell.md#section)): A titled part of a page, with a rule under its title instead of a box around it.
- **Dock** ([dock](references/app-shell.md#dock)): A panel docked to the bottom or the end of the page, with closable tabs, actions, and a size the user drags.
- **Tab Bar** ([tab-bar](references/app-shell.md#tab-bar)): The phone’s bottom tab bar, with three to five destinations, each an icon over a short label.
- **Floating Panel** ([floating-panel](references/app-shell.md#floating-panel)): A panel in a corner of the window that leaves the page usable.
- **Floating Ball** ([floating-ball](references/app-shell.md#floating-ball)): A round button over the page that users drag to either side or tuck into the edge.
<!-- /generated:catalogue -->

## Patterns

When to use which component and how a flow behaves (which surface, which notification, how an approval asks), as numbered decision rules with states and en/zh copy. Before building a flow, check whether a pattern covers it, and apply its behaviour rules. The full pages are in [references/patterns.md](references/patterns.md).

<!-- generated:patterns -->
### General

- **Surfaces** ([choosing-a-surface](references/patterns.md#surfaces)): Open things where they cover the least of the page.
- **Notifications** ([notification-hierarchy](references/patterns.md#notifications)): Interrupt only as much as the message is worth.
- **Forms** ([forms](references/patterns.md#forms)): Check on submit, and put each error under its field with the fix.
- **Empty states** ([empty-states](references/patterns.md#empty-states)): Say in one line what’s missing, and offer the action that fills it.
- **Loading** ([loading](references/patterns.md#loading)): Show nothing for a short wait, and more the longer it runs.
- **Degraded service** ([degraded-service](references/patterns.md#degraded-service)): Keep what still works usable, and mark only the part that failed.
- **Disabled and read-only** ([disabled-and-read-only](references/patterns.md#disabled-and-read-only)): Say why a control is off, and show what can’t change as text.
- **Destructive actions** ([destructive-actions](references/patterns.md#destructive-actions)): Offer Undo when you can, and confirm first only when you can’t.
- **Status** ([status](references/patterns.md#status)): Show a state with an icon and a word, and keep color for what needs the person.
- **Search and filter** ([search-and-filter](references/patterns.md#search-and-filter)): Filter in place as the person types, and show every filter that applies.
- **Keyboard shortcuts** ([keyboard-shortcuts](references/patterns.md#keyboard-shortcuts)): Show each shortcut beside its action, and never take a key the browser or terminal owns.
- **Onboarding** ([onboarding](references/patterns.md#onboarding)): Teach a feature where it’s used, once, and let the person close it for good.
- **Long content** ([long-content](references/patterns.md#long-content)): Cut text where it says the least, and keep the whole of it one step away.

### Agent

- **Who did what** ([agent-provenance](references/patterns.md#who-did-what)): Mark everything the agent wrote, so nobody takes it for the person’s own work.
- **Streaming** ([streaming-output](references/patterns.md#streaming)): Follow new text only while the reader is at the end, and never move what they are reading.
- **Tool calls** ([tool-calls](references/patterns.md#tool-calls)): Show each call as one line that says what it did, with the details a click away.
- **Tool approval** ([tool-approval](references/patterns.md#tool-approval)): Allow what this one command needs, and nothing more.
- **Permission modes** ([permission-modes](references/patterns.md#permission-modes)): Let the person choose how much the agent does without asking, and keep it in sight.
- **Plan preview** ([plan-preview](references/patterns.md#plan-preview)): Show the plan before the agent acts, and let the person change it before saying yes.
- **Background tasks** ([background-tasks](references/patterns.md#background-tasks)): Let the person leave a running task and come back to what it changed.
- **Interrupt and retry** ([interrupting](references/patterns.md#interrupt-and-retry)): Give each way of stepping in its own control, and say what was kept.
- **Review and undo** ([review-and-undo](references/patterns.md#review-and-undo)): Show what the agent changed before it’s kept, and let the person rewind to any message.
- **Context window** ([context-window](references/patterns.md#context-window)): Never let the window fill or shrink without the person seeing it.
- **Sub-agents** ([subagents](references/patterns.md#sub-agents)): Show which agent did what, and which one is asking.
- **Tool results** ([tool-results](references/patterns.md#tool-results)): Keep tool calls out of the answer’s way until one fails or needs the person.
- **Reasoning** ([reasoning](references/patterns.md#reasoning)): Show that the model is thinking without burying the answer.
- **Citations** ([citations](references/patterns.md#citations)): Every claim should be one click from its source.
- **Verification** ([verification](references/patterns.md#verification)): Let the person trust the work only as far as it was checked.
- **Asking the user** ([asking-the-user](references/patterns.md#asking-the-user)): A question should cost the person one click, not a paragraph.
- **Feedback** ([response-feedback](references/patterns.md#feedback)): Let the person rate, retry or branch without losing the response they had.
- **Cost and usage** ([cost-and-usage](references/patterns.md#cost-and-usage)): Show what the session costs as it runs, and pause at the limit the person set.
<!-- /generated:patterns -->

## References

- [references/patterns.md](references/patterns.md): every pattern page (summary, components, states, behaviour rules, copy, do and don't).
- [references/installation.md](references/installation.md): the package, the style sheet, the class and the providers.
- [references/coming-from-radix.md](references/coming-from-radix.md): every Radix habit and its Base UI spelling.
- [references/i18n.md](references/i18n.md): `KitProvider`, `useKitStrings`, every string.
- [references/design.md](references/design.md): the design language (color, type, shape, elevation, density, long content, focus, motion, voice).
- `references/<group>.md`: the components of one catalogue group.
- On the kit site: `/llms.txt` (index), `/llms-full.txt` (everything), and `/docs/components/<slug>.md` for any page with its examples inline.
