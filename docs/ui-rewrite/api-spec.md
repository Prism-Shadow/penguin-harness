# Kit API contract

The kit's API reference is **shadcn/ui on Base UI** (the `base` registry of shadcn-ui/ui, `apps/v4/registry/bases/base/ui`). Coding agents have seen that API far more often than any other React component API, so every rule below exists to make an agent's first guess correct.

Reviewers check every component against this page. A finding that cites a rule here is an API finding (see review-loop.md).

## 1. Names

1. **A component shadcn/ui has keeps shadcn/ui's name and part names, exactly.** `Dialog`, `DialogTrigger`, `DialogContent`, `DialogHeader`, `DialogTitle`, `DialogDescription`, `DialogFooter`, `DialogClose`. No `Modal`, no `ConfirmModal`, no `DialogBody` unless shadcn/ui has it.
2. **A component only LobeHub UI has keeps Lobe's component name** (`Segmented`, `Toc`, `ElapsedTime`), but its parts and props follow the rules below, not Lobe's antd-shaped props.
3. **A component only we have** takes the name the AI SDK Elements / shadcn AI anatomy uses where one exists (`Reasoning`, `Tool`, `Confirmation`, `Plan`), otherwise a plain noun (`LogView`, `TitleBar`).
4. Parts are named `<Component><Part>` and exported flat from the same entry: `import { Tool, ToolHeader, ToolContent } from "@prismshadow/penguin-kit"`. No `Tool.Header` namespaces.
5. Files are kebab-case, one file per component family: `tool.tsx` exports `Tool`, `ToolHeader`, `ToolContent`, `ToolInput`, `ToolOutput`.

## 2. Composition over configuration

1. **Content is children, not props.** A dialog's buttons are `<DialogFooter><Button/></DialogFooter>`, not `footer={…}` or `confirmLabel="…"`. A menu is `<DropdownMenuItem>` children, not `items={[…]}`.
2. **A data-driven shortcut is allowed only as an extra, never as the only way.** `Combobox`, `Select` and `DataTable` take `items` / `columns` because shadcn/ui's do. Two kit parts take data for a reason of their own: `LogViewContent` takes `lines: string[]` (it virtualizes a log of any length, so it has to own the rows) and `Markdown` takes its sources as `citations`. Nothing else does.
3. **No boolean-prop modes** (`danger`, `ghost`, `glass`, `shadow`, `block`). A visual mode is a `variant`; a structural mode is a different part. See the `vercel-composition-patterns` skill. This binds props the kit adds; a prop the shadcn/ui source already has keeps its shadcn/ui shape (see 3.6).
4. **Polymorphism uses Base UI's `render` prop**, never `asChild`: `<DialogTrigger render={<Button variant="outline" />}>Open</DialogTrigger>`. The `shadcn` skill's `base-vs-radix.md` lists the differences agents trip on.

## 3. Props

1. Every part accepts and forwards `className` and the native props of its element (`...props` spread last). Base UI parts accept the Base UI part's props (`DialogPrimitive.Popup.Props`).
2. **`variant` and `size` only, with shadcn/ui's values.**
   - Button `variant`: `default | outline | secondary | ghost | destructive | link`. `size`: `default | xs | sm | lg | icon | icon-xs | icon-sm | icon-lg`.
   - Other components reuse the same words: `variant="destructive"` on `DropdownMenuItem`, `variant="outline"` on `Badge`.
   - A new variant needs a reason in the component's page and a review.
3. **Controlled state uses Base UI's names:** `open` / `defaultOpen` / `onOpenChange`, `value` / `defaultValue` / `onValueChange`, `checked` / `onCheckedChange`. Never `onClose`, `setOpen`, `visible`, `onChange` for a non-input.
4. Event callbacks start with `on`. Boolean props read as adjectives (`disabled`, `required`), never `isDisabled`.
5. No `style`-shaped convenience props (`width`, `padding`, `gap`, `color`). Callers use `className`.
6. **Parity wins over these naming rules.** A prop inherited from the shadcn/ui source of the same component keeps its name and shape even where 2.3 or 3.4 would name it differently: `showCloseButton` (DialogContent, DialogFooter, SheetContent, CommandDialog), `showClear` / `showTrigger` (ComboboxInput), `inset` (menu items and labels), `isActive` (SidebarMenuButton, PaginationLink). Rules 2.3 and 3.4 bind only props the kit adds. Likewise a Radix-era prop the kit accepts for first-guess compatibility (`onSelect` on menu items, Sonner's toast options) follows the Radix or Sonner shape.

## 4. Icons

1. Icons are `lucide-react` components, passed as children: `<Button><PlusIcon /> Add</Button>`.
2. Use the `…Icon` export names (`PlusIcon`, not `Plus`).
3. The kit sizes icons through CSS (`[&_svg:not([class*='size-'])]:size-4`), so callers never pass a size prop.
4. Brand and file-type marks live in `FileIcon` and the site's brand set, not in lucide.
5. Nothing without an image is drawn as a letter taken from its name (DESIGN.md §Iconography). Each kind has one default that the part draws when it has no children: a person `<AvatarFallback />`, a group or “everyone” `<AvatarFallback kind="group" />`, an Agent `AgentAvatar`, a provider or model without a brand mark `ModelSelectorLogo` (the box glyph), an app, plugin or workbench `<AppIcon app={id} />` (upstream main’s full-colour drawing for one of ours, else the default app icon; a third party’s Lucide or monochrome mark is `mark` + `hue`), a website its Simple Icons mark or the globe glyph. Pass no child to get the default: an empty string still replaces it.

## 5. Styling

1. **Structure in TSX, look in the style sheet.** A component's TSX holds only layout and behavior classes plus a hook class `pk-<component>[-<part>]` and `pk-<component>-variant-<v>` / `pk-<component>-size-<s>`. Colors, radius, borders, shadows and density live in the style sheet (`.style-penguin { .pk-button { @apply … } }`). This is shadcn/ui's own split (`cn-*` classes in `registry/styles/style-*.css`), and it is what lets a theme change shape, not only color.
2. Every part carries `data-slot="<component>-<part>"`. State is styled through Base UI's data attributes (`data-open`, `data-checked`, `data-disabled`, `data-highlighted`), never through classes computed in JS.
3. Class merging goes through `cn()` (clsx + tailwind-merge), so a caller's `className` wins.
4. Semantic color tokens only (`bg-primary`, `text-muted-foreground`, `border-border`). No palette utilities (`bg-blue-500`), no hex, no `rgb()` in components.
5. Variants are declared with `cva`, exported as `<component>Variants` like `buttonVariants`.
6. Where the kit's look departs from shadcn/ui's to hold long or CJK content (wrapping buttons, a one-row breadcrumb, AlertAction in its own column), the change is classes only and is recorded in DESIGN.md §Long content. Names, props and default behaviour stay shadcn's.
7. **A default behaviour may differ from shadcn/ui's only on purpose:** DESIGN.md records the change and why, and the component's page states it with the prop that restores shadcn's behaviour. A caller's prop always wins over the kit's default. The current deliberate changes:

   | Component | shadcn/ui | Kit | Where it is recorded | Override |
   |---|---|---|---|---|
   | `TooltipProvider` | `delay={0}` | `delay={500}` before the first tooltip; neighbours then open at once | DESIGN.md §Motion | `<TooltipProvider delay={0}>` |
   | `DialogContent`, `SheetContent` | Base UI's initial focus: the first tabbable element | the first control outside the footer, else the close button; never a footer action | DESIGN.md §Focus and state | `initialFocus={ref}`, `initialFocus={false}` |
   | `PopoverContent` | Base UI's initial focus | a Calendar inside it gets focus on its selected day, else today | DESIGN.md §Focus and state | `initialFocus` |
   | Toast | title and description unclamped | title stops at 3 lines, description at 4, full text in `title` and to screen readers | DESIGN.md §Long content | none: put detail behind the toast's action |
   | `TabsList variant="line"` | each `TabsTrigger` draws its own `after:` underline | one `[data-slot=tabs-indicator]` element, the list's last child, slides to the active tab | DESIGN.md §Motion | style it with `[&_[data-slot=tabs-indicator]]:bg-primary` on `TabsList` |
   | `AvatarFallback` | renders its children only (initials by convention) | with no children, the person glyph, or the people glyph with `kind="group"` | DESIGN.md §Iconography | pass children |
   | `DropdownMenuContent`, `ContextMenuContent`, `MenubarContent` | `min-w-32` (menubar `min-w-36`) | at least 11rem wide, 24px between a label and its shortcut | DESIGN.md §Density and spacing | a `min-w-*` class |
   | `ComboboxContent` | at least the anchor's width plus 28px | the anchor's width; a search field inside it is a borderless row | DESIGN.md §Density and spacing | a `w-*` class |
   | `TableRow` | `border-b` on the row | the rule is an inset shadow in each cell, so a row fill never breaks it; a `border-*` class on the row no longer draws the rule | DESIGN.md §Long content | `*:shadow-none` on the row |
   | `CardAction` | pulled up with a negative margin | a box of the title's line height with its child centred | card page | none |
   | `TabsList` | does not scroll on its own | scrolls the selected tab into view, on mount and when the selection changes | DESIGN.md §Long content | none |
   | `CardFooter`, `DialogFooter`, `AlertDialogFooter` | no wrap | `flex-wrap` (plain, not reversed) | DESIGN.md §Long content | `flex-nowrap` |
   | `DialogContent`, `AlertDialogContent` | `grid gap-4` | `flex flex-col gap-4` (the scroll hint needs a flex container); children stretch as before | DESIGN.md §Long content, dialog and alert-dialog pages | none on the content: wrap the children in `<div className="grid grid-cols-2 gap-4">` |

## 6. Accessibility and behavior

1. Interaction comes from Base UI. A component never hand-rolls focus trapping, roving focus, typeahead, positioning or dismiss logic that a Base UI part provides.
2. Every icon-only control has an accessible name (`aria-label` or an `sr-only` span), as shadcn/ui's `DialogClose` does.
3. Controls keep the default cursor (`cursor: default`), as Tailwind v4 and shadcn/ui do. Links keep the pointer.
4. Keyboard-triggered actions do not animate (Emil Kowalski, Rauno).

## 7. Copy and i18n

1. The kit holds no product copy. Every user-visible default string (`Close`, `Copy`, `Loading`, sr-only and `aria-label` text included) comes from `KitProvider`: `<KitProvider locale="zh" strings={{ close: "…" }}>`. A part reads it with `useKitStrings()`; without a provider the kit speaks English. The built-in dictionaries are exported as `kitStrings.en` / `kitStrings.zh`. A prop that carries the same text (`title`, `text`, children) still wins over the dictionary.
2. Text never truncates silently: a truncated label gets a tooltip with the full text. A kit part that truncates its own text sets a native `title` (lib/text.tsx: `truncateText`, `textOf`, `useOverflowTitle`); a caller that truncates (`truncate` on a table cell) passes `title` itself, except in the Web App, which shows any cut line whole on hover and allows no native `title` on an element (`packages/web/test/no-native-title.test.ts`).

## 8. Files per component

Following LobeHub UI's `AGENTS.md`, adapted to where the repo keeps them:

| File | Holds |
|---|---|
| `packages/kit/src/components/<name>.tsx` | the component family |
| `packages/kit/src/styles/style-penguin.css` | the look of every component, one `.pk-<component>` block each; a second style is a second file next to it (`style-<name>.css`), not a folder per component |
| `packages/kit-site/src/content/components/<name>.mdx` | the page: preview, usage, examples, API reference |
| `packages/kit-site/src/examples/<name>-<example>.tsx` | one file per demo |
| `packages/kit/test/<name>.test.tsx` | behavior and a11y tests, run by `pnpm -r test`. The first is `badge.test.tsx`, which guards a shadcn default that regressed twice (an empty Badge renders, for the status dot). A default the kit must keep gets a test there; most behavior added since r1 (menu `onSelect`, the CommandDialog root, the toast option mapping, KitProvider, the overflow titles) is still checked only by the review loop. |

## 9. What an API review checks

For each component, the reviewer opens the shadcn/ui source of the same component (or the closest one) and answers:

1. Are the names of the component and every part identical?
2. Are the props of every part a superset of shadcn/ui's, with the same names and value sets?
3. Does any content travel through a prop instead of children?
4. Is there a boolean mode that should be a variant?
5. Would an agent that only knows shadcn/ui write correct code for this component on the first try? Write the snippet it would write and check it type-checks.
