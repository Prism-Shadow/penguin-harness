import type * as React from "react"
import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { cva, type VariantProps } from "class-variance-authority"
import { textOf, truncateText } from "../lib/text"
import { cn } from "../lib/utils"

const entityCardVariants = cva("pk-entity-card group/entity-card @container/entity-card relative flex min-w-0", {
  variants: {
    orientation: {
      horizontal: "pk-entity-card-orientation-horizontal flex-row items-start",
      vertical: "pk-entity-card-orientation-vertical flex-col",
    },
  },
  defaultVariants: { orientation: "horizontal" },
})

/**
 * One thing's card in a grid: a plugin, a model, an agent, a product. A lead mark, a title, a
 * description, facts and the card's own controls. The card itself is no control: render the
 * title as a link or a button (`render`) and it covers the whole card, while `EntityCardActions`
 * stay pressable above it.
 */
function EntityCard({
  className,
  orientation = "horizontal",
  ...props
}: React.ComponentProps<"article"> & VariantProps<typeof entityCardVariants>) {
  return (
    <article
      data-slot="entity-card"
      data-orientation={orientation}
      className={cn(entityCardVariants({ orientation }), className)}
      {...props}
    />
  )
}

const entityCardMediaVariants = cva("pk-entity-card-media flex shrink-0 items-center justify-center overflow-hidden", {
  variants: {
    variant: {
      icon: "pk-entity-card-media-variant-icon",
      image: "pk-entity-card-media-variant-image",
    },
  },
  defaultVariants: { variant: "icon" },
})

/** The lead: an icon tile, or with `variant="image"` a picture (on top of a vertical card). */
function EntityCardMedia({
  className,
  variant = "icon",
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof entityCardMediaVariants>) {
  return (
    <div
      data-slot="entity-card-media"
      data-variant={variant}
      className={cn(entityCardMediaVariants({ variant }), className)}
      {...props}
    />
  )
}

function EntityCardContent({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div data-slot="entity-card-content" className={cn("pk-entity-card-content flex flex-1 flex-col", className)} {...props} />
  )
}

/**
 * The name, on one line with its full text as a title when cut. Render it as the card's link or
 * button (`render={<a href="…" />}`): it then stretches over the whole card.
 */
function EntityCardTitle({ className, render, children, ...props }: useRender.ComponentProps<"div">) {
  return useRender({
    defaultTagName: "div",
    render,
    props: mergeProps<"div">(
      {
        className: cn(
          "pk-entity-card-title flex min-w-0 max-w-full items-center outline-none",
          render && "pk-entity-card-link after:absolute after:inset-0 after:content-['']",
          className
        ),
        children: truncateText(children, undefined, { titled: props.title == null }),
      },
      props
    ),
    state: { slot: "entity-card-title" },
  })
}

/** Up to two lines; a longer description ends in an ellipsis, with its full text as a title. */
function EntityCardDescription({ className, ...props }: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="entity-card-description"
      title={textOf(props.children)}
      className={cn("pk-entity-card-description line-clamp-2 wrap-break-word", className)}
      {...props}
    />
  )
}

/** A row under the description for facts (`MetaLine`), tags (`Badge`s) or a note. */
function EntityCardFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div data-slot="entity-card-footer" className={cn("pk-entity-card-footer flex min-w-0 flex-wrap items-center", className)} {...props} />
  )
}

/** The card's own controls. They sit above the stretched title, so a press is theirs alone. */
function EntityCardActions({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="entity-card-actions"
      className={cn("pk-entity-card-actions relative z-10 flex shrink-0 flex-wrap items-center", className)}
      {...props}
    />
  )
}

export {
  EntityCard,
  EntityCardMedia,
  EntityCardContent,
  EntityCardTitle,
  EntityCardDescription,
  EntityCardFooter,
  EntityCardActions,
  entityCardVariants,
  entityCardMediaVariants,
}
