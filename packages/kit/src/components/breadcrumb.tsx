import { ChevronRightIcon, MoreHorizontalIcon } from "lucide-react"
import * as React from "react"
import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { textOf } from "../lib/text"
import { cn } from "../lib/utils"
import { useKitStrings } from "./kit-provider"


function Breadcrumb({ className, ...props }: React.ComponentProps<"nav">) {
  const t = useKitStrings()
  return (
    <nav
      aria-label={t.breadcrumb}
      data-slot="breadcrumb"
      className={cn("pk-breadcrumb", className)}
      {...props}
    />
  )
}

function BreadcrumbList({ className, ...props }: React.ComponentProps<"ol">) {
  return (
    <ol
      data-slot="breadcrumb-list"
      className={cn(
        // One row. Each crumb's column grows to its full width while there is room; when there is
        // not, the longest crumbs give up width first and end in an ellipsis (with a title).
        "pk-breadcrumb-list grid min-w-0 auto-cols-[minmax(0,max-content)] grid-flow-col items-center justify-start",
        className
      )}
      {...props}
    />
  )
}

function BreadcrumbItem({ className, ...props }: React.ComponentProps<"li">) {
  return (
    <li
      data-slot="breadcrumb-item"
      className={cn("pk-breadcrumb-item inline-flex min-w-0 items-center", className)}
      {...props}
    />
  )
}

function BreadcrumbLink({
  className,
  render,
  ...props
}: useRender.ComponentProps<"a">) {
  return useRender({
    defaultTagName: "a",
    props: mergeProps<"a">(
      {
        className: cn("pk-breadcrumb-link min-w-0 truncate", className),
        title: textOf(props.children),
      },
      props
    ),
    render,
    state: {
      slot: "breadcrumb-link",
    },
  })
}

function BreadcrumbPage({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="breadcrumb-page"
      role="link"
      aria-disabled="true"
      aria-current="page"
      title={textOf(props.children)}
      className={cn("pk-breadcrumb-page min-w-0 truncate", className)}
      {...props}
    />
  )
}

function BreadcrumbSeparator({
  children,
  className,
  ...props
}: React.ComponentProps<"li">) {
  return (
    <li
      data-slot="breadcrumb-separator"
      role="presentation"
      aria-hidden="true"
      className={cn("pk-breadcrumb-separator shrink-0", className)}
      {...props}
    >
      {children ?? (
        <ChevronRightIcon className="pk-rtl-flip" />
      )}
    </li>
  )
}

function BreadcrumbEllipsis({
  className,
  ...props
}: React.ComponentProps<"span">) {
  const t = useKitStrings()
  return (
    <span
      data-slot="breadcrumb-ellipsis"
      role="presentation"
      aria-hidden="true"
      className={cn(
        "pk-breadcrumb-ellipsis flex shrink-0 items-center justify-center",
        className
      )}
      {...props}
    >
      <MoreHorizontalIcon />
      <span className="sr-only">{t.more}</span>
    </span>
  )
}

export {
  Breadcrumb,
  BreadcrumbList,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbPage,
  BreadcrumbSeparator,
  BreadcrumbEllipsis,
}
