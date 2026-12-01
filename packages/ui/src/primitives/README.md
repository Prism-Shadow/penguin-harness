# `@prismshadow/penguin-ui/primitives` & `@prismshadow/penguin-ui/icons`

Standardized, LLM-familiar UI primitives and named icon components built on PenguinHarness's `--ui-*` token contract.

## Design Goals

1. **Familiar `shadcn/ui` Compound Component API**: Components compose via explicit slots (`Dialog` / `DialogContent` / `DialogHeader` / `DialogTitle` / `DialogBody` / `DialogFooter`, `AlertDialog*`, `DropdownMenu*`, `Card*`, `Alert*`, `Tabs*`, `Table*`, `Button`, `Badge`, `Label`, `Separator`) and `cn()` class merging, matching the idioms coding models write zero-shot.
2. **Zero Visual Drift**: Every primitive delegates to the exact token classes, theme hooks (`ui-frame`, `ui-glass`, `ui-scrim`, `ui-edge`, `ui-underline-nav`), escape-layer stack, focus trap, and portal positioning of `@prismshadow/penguin-ui`. Switching call sites between the legacy prop dialect and `/primitives` changes zero pixels across all four built-in themes (`modern`, `github`, `geek`, `doodle`).
3. **Lean Workbench Surface**: Importing `@prismshadow/penguin-ui/primitives` and `@prismshadow/penguin-ui/icons` inside an Agent Workbench loads a focused ~30-component declaration surface without pulling host-specific domain views (`MachineCard`, `WorkspaceFileEditor`, `ChannelBubble`, etc.).
4. **Non-Destructive Coexistence**: Legacy exports on the root `@prismshadow/penguin-ui` barrel remain intact until all external consumers and future visual redesign waves complete.

## Entry Points

```tsx
import {
  Alert,
  AlertDescription,
  AlertDialog,
  AlertDialogAction,
  AlertDialogBody,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  AlertTitle,
  Badge,
  Button,
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  Checkbox,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  Field,
  FieldError,
  FieldHint,
  Fold,
  HelpFold,
  IconButton,
  InfoPopover,
  Input,
  Label,
  PasswordInput,
  Pill,
  SearchInput,
  Segmented,
  Select,
  Separator,
  Skeleton,
  Spinner,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  Tooltip,
  cn,
} from "@prismshadow/penguin-ui/primitives";

import { PlusIcon, SearchIcon, SettingsIcon, Trash2Icon } from "@prismshadow/penguin-ui/icons";
```

## Semantic Token Aliases (`theme.css`)

Alongside `--ui-*` tokens, `theme.css` bridges standard semantic CSS variables and Tailwind utilities directly to the active theme pack:

| Standard Token / Utility | Mapped Penguin Token |
| --- | --- |
| `--background` / `bg-background` | `var(--ui-canvas)` |
| `--foreground` / `text-foreground` | `var(--ui-fg)` |
| `--card` / `bg-card` | `var(--ui-surface)` |
| `--popover` / `bg-popover` | `var(--ui-overlay)` |
| `--primary` / `bg-primary` / `text-primary-foreground` | `var(--ui-accent)` / `var(--ui-accent-fg)` |
| `--secondary` / `bg-secondary` | `var(--ui-surface-muted)` |
| `--muted` / `bg-muted` / `text-muted-foreground` | `var(--ui-surface-muted)` / `var(--ui-fg-muted)` |
| `--destructive` / `bg-destructive` | `var(--ui-tone-danger-emphasis)` |
| `--border` / `border-border` | `var(--ui-line)` |
| `--input` / `border-input` | `var(--ui-line-emphasis)` |
