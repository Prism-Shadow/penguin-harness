import * as React from "react"
import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { cva, type VariantProps } from "class-variance-authority"
import { hasChildElement, useAncestorFlag } from "../lib/dom-flag"
import { useScrollFocusable } from "../lib/scroll"
import { ShimmerText, useComposedRefs, useOverflowTitle } from "../lib/text"
import { MotionChildren } from "../lib/motion-children"
import { cn } from "../lib/utils"

import { Button } from "./button"
import { part } from "../lib/part"

const attachmentVariants = cva(
  "pk-attachment group/attachment relative flex max-w-full min-w-0 shrink-0 flex-wrap border bg-card text-card-foreground transition-colors has-[>a,>button]:hover:bg-muted/50 data-[state=idle]:border-dashed",
  {
    variants: {
      size: {
        default: "pk-attachment-size-default",
        sm: "pk-attachment-size-sm",
        xs: "pk-attachment-size-xs",
      },
      orientation: {
        horizontal: "pk-attachment-orientation-horizontal items-center",
        vertical: "pk-attachment-orientation-vertical flex-col",
      },
    },
  }
)

function Attachment({
  className,
  state = "done",
  size = "default",
  orientation = "horizontal",
  children,
  ...props
}: React.ComponentProps<"div"> &
  VariantProps<typeof attachmentVariants> & {
    state?: "idle" | "uploading" | "processing" | "error" | "done"
  }) {
  const hasImageMedia = hasChildElement(
    children,
    (el) => el.type === AttachmentMedia && el.props.variant === "image",
    true,
  )
  return (
    <div
      data-slot="attachment"
      data-state={state}
      data-size={size}
      data-orientation={orientation}
      data-has-image-media={hasImageMedia ? "" : undefined}
      className={cn(attachmentVariants({ size, orientation }), className)}
      {...props}
    >
      {children}
    </div>
  )
}

const attachmentMediaVariants = cva(
  "pk-attachment-media relative flex aspect-square shrink-0 items-center justify-center overflow-hidden group-data-[state=error]/attachment:bg-destructive/10 group-data-[state=error]/attachment:text-destructive [&_svg]:pointer-events-none",
  {
    variants: {
      variant: {
        icon: "pk-attachment-media-variant-icon",
        image:
          "pk-attachment-media-variant-image [&>img]:aspect-square [&>img]:w-full [&>img]:object-cover",
      },
    },
    defaultVariants: {
      variant: "icon",
    },
  }
)

function AttachmentMedia({
  className,
  variant = "icon",
  ref,
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof attachmentMediaVariants>) {
  const localRef = React.useRef<HTMLDivElement>(null)
  const composedRef = useComposedRefs(localRef, ref)
  useAncestorFlag(localRef, '[data-slot="attachment"]', "data-has-image-media", variant === "image")
  return (
    <div
      ref={composedRef}
      data-slot="attachment-media"
      data-variant={variant}
      className={cn(attachmentMediaVariants({ variant }), className)}
      {...props}
    />
  )
}

const AttachmentContent = part("div", "pk-attachment-content", "max-w-full min-w-0 flex-1")

function AttachmentTitle({
  className,
  ref,
  children,
  ...props
}: React.ComponentProps<"span">) {
  const titleRef = useOverflowTitle<HTMLSpanElement>({ title: props.title })
  const composedRef = useComposedRefs(titleRef, ref)
  return (
    <span
      ref={composedRef}
      data-slot="attachment-title"
      className={cn(
        "pk-attachment-title block max-w-full min-w-0 truncate group-[:is([data-state=processing],[data-state=uploading])]/attachment:shimmer",
        className
      )}
      {...props}
    >
      <ShimmerText>{children}</ShimmerText>
    </span>
  )
}

function AttachmentDescription({
  className,
  ref,
  ...props
}: React.ComponentProps<"span">) {
  const titleRef = useOverflowTitle<HTMLSpanElement>({ title: props.title })
  const composedRef = useComposedRefs(titleRef, ref)
  return (
    <span
      ref={composedRef}
      data-slot="attachment-description"
      className={cn(
        "pk-attachment-description block min-w-0 truncate text-muted-foreground group-data-[state=error]/attachment:text-destructive",
        "max-w-full",
        className
      )}
      {...props}
    />
  )
}

/**
 * How far a picture's upload is, over the picture itself, whose card has no line of words. Without
 * `value` it draws nothing and only says `label`, as while the picture is made ready.
 */
function AttachmentProgress({
  className,
  value,
  label,
  ...props
}: React.ComponentProps<"span"> & {
  /** Per cent, 0 to 100. */
  value?: number
  /** What a screen reader hears: "Uploading, 40%". */
  label: string
}) {
  return (
    <span
      data-slot="attachment-progress"
      role="status"
      className={cn(
        "absolute inset-0 grid place-content-center rounded-[inherit] font-medium tabular-nums",
        value !== undefined && "bg-background/70",
        className
      )}
      {...props}
    >
      <span aria-hidden="true">{value !== undefined && `${Math.round(value)}%`}</span>
      <span className="sr-only">{label}</span>
    </span>
  )
}

const AttachmentActions = part("div", "pk-attachment-actions", "flex shrink-0 items-center")

function AttachmentAction({
  className,
  variant,
  size = "icon-xs",
  corner = false,
  ...props
}: React.ComponentProps<typeof Button> & {
  /** A small round button on the card's top end corner, so it covers neither the picture nor the name. */
  corner?: boolean
}) {
  return (
    <Button
      data-slot="attachment-action"
      data-corner={corner || undefined}
      variant={variant ?? (corner ? "outline" : "ghost")}
      size={size}
      className={cn("pk-attachment-action", className)}
      {...props}
    />
  )
}

function AttachmentTrigger({
  className,
  render,
  type,
  ...props
}: useRender.ComponentProps<"button">) {
  return useRender({
    defaultTagName: "button",
    props: mergeProps<"button">(
      {
        type: render ? type : (type ?? "button"),
        className: cn(
          "pk-attachment-trigger absolute inset-0 z-10 outline-none",
          className
        ),
      },
      props
    ),
    render,
    state: {
      slot: "attachment-trigger",
    },
  })
}

/**
 * A row of attachments that scrolls sideways. An attachment removed from it fades out while the
 * others close the gap, and one added fades in (DESIGN.md §Motion): give each a stable `key`.
 */
function AttachmentGroup({
  className,
  ref,
  children,
  showNewest = false,
  ...props
}: React.ComponentProps<"div"> & {
  /** For a row being filled: what is added at its end comes into view. */
  showNewest?: boolean
}) {
  // A row that scrolls sideways is a tab stop while it overflows.
  const scrollRef = useScrollFocusable<HTMLDivElement>(props.tabIndex)
  const count = React.Children.count(children)
  const shown = React.useRef(0)
  React.useLayoutEffect(() => {
    const row = scrollRef.current
    const more = count > shown.current
    shown.current = count
    if (!showNewest || !more || !row) return
    row.scrollLeft = getComputedStyle(row).direction === "rtl" ? -row.scrollWidth : row.scrollWidth
  }, [count, showNewest, scrollRef])
  const composedRef = useComposedRefs(scrollRef, ref)
  return (
    <div
      ref={composedRef}
      data-slot="attachment-group"
      className={cn(
        "pk-attachment-group relative flex min-w-0 rounded-md outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-ring scroll-fade-x snap-x snap-mandatory scrollbar-none overflow-x-auto overscroll-x-contain [&>[data-slot=attachment]]:flex-none [&>[data-slot=attachment]]:snap-start",
        className
      )}
      {...props}
    >
      <MotionChildren itemClassName="flex-none snap-start">{children}</MotionChildren>
    </div>
  )
}

export {
  Attachment,
  AttachmentGroup,
  AttachmentMedia,
  AttachmentContent,
  AttachmentProgress,
  AttachmentTitle,
  AttachmentDescription,
  AttachmentActions,
  AttachmentAction,
  AttachmentTrigger,
  attachmentVariants,
  attachmentMediaVariants,
}
