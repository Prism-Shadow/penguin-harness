import { Link, useSearchParams } from "react-router"

import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from "@prismshadow/penguin-kit"

const pageCount = 3

export function PaginationRouter() {
  const [params] = useSearchParams()
  const page = Math.min(Math.max(Number(params.get("page")) || 1, 1), pageCount)
  // Keep the page's other search params; only `page` changes.
  const to = (n: number) => {
    const next = new URLSearchParams(params)
    next.set("page", String(n))
    return { search: next.toString() }
  }
  return (
    <Pagination aria-label="Router pagination">
      <PaginationContent>
        <PaginationItem>
          <PaginationPrevious render={<Link to={to(Math.max(page - 1, 1))} />} />
        </PaginationItem>
        {Array.from({ length: pageCount }, (_, i) => i + 1).map((n) => (
          <PaginationItem key={n}>
            <PaginationLink render={<Link to={to(n)} />} isActive={n === page}>
              {n}
            </PaginationLink>
          </PaginationItem>
        ))}
        <PaginationItem>
          <PaginationNext render={<Link to={to(Math.min(page + 1, pageCount))} />} />
        </PaginationItem>
      </PaginationContent>
    </Pagination>
  )
}
