"use client"

import * as React from "react"
import { useRender } from "@base-ui/react/use-render"
import { mergeProps } from "@base-ui/react/merge-props"
import { ArrowUpRightIcon } from "lucide-react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "../lib/utils"

const linkVariants = cva("pk-link", {
  variants: {
    variant: {
      /** Inside running text: underlined at rest, so it is not told apart by colour alone. */
      inline: "pk-link-variant-inline",
      /** On its own in a row or a header: its place says it is a link, so the underline waits for hover. */
      standalone: "pk-link-variant-standalone inline-flex items-center",
    },
    tone: {
      default: "",
      /** The way on from a failure ("Report"), beside the words that name it. */
      destructive: "pk-link-tone-destructive",
    },
  },
  defaultVariants: { variant: "inline", tone: "default" },
})

/**
 * A text link. `variant="inline"` sits in a sentence and is underlined; `variant="standalone"`
 * stands alone ("View releases") and underlines on hover. `external` opens the page in a new tab
 * with `rel="noopener noreferrer"` and draws an arrow after the text, the one sign that a click
 * leaves the app. `tone="destructive"` is for the way on from a failure. Pass `render` for a router link: `<Link render={<RouterLink to="/docs" />}>`.
 */
function Link({
  className,
  variant = "inline",
  tone = "default",
  external = false,
  render,
  children,
  ...props
}: useRender.ComponentProps<"a"> &
  VariantProps<typeof linkVariants> & {
    /** Opens in a new tab, isolated from the app, with an arrow after the text. */
    external?: boolean
  }) {
  return useRender({
    defaultTagName: "a",
    render,
    props: mergeProps<"a">(
      {
        className: cn(linkVariants({ variant, tone }), className),
        ...(external ? { target: "_blank", rel: "noopener noreferrer" } : {}),
        children: (
          <>
            {children}
            {external ? <ArrowUpRightIcon aria-hidden className="pk-link-external-icon" /> : null}
          </>
        ),
      },
      props
    ),
    state: { slot: "link", variant: variant ?? "inline" },
  })
}

export { Link, linkVariants }
