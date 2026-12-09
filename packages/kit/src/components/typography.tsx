"use client"

import * as React from "react"
import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "../lib/utils"
import { useKitStrings } from "./kit-provider"

import { Button } from "./button"

/**
 * The reading box: shadcn/ui's typography recipes (the classes on the Typography page) applied to
 * plain elements inside it, so text you do not write by hand (rendered Markdown, a CMS body, a
 * README) reads like the page's own. Everything is scoped with `:where()`, so a class on a child
 * still wins.
 */
const typographyVariants = cva(
  "pk-typography min-w-0 wrap-break-word",
  {
    variants: {
      size: {
        default: "pk-typography-size-default",
        sm: "pk-typography-size-sm",
      },
    },
    defaultVariants: {
      size: "default",
    },
  }
)

function Typography({
  className,
  size = "default",
  render,
  ...props
}: useRender.ComponentProps<"div"> & VariantProps<typeof typographyVariants>) {
  return useRender({
    defaultTagName: "div",
    props: mergeProps<"div">(
      { className: cn(typographyVariants({ size }), className) },
      props
    ),
    render,
    state: {
      slot: "typography",
      size,
    },
  })
}

const headingVariants = cva(
  "pk-heading scroll-m-20 font-heading font-semibold text-pretty wrap-break-word",
  {
    variants: {
      level: {
        1: "pk-heading-level-1",
        2: "pk-heading-level-2",
        3: "pk-heading-level-3",
        4: "pk-heading-level-4",
        5: "pk-heading-level-5",
        6: "pk-heading-level-6",
      },
    },
    defaultVariants: {
      level: 2,
    },
  }
)

/**
 * A heading on the type scale for its level: the shadcn/ui h1–h4 recipes. It renders `h<level>`;
 * pass `render` to keep the look on another element (the outline level then comes from
 * `role="heading"` and `aria-level`).
 */
function Heading({
  className,
  level = 2,
  render,
  ...props
}: useRender.ComponentProps<"h2"> & VariantProps<typeof headingVariants>) {
  const lv = level ?? 2
  return useRender({
    defaultTagName: `h${lv}` as "h2",
    props: mergeProps<"h2">(
      {
        className: cn(headingVariants({ level: lv }), className),
        ...(render ? { role: "heading", "aria-level": lv } : {}),
      },
      props
    ),
    render,
    state: {
      slot: "heading",
      level: lv,
    },
  })
}

const textVariants = cva("pk-text wrap-break-word", {
  variants: {
    variant: {
      default: "pk-text-variant-default",
      lead: "pk-text-variant-lead",
      large: "pk-text-variant-large",
      small: "pk-text-variant-small",
      muted: "pk-text-variant-muted",
      caption: "pk-text-variant-caption",
    },
  },
  defaultVariants: {
    variant: "default",
  },
})

/** Body text in one of the shadcn/ui roles: paragraph, lead, large, small, muted, plus caption. */
function Text({
  className,
  variant = "default",
  render,
  ...props
}: useRender.ComponentProps<"p"> & VariantProps<typeof textVariants>) {
  return useRender({
    defaultTagName: "p",
    props: mergeProps<"p">({ className: cn(textVariants({ variant }), className) }, props),
    render,
    state: {
      slot: "text",
      variant,
    },
  })
}

/** A code span in running text: a path, a command, an identifier. */
function InlineCode({ className, ...props }: React.ComponentProps<"code">) {
  return (
    <code
      data-slot="inline-code"
      className={cn("pk-inline-code font-mono wrap-anywhere", className)}
      {...props}
    />
  )
}

/**
 * Text that may run long (a provider's error, a raw message), clamped to a few lines with an
 * Expand action after it, shown only when the text really runs past them. Measured before paint
 * and whenever its box resizes, so the action never arrives a frame late.
 */
function ClampedText({
  className,
  lines = 3,
  children,
  ...props
}: React.ComponentProps<"span"> & {
  /** How many lines show before Expand. */
  lines?: 1 | 2 | 3 | 4 | 5 | 6
}) {
  const t = useKitStrings()
  const ref = React.useRef<HTMLSpanElement>(null)
  const id = React.useId()
  const [open, setOpen] = React.useState(false)
  const [long, setLong] = React.useState(false)

  React.useLayoutEffect(() => {
    const el = ref.current
    if (!el || open) return
    const measure = () => setLong(el.scrollHeight > el.clientHeight + 1)
    measure()
    if (typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [children, lines, open])

  return (
    <span data-slot="clamped-text" data-open={open || undefined} className={cn("pk-clamped-text contents", className)} {...props}>
      <span
        ref={ref}
        id={id}
        data-slot="clamped-text-content"
        className="pk-clamped-text-content block min-w-0 wrap-anywhere"
        style={open ? undefined : { display: "-webkit-box", WebkitBoxOrient: "vertical", WebkitLineClamp: lines, overflow: "hidden" }}
      >
        {children}
      </span>
      {(long || open) && (
        <Button
          data-slot="clamped-text-toggle"
          variant="link"
          size="xs"
          aria-expanded={open}
          aria-controls={id}
          className="pk-clamped-text-toggle"
          onClick={() => setOpen((was) => !was)}
        >
          {open ? t.collapseText : t.expandText}
        </Button>
      )}
    </span>
  )
}

export {
  Typography,
  typographyVariants,
  Heading,
  headingVariants,
  Text,
  textVariants,
  InlineCode,
  ClampedText,
}
