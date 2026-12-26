"use client"

import * as React from "react"

import {
  Field,
  FieldLabel,
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationNext,
  PaginationPageField,
  PaginationPrevious,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@prismshadow/penguin-kit"

import { month } from "../blocks/demo-data"

// Every session this month (demo-data), 25 to a page.
const total = month.sessions

export default function PaginationPageFieldDemo() {
  const [pageSize, setPageSize] = React.useState(25)
  const [page, setPage] = React.useState(3)
  const pageCount = Math.ceil(total / pageSize)
  return (
    <div className="flex w-full flex-wrap items-center justify-between gap-4">
      <Field orientation="horizontal" className="w-fit">
        <FieldLabel htmlFor="page-field-size">Rows per page</FieldLabel>
        <Select
          value={String(pageSize)}
          onValueChange={(value) => {
            const next = Number(value)
            // Keep the first row in view when the page size changes.
            setPage(Math.floor(((page - 1) * pageSize) / next) + 1)
            setPageSize(next)
          }}
        >
          <SelectTrigger className="w-20" id="page-field-size">
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="start">
            <SelectGroup>
              {[10, 25, 50, 100].map((n) => (
                <SelectItem key={n} value={String(n)}>
                  {n}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </Field>
      <Pagination aria-label="Chat list pages" className="mx-0 w-auto">
        <PaginationContent>
          <PaginationItem>
            <PaginationPrevious
              render={<button type="button" />}
              disabled={page <= 1}
              onClick={() => setPage(page - 1)}
            />
          </PaginationItem>
          <PaginationItem>
            <PaginationPageField page={page} pageCount={pageCount} onPageChange={setPage} />
          </PaginationItem>
          <PaginationItem>
            <PaginationNext
              render={<button type="button" />}
              disabled={page >= pageCount}
              onClick={() => setPage(page + 1)}
            />
          </PaginationItem>
        </PaginationContent>
      </Pagination>
    </div>
  )
}
