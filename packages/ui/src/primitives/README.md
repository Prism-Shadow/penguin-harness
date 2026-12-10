# `@prismshadow/penguin-ui/primitives` and `@prismshadow/penguin-ui/icons`

Two additive source entries beside the root entry (specs 05, Web App › shared UI package). They
give the package's components the shadcn/ui and lucide vocabulary that coding models write
zero-shot. They are not a second implementation.

- **Same rendering.** Every compound component delegates to the token classes, theme hooks
  (`ui-frame`, `ui-glass`, `ui-scrim`, `ui-underline-nav`), Esc-layer stack, focus trap and portal
  positioning of the root entry's component, and renders the same DOM. `test/primitives.dom.test.ts`
  compares them.
- **Who imports them.** New code in Web App modules (`packages/web`, `library/*/src/web`) and the
  gallery may. Existing code stays on the root entry and is not migrated. The root entry and the
  legacy wrappers (`Modal`, `ConfirmModal`, `Dropdown` + `Menu`, `Notice`, `Tabs items`,
  `CardHeader title`, `GlyphIcon d={ICONS.x}`) are unchanged and stay.
- **Repo-internal.** Neither entry is in the npm package's `publishConfig.exports` or in the
  Workbench page runtime (PRFC-0024 is unchanged).

## Entries

```tsx
import {
  Button,
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  cn,
} from "@prismshadow/penguin-ui/primitives";
import { PlusIcon, SearchIcon, IconGlyph } from "@prismshadow/penguin-ui/icons";
```

| Root entry | `/primitives` and `/icons` |
| --- | --- |
| `<Modal title footer>` | `Dialog` + `DialogContent` + `DialogHeader` + `DialogTitle` + `DialogBody` + `DialogFooter` |
| `<ConfirmModal>` | `AlertDialog` + `AlertDialogContent` + `AlertDialogBody` + `AlertDialogFooter` + `AlertDialogCancel` + `AlertDialogAction` |
| `<Dropdown button>` + `<Menu>` + `<MenuItem>` | `DropdownMenu` + `DropdownMenuTrigger` + `DropdownMenuContent` + `DropdownMenuItem` |
| `<Notice>` / `<NoticeStrip>` | `Alert` + `AlertTitle` + `AlertDescription` / `AlertStrip` |
| `<CardHeader title actions>` | `CardHeader` + `CardTitle` + `CardDescription` + `CardAction` |
| `<Tabs items active onChange>` | `Tabs value onValueChange` + `TabsList` + `TabsTrigger` + `TabsContent` |
| `<TableHead>` + `<TableHeaderCell>` | `TableHeader` + `TableRow` + `TableHead` (the header cell) |
| `<FieldLabel>` | `Label` |
| `<GlyphIcon d={ICONS.plus} />` | `<PlusIcon />`, or `<IconGlyph d={path} />` for a computed path |

`Button` here also takes shadcn/ui's variant names (`default` → `primary`, `outline` →
`secondary`, `destructive` → `danger`), and an unsized `Button` in `DialogFooter` is `sm`.

## Colour aliases

`theme.css` maps shadcn/ui's semantic colour names onto existing tokens, as utilities only
(`bg-card`, `text-muted-foreground`, `border-border`):

| Utility colour | Token |
| --- | --- |
| `background` / `foreground` | `--ui-canvas` / `--ui-fg` |
| `card` / `popover` | `--ui-surface` / `--ui-overlay` |
| `primary` / `primary-foreground` | `--ui-accent` / `--ui-accent-fg` |
| `secondary`, `muted` / `muted-foreground` | `--ui-surface-muted` / `--ui-fg-muted` |
| `destructive` / `destructive-foreground` | `--ui-tone-danger-emphasis` / `--ui-tone-danger-emphasis-fg` |
| `border` / `input` / `ring` | `--ui-line` / `--ui-line-emphasis` / `--ui-accent` |
