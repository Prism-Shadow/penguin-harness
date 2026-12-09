import { ChevronLeftIcon, ChevronRightIcon, MoreHorizontalIcon } from "lucide-react"
import * as React from "react"
import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { cn } from "../lib/utils"
import { useKitLocale, useKitStrings } from "./kit-provider"

import { Button, buttonVariants } from "./button"
import { Input } from "./input"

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
  /**
   * Turns the step off, as at either end of the pages. Reaches the element as `disabled` (render a
   * `<button>` for pages held in state) and as `aria-disabled` plus `data-disabled` on a link.
   */
  disabled?: boolean
} & Pick<React.ComponentProps<typeof Button>, "size"> &
  useRender.ComponentProps<"a">

/**
 * A page link, styled as a button but rendered as a link (no `role="button"`). `render` swaps the
 * `<a>` for a router link, as Base UI parts do: `render={<Link to="?page=2" />}`.
 */
function PaginationLink({
  className,
  isActive,
  disabled,
  size = "icon",
  render,
  ...props
}: PaginationLinkProps) {
  const ownProps = {
    "aria-current": isActive ? ("page" as const) : undefined,
    "aria-disabled": disabled || undefined,
    "data-disabled": disabled || undefined,
    disabled,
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
      {text === "" ? null : (
        <span className="pk-pagination-previous-text hidden sm:block">
          {text ?? t.previous}
        </span>
      )}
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
      {text === "" ? null : (
        <span className="pk-pagination-next-text hidden sm:block">{text ?? t.next}</span>
      )}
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

/** The page typed, 1-based and inside the range, or `null` when the text is not a whole number. */
function typedPage(text: string, pageCount: number): number | null {
  const digits = text.normalize("NFKC").trim()
  if (!/^\d+$/.test(digits)) return null
  return Math.min(Math.max(Number(digits), 1), pageCount)
}

/**
 * The current page as a number the reader can type over: focus selects it, Enter goes to the page
 * typed (a number past either end lands on that end; text that is not a whole number is ignored),
 * Escape or leaving the field puts the current page back. Full-width digits from an IME count, and
 * nothing is decided while a composition is open. The total follows it ("/ 12"), and the field
 * is as wide as the last page's digits, so paging never moves the row.
 */
function PaginationPageField({
  className,
  page,
  pageCount,
  onPageChange,
  disabled,
  "aria-label": ariaLabel,
  ...props
}: Omit<React.ComponentProps<"input">, "value" | "defaultValue" | "onChange" | "type"> & {
  /** The current page, 1-based. */
  page: number
  pageCount: number
  /** Called with the page typed, 1-based and inside the range, when it differs from `page`. */
  onPageChange: (page: number) => void
}) {
  const t = useKitStrings()
  const totalId = React.useId()
  const [draft, setDraft] = React.useState<string | null>(null)
  const digits = String(pageCount).length
  const locale = useKitLocale()
  const total = new Intl.NumberFormat(locale === "zh" ? "zh-CN" : "en").format(pageCount)
  return (
    <span
      data-slot="pagination-page-field"
      className={cn("pk-pagination-page-field flex items-center", className)}
    >
      <Input
        type="text"
        inputMode="numeric"
        enterKeyHint="go"
        autoComplete="off"
        spellCheck={false}
        disabled={disabled}
        aria-label={ariaLabel ?? t.goToPage}
        aria-describedby={totalId}
        value={draft ?? String(page)}
        style={{ width: `calc(${digits}ch + 1.5rem)` }}
        className="pk-pagination-page-field-input"
        onFocus={(event) => event.currentTarget.select()}
        onBlur={() => setDraft(null)}
        onChange={(event) => setDraft(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return
          if (event.key === "Enter") {
            event.preventDefault()
            const target = draft === null ? null : typedPage(draft, pageCount)
            setDraft(null)
            event.currentTarget.select()
            if (target !== null && target !== page) onPageChange(target)
          } else if (event.key === "Escape" && draft !== null) {
            event.preventDefault()
            event.stopPropagation()
            setDraft(null)
          }
        }}
        {...props}
      />
      <span id={totalId} className="pk-pagination-page-field-total">
        <span aria-hidden>/ {total}</span>
        <span className="sr-only">{t.ofPages.replace("{count}", total)}</span>
      </span>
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
  PaginationPageField,
  PaginationPrevious,
}
