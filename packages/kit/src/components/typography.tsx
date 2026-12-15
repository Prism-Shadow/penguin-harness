"use client"

import * as React from "react"
import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "../lib/utils"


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
/**
 * The words of a code span that flows (`data-wrap`), each in its own part so it moves whole and
 * never splits at a hyphen; the spaces between stay text, so a copy reads as typed.
 */
function codeWords(text: string) {
  return text.split(/(\s+)/).map((part, i) =>
    part === "" ? null : /^\s+$/.test(part) ? part : (
      <span key={i} data-code-word="">
        {part}
      </span>
    )
  )
}

/**
 * Code inside a sentence. A token (no space: a name, a path) moves to the next line whole; a span
 * with a space in it (a command) flows with the sentence and breaks at its spaces (`data-wrap`).
 */
function InlineCode({ className, children, ...props }: React.ComponentProps<"code">) {
  const wrap = typeof children === "string" && /\s/.test(children.trim())
  return (
    <code
      data-slot="inline-code"
      data-wrap={wrap || undefined}
      className={cn("pk-inline-code font-mono", !wrap && "wrap-anywhere", className)}
      {...props}
    >
      {wrap ? codeWords(children) : children}
    </code>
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
}
