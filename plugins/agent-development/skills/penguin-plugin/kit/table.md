# Table

Rows and columns of data, with an optional caption and footer.

Import from `@prismshadow/penguin-kit`: `Table`, `TableHeader`, `TableBody`, `TableFooter`, `TableHead`, `TableRow`, `TableCell`, `TableRowButton`, `TableCaption`.

## Props

- **Table** `getScrollLabel?: (container: HTMLDivElement) => string`
- **TableBody** `swapKey?: unknown`
- **TableRow** `drop?: "after" | "before"`, `dragBy?: number`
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

Row rules are drawn inside the cells, so a hover or selected fill never breaks the line. A `border-*` class on a `TableRow` doesn’t change the rule. To remove a row’s rule, add `*:shadow-none` to the row.

A `Button` in a `TableHead`, such as a sort control, takes the header’s font size and weight.

## A whole example

```tsx
import { MoreHorizontalIcon } from "lucide-react"

import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@prismshadow/penguin-kit"

const machines = [
  { name: "This machine", status: "Online" },
  { name: "build-box-02", status: "Online" },
  { name: "gpu-runner", status: "Offline" },
]

export function TableActions() {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Machine</TableHead>
          <TableHead>Status</TableHead>
          <TableHead className="text-right">Actions</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {machines.map((machine) => (
          <TableRow key={machine.name}>
            <TableCell className="font-medium">{machine.name}</TableCell>
            <TableCell>{machine.status}</TableCell>
            <TableCell className="text-right">
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={<Button variant="ghost" size="icon" aria-label={`Actions for ${machine.name}`} />}
                >
                  <MoreHorizontalIcon />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem>Rename</DropdownMenuItem>
                  <DropdownMenuItem>View chats</DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem variant="destructive">Remove</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
```
