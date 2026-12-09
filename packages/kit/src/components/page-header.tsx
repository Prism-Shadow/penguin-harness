import * as React from "react"
import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { cn } from "../lib/utils"

/**
 * The head of a page: its title (the page's one `h1`), a line under it, the page's own actions at
 * the end, and, for a page about one thing (an agent, a model, a plugin), that thing's mark before
 * the title. The actions wrap under the title on a narrow screen and take the line there, so a
 * search box among them can grow into it. `size="sm"` is the same anatomy one step down, for the
 * head of a dialog or a panel about one thing; give its title `render={<h2 />}`.
 */
function PageHeader({
  className,
  size = "default",
  ...props
}: React.ComponentProps<"header"> & { size?: "default" | "sm" }) {
  return (
    <header
      data-slot="page-header"
      data-size={size}
      className={cn(
        "pk-page-header group/page-header flex min-w-0 flex-wrap items-center",
        className
      )}
      {...props}
    />
  )
}

/** The mark of the one thing the page is about: an Avatar, a logo, an icon tile. */
function PageHeaderMedia({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="page-header-media"
      className={cn("pk-page-header-media flex shrink-0 items-center self-start", className)}
      {...props}
    />
  )
}

/** The title and the line under it. */
function PageHeaderContent({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="page-header-content"
      className={cn("pk-page-header-content flex min-w-0 flex-1 basis-60 flex-col", className)}
      {...props}
    />
  )
}

/**
 * The page's name, an `h1` by default (`render={<h2 />}` in a dialog). Facts that sit on the
 * name's line (a Badge, a version, a "?" popover) go inside it, after the text.
 */
function PageHeaderTitle({ className, render, ...props }: useRender.ComponentProps<"h1">) {
  return useRender({
    defaultTagName: "h1",
    props: mergeProps<"h1">(
      {
        className: cn(
          "pk-page-header-title pk-font-heading flex min-w-0 flex-wrap items-center",
          className
        ),
      },
      props
    ),
    render,
    state: { slot: "page-header-title" },
  })
}

/** One line under the title: what the page holds, or the entity's id. */
function PageHeaderDescription({ className, ...props }: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="page-header-description"
      className={cn("pk-page-header-description", className)}
      {...props}
    />
  )
}

/** The page's own controls (search, filters, create), at the end of the title row. */
function PageHeaderActions({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="page-header-actions"
      className={cn(
        "pk-page-header-actions flex max-w-full min-w-0 grow flex-wrap items-center justify-end sm:grow-0",
        className
      )}
      {...props}
    />
  )
}

export {
  PageHeader,
  PageHeaderMedia,
  PageHeaderContent,
  PageHeaderTitle,
  PageHeaderDescription,
  PageHeaderActions,
}
