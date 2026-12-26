# Table

Rows and columns of data, with an optional caption and footer.

Import from `@prismshadow/penguin-kit`: `Table`, `TableHeader`, `TableBody`, `TableFooter`, `TableHead`, `TableGroupHead`, `TableRow`, `TableCell`, `TableRowButton`, `TableCaption`.

## Props

- **Table** `size?: "default" | "lg"`, `getScrollLabel?: (container: HTMLDivElement) => string`
- **TableBody** `swapKey?: unknown`
- **TableRow** `drop?: "after" | "before"`, `dragBy?: number`, `joined?: boolean`
- **TableCell** `wrap?: boolean`

## Usage

```tsx
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@prismshadow/penguin-kit"
```

```tsx
<Table>
  <TableCaption>Recent chats</TableCaption>
  <TableHeader>
    <TableRow>
      <TableHead>Session</TableHead>
      <TableHead>Model</TableHead>
      <TableHead>Status</TableHead>
      <TableHead className="text-right">Cost</TableHead>
    </TableRow>
  </TableHeader>
  <TableBody>
    <TableRow>
      <TableCell className="font-medium">Migrate settings forms to Field</TableCell>
      <TableCell>Claude Opus 5.5</TableCell>
      <TableCell>Running</TableCell>
      <TableCell className="text-right">$3.71</TableCell>
    </TableRow>
  </TableBody>
</Table>
```

## Composition

Use the following composition to build a `Table`:

```text
Table
├── TableCaption
├── TableHeader
│   └── TableRow
│       ├── TableHead
│       ├── TableHead
│       ├── TableHead
│       └── TableHead
├── TableBody
│   ├── TableRow
│   │   ├── TableCell
│   │   ├── TableCell
│   │   ├── TableCell
│   │   └── TableCell
│   └── TableRow
│       ├── TableCell
│       ├── TableCell
│       ├── TableCell
│       └── TableCell
└── TableFooter
```

Row rules are drawn inside the cells, so a hover or selected fill never breaks the line. A `border-*` class on a `TableRow` doesn’t change the rule. When the next row belongs to a row, such as a warning about it, set `joined` on it: no rule stands between the two.

A `Button` in a `TableHead`, such as a sort control, takes the header’s font size and weight.

## A whole example

```tsx
import {
  Modalities,
  Table,
  TableBody,
  TableCell,
  TableGroupHead,
  TableHead,
  TableHeader,
  TableRow,
  TableRowButton,
  type Modality,
} from "@prismshadow/penguin-kit"

type Model = { name: string; reads: Modality[]; price: string }

const chat: Model[] = [
  { name: "Gemini 4 Neon", reads: ["image", "video", "audio"], price: "$3 / $15" },
  { name: "Claude Opus 5.5", reads: ["image"], price: "$5 / $25" },
]
const images: Model[] = [{ name: "Seedream 5.5", reads: ["image"], price: "$0 / $40" }]

function Rows({ models }: { models: Model[] }) {
  return models.map((model) => (
    <TableRow key={model.name}>
      <TableCell wrap className="font-medium">
        <TableRowButton>{model.name}</TableRowButton>
      </TableCell>
      <TableCell>
        <Modalities kinds={model.reads} className="relative" />
      </TableCell>
      <TableCell className="text-end tabular-nums">{model.price}</TableCell>
    </TableRow>
  ))
}

export function TableGroups() {
  return (
    <Table size="lg" className="max-w-xl">
      <TableHeader>
        <TableRow>
          <TableGroupHead>Chat</TableGroupHead>
          <TableHead>Also reads</TableHead>
          <TableHead className="text-end">Input / output per 1M Tokens</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        <Rows models={chat} />
      </TableBody>
      <TableBody>
        <TableRow>
          <TableGroupHead colSpan={3}>Image generation</TableGroupHead>
        </TableRow>
        <Rows models={images} />
      </TableBody>
    </Table>
  )
}
```
