"use client"

import * as React from "react"

import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationNext,
  PaginationPageField,
  PaginationPrevious,
} from "@prismshadow/penguin-kit"

const groups = ["Today", "Yesterday", "This week", "Last week", "This month", "Earlier"]

export default function PaginationCompact() {
  const [page, setPage] = React.useState(1)
  const pageCount = groups.length
  return (
    <div className="flex w-64 flex-col gap-2 rounded-lg border p-2">
      <p className="px-1 text-sm font-medium">{groups[page - 1]}</p>
      <Pagination aria-label="Session groups">
        <PaginationContent>
          <PaginationItem>
            <PaginationPrevious
              text=""
              render={<button type="button" />}
              disabled={page <= 1}
              onClick={() => setPage(page - 1)}
              size="icon"
            />
          </PaginationItem>
          <PaginationItem>
            <PaginationPageField page={page} pageCount={pageCount} onPageChange={setPage} />
          </PaginationItem>
          <PaginationItem>
            <PaginationNext
              text=""
              render={<button type="button" />}
              disabled={page >= pageCount}
              onClick={() => setPage(page + 1)}
              size="icon"
            />
          </PaginationItem>
        </PaginationContent>
      </Pagination>
    </div>
  )
}
