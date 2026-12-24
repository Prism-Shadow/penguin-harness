# Data Table

Many rows to sort, filter and page through. It is no component of its own: `Table` with a `Button` in the heads that sort, `SearchInput` above and `Pagination` below. A table wider than its place scrolls sideways in its own frame; where a row has one main name and few facts, rows of `Item` read better on a phone.

## A whole example

```tsx
import { useState } from "react"
import { ArrowDownIcon, ArrowUpIcon } from "lucide-react"
import {
  Button,
  Empty,
  EmptyHeader,
  EmptyTitle,
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationNext,
  PaginationPageField,
  PaginationPrevious,
  SearchInput,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@prismshadow/penguin-kit"

type Part = { id: string; name: string; count: number }
const PER_PAGE = 25

export function PartsTable({ parts }: { parts: Part[] }) {
  const [query, setQuery] = useState("")
  const [by, setBy] = useState<"name" | "count">("name")
  const [down, setDown] = useState(false)
  const [page, setPage] = useState(1)

  const found = parts
    .filter((part) => part.name.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => (by === "name" ? a.name.localeCompare(b.name) : a.count - b.count) * (down ? -1 : 1))
  const pages = Math.max(1, Math.ceil(found.length / PER_PAGE))
  // Fewer rows than before: the last page there is, not an empty one.
  const at = Math.min(page, pages)
  const shown = found.slice((at - 1) * PER_PAGE, at * PER_PAGE)

  /** A column's title that sorts: pressed again, it turns the order round. */
  const sorter = (column: typeof by, title: string) => (
    <Button
      variant="ghost"
      size="sm"
      onClick={() => {
        setDown(by === column && !down)
        setBy(column)
        setPage(1)
      }}
    >
      {title}
      {by === column ? down ? <ArrowDownIcon /> : <ArrowUpIcon /> : null}
    </Button>
  )
  const sorted = (column: typeof by) => (by !== column ? undefined : down ? "descending" : "ascending")

  return (
    <div className="flex flex-col gap-4">
      <SearchInput
        placeholder="Search parts"
        value={query}
        onValueChange={(text) => {
          setQuery(text)
          setPage(1)
        }}
      />
      {found.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>{query.trim() ? `No part matches “${query.trim()}”` : "No parts yet"}</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead aria-sort={sorted("name")}>{sorter("name", "Part")}</TableHead>
              <TableHead aria-sort={sorted("count")} className="text-right">
                {sorter("count", "In stock")}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((part) => (
              <TableRow key={part.id}>
                <TableCell>{part.name}</TableCell>
                <TableCell className="text-right tabular-nums">{part.count}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {pages > 1 ? (
        <Pagination aria-label="Pages of parts">
          <PaginationContent>
            <PaginationItem>
              <PaginationPrevious
                render={<button type="button" />}
                disabled={at === 1}
                onClick={() => setPage(at - 1)}
              />
            </PaginationItem>
            <PaginationItem>
              <PaginationPageField page={at} pageCount={pages} onPageChange={setPage} />
            </PaginationItem>
            <PaginationItem>
              <PaginationNext
                render={<button type="button" />}
                disabled={at === pages}
                onClick={() => setPage(at + 1)}
              />
            </PaginationItem>
          </PaginationContent>
        </Pagination>
      ) : null}
    </div>
  )
}
```
