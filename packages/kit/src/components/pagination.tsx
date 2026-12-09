import { ChevronLeftIcon, ChevronRightIcon, MoreHorizontalIcon } from "lucide-react"
import * as React from "react"
import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { cn } from "../lib/utils"
import { useKitStrings } from "./kit-provider"

import { Button, buttonVariants } from "./button"

function Pagination({ className, ...props }: React.ComponentProps<"nav">) {
  const t = useKitStrings()
  return (
    <nav
      role="navigation"
      aria-label={t.pagination}
      data-slot="pagination"
      className={cn(
        "pk-pagination mx-auto flex w-full justify-center",
        className
      )}
      {...props}
    />
  )
}

function PaginationContent({
  className,
  ...props
}: React.ComponentProps<"ul">) {
  return (
    <ul
      data-slot="pagination-content"
      className={cn("pk-pagination-content flex items-center", className)}
      {...props}
    />
  )
}

function PaginationItem({ ...props }: React.ComponentProps<"li">) {
  return <li data-slot="pagination-item" {...props} />
}

type PaginationLinkProps = {
  isActive?: boolean
} & Pick<React.ComponentProps<typeof Button>, "size"> &
  useRender.ComponentProps<"a">

/**
 * A page link, styled as a button but rendered as a link (no `role="button"`). `render` swaps the
 * `<a>` for a router link, as Base UI parts do: `render={<Link to="?page=2" />}`.
 */
function PaginationLink({
  className,
  isActive,
  size = "icon",
  render,
  ...props
}: PaginationLinkProps) {
  const ownProps = {
    "aria-current": isActive ? ("page" as const) : undefined,
    "data-active": isActive,
    className: cn(
      buttonVariants({ variant: isActive ? "outline" : "ghost", size }),
      "pk-pagination-link",
      className
    ),
  }
  return useRender({
    defaultTagName: "a",
    render,
    props: mergeProps<"a">(ownProps, props),
    state: {
      slot: "pagination-link",
    },
  })
}

function PaginationPrevious({
  className,
  text,
  ...props
}: React.ComponentProps<typeof PaginationLink> & { text?: string }) {
  const t = useKitStrings()
  return (
    <PaginationLink
      aria-label={t.goToPreviousPage}
      size="default"
      className={cn("pk-pagination-previous", className)}
      {...props}
    >
      <ChevronLeftIcon data-icon="inline-start" className="pk-rtl-flip" />
      <span className="pk-pagination-previous-text hidden sm:block">
        {text ?? t.previous}
      </span>
    </PaginationLink>
  )
}

function PaginationNext({
  className,
  text,
  ...props
}: React.ComponentProps<typeof PaginationLink> & { text?: string }) {
  const t = useKitStrings()
  return (
    <PaginationLink
      aria-label={t.goToNextPage}
      size="default"
      className={cn("pk-pagination-next", className)}
      {...props}
    >
      <span className="pk-pagination-next-text hidden sm:block">{text ?? t.next}</span>
      <ChevronRightIcon data-icon="inline-end" className="pk-rtl-flip" />
    </PaginationLink>
  )
}

function PaginationEllipsis({
  className,
  ...props
}: React.ComponentProps<"span">) {
  const t = useKitStrings()
  return (
    <span
      aria-hidden
      data-slot="pagination-ellipsis"
      className={cn(
        "pk-pagination-ellipsis flex items-center justify-center",
        className
      )}
      {...props}
    >
      <MoreHorizontalIcon />
      <span className="sr-only">{t.morePages}</span>
    </span>
  )
}

export {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
}
