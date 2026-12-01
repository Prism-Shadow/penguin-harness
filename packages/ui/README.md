# @prismshadow/penguin-ui

The React components, design tokens and four themes of the
[PenguinHarness](https://github.com/Prism-Shadow/penguin-harness) Web App, published as ES modules
with a precompiled stylesheet.

**0.x, versioned with PenguinHarness, no semver promise.** Each PenguinHarness release publishes
this package at the release's own version. Any release may change a component's props, a class it
renders or a token's value.

## Install

```sh
npm install @prismshadow/penguin-ui react react-dom
```

React 19 (`react` and `react-dom` `^19.1.0`) is a peer dependency. The package is ESM only and is
meant for a bundler (Vite, webpack, esbuild and so on). Types ship with it.

## Primitives and icons

New UI code imports compound primitives from `@prismshadow/penguin-ui/primitives` and named line
icons from `@prismshadow/penguin-ui/icons`:

```tsx
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Input,
  Label,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  cn,
} from "@prismshadow/penguin-ui/primitives";
import { PlusIcon, SearchIcon, SettingsIcon } from "@prismshadow/penguin-ui/icons";
```

Every primitive delegates to the same `--ui-*` token classes, theme hooks (`ui-frame`, `ui-glass`,
`ui-scrim`, `ui-edge`), Esc-layer stack and portal positioning as the root `@prismshadow/penguin-ui`
entry, which remains available for domain widgets and existing callers:

- `@prismshadow/penguin-ui/primitives`: compound `Dialog*`, `AlertDialog*`, `DropdownMenu*`,
  `Card*`, `Alert*` / `AlertStrip`, `Tabs*`, `Table*` (`Table`, `TableHeader`, `TableRow`,
  `TableHead`, `TableBody`, `TableCell`), `Button`, `IconButton`, `Badge`, `Pill`, `Label`,
  `Separator`, `Field`, `Input`, `Textarea`, `PasswordInput`, `SearchInput`, `Select`,
  `OptionMenu`, `Checkbox`, `RadioGroup`, `Switch`, `Segmented`, `Slider`, `DateField`,
  `TimeField`, `DateTimeField`, `DateRangeField`, `Fold`, `HelpFold`, `InfoPopover`, `Tooltip`,
  `Drawer`, `Sheet`, `EmptyState`, `Skeleton`, `Spinner`, `Waiting`, `ProgressBar`, `KeyValue`,
  and `cn()`.
- `@prismshadow/penguin-ui/icons`: 156 unique glyphs exposed as typed `*Icon` components
  (`PlusIcon`, `SearchIcon`, `Trash2Icon`, …) plus `IconGlyph` and `ICON_SIZE` / `ICON_GAP`.

## Chat Markdown

The Markdown dialect PenguinHarness reads an Agent's reply in, as one
[remark](https://github.com/remarkjs/remark) plugin. The Web App's transcript and the chat
channels a reply is relayed to (Telegram, Feishu, QQ, WeChat) both register it, so the two
link and bold the same characters.

The dialect is CommonMark plus GFM's tables, task lists, footnotes and strikethrough, with two
changes, both made while parsing:

- A bare URL is made of the ASCII characters RFC 3986 allows. CJK text, full-width
  punctuation, emoji and whitespace end it, and GFM's trailing-punctuation rule applies at that
  end, so in `**http://localhost:7367/**，见下文` the link ends at `/` and the bold closes.
- Emphasis follows the CJK-friendly flanking rule
  ([`micromark-extension-cjk-friendly`](https://github.com/tats-u/markdown-cjk-friendly)), so
  `**粗体（注）**后面` is bold, and a run of two or more `*` right after `. , : ; ! ? ) ] }` may
  close whatever follows, so `**Confirmed.**Next` is bold too.

```ts
import { remarkChatMarkdown } from "@prismshadow/penguin-ui/chat-markdown";
import remarkParse from "remark-parse";
import { unified } from "unified";

const tree = unified().use(remarkParse).use(remarkChatMarkdown).parse(reply);
```

It takes the place of `remark-gfm`; a host adds its own passes after it.

## Styles

Import the stylesheet once, before your own:

```ts
import "@prismshadow/penguin-ui/styles.css";
```

It is already compiled, so your project needs no Tailwind. It holds:

- Tailwind's base reset (preflight). It applies to the whole page, not only to the components.
- The `--ui-*` design tokens of the four themes, plus semantic variable aliases (`--background`,
  `--foreground`, `--card`, `--popover`, `--primary`, `--secondary`, `--muted`, `--destructive`,
  `--border`, `--input`, `--ring`).
- Every utility class the components use, and only those. Style your own markup with your own CSS
  that reads the `--ui-*` custom properties, for example `color: var(--ui-fg-muted)`.
- The components' own CSS, and KaTeX's styles with its woff2 fonts for math in Markdown.

### Filled edges

A flush `<Card padding="none">` keeps row hover colours, images and header fills within its
rounded border. On a custom frame, put `data-clip-surface=""` on the element that owns the
border when all of its content belongs inside that shape. This uses `overflow: hidden` to
preserve the flush card’s block formatting and scroll-container behaviour. A sticky descendant
will use that box as its nearest scrollport. When a header should stick to the page or an
outer list, put the marker on a separate paint layer beside the sticky content and leave
scrolling to the existing scrollport.

For a frame with an overhanging handle or focus ring, keep the frame open and give its
decorative overlay `border-radius: inherit`. An overlay with painted children can carry
`data-clip-surface=""` itself. `DropOverlay` does both when placed directly inside the drop
target.

## Theme and dark mode

Set the theme on the root element. Every theme is a pack over Frost, the base: Frost's values
apply to any root, and its look (the frosted menus, the lineless activity rows, the banded
settings rows) applies where `data-theme-base="modern"` says the pack builds on it.
`applyThemeAttributes` (`@prismshadow/penguin-ui/boot`) writes both attributes from the id.

| On `<html>` | Values | When absent |
| --- | --- | --- |
| `data-theme` | `modern` (Frost), `geek` (Console), `github` (Primer), `doodle` (Doodle) | Frost's values |
| `data-theme-base` | `modern` with Frost and any pack built on it (`BUILTIN_PACKS`, `base`) | none of Frost's recipes |
| `class` | `dark` for dark mode | light mode |
| `data-accent` | an accent preset the active theme lists (`ACCENT_PRESETS`) | the theme's own accent |

```html
<html data-theme="modern" data-theme-base="modern" class="dark"></html>
```

## Fonts (optional)

```ts
import "@prismshadow/penguin-ui/fonts.css";
```

This declares the typefaces the themes name: JetBrains Mono, IBM Plex Sans, IBM Plex Sans Condensed,
Mona Sans, Noto Sans SC and MiSans. A browser downloads a font file only when text on the page uses
it. Without `fonts.css`, the themes fall back to the platform's fonts.

The font files and their licence texts are in `dist/fonts/` and `dist/fonts/LICENSES/`. Every face
but MiSans is under the SIL Open Font License 1.1. MiSans is under Xiaomi's MiSans Font
Intellectual Property License Agreement; read it before you ship MiSans in a product of your own.

## Text the components show

A few components show words of their own, such as "Loading" or "Copy". They are English by
default. To change them, mount `UiStringsProvider` once around your tree:

```tsx
import { DEFAULT_UI_STRINGS, UiStringsProvider } from "@prismshadow/penguin-ui";

<UiStringsProvider strings={{ ...DEFAULT_UI_STRINGS, loading: "Chargement…" }}>
  <App />
</UiStringsProvider>;
```

## Code highlighting

`CodeBlock` and Markdown code show plain text until you give them a highlighter. The Shiki-based
one is on its own subpath, so it can run in a Web Worker and stays out of your main bundle:

```tsx
import { CodeHighlighterProvider } from "@prismshadow/penguin-ui";
import { highlight } from "@prismshadow/penguin-ui/highlighter";

<CodeHighlighterProvider highlight={highlight}>
  <App />
</CodeHighlighterProvider>;
```

## Licence

Apache-2.0. The package bundles KaTeX's stylesheet and fonts (MIT) and icon outlines from Lucide
(ISC) and Octicons (MIT); their licence texts are in `dist/assets/LICENSES/`.

## A2UI in a reply

`Prose` draws A2UI fences inside Markdown. For a standalone block, import
`A2uiBlock` from `@prismshadow/penguin-ui/a2ui` and pass its JSON as `source`.
Both paths use the same renderer registry and `A2uiActionsProvider` for filling the
composer. Forms and choices are read-only until the host supplies those actions.
