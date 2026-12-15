import type * as React from "react"
import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { useOverflowTitle, useComposedRefs } from "../lib/text"
import { cn } from "../lib/utils"

/**
 * A thing's short facts on one line: a version, a status, a count. A hairline rule separates the
 * items (not a middle dot, DESIGN.md §Things that are wrong here). The line never wraps, which
 * would strand a rule at a line end: every item keeps its width except the last, which takes what
 * is left and ends in an ellipsis, with its full text as a title.
 */
function MetaLine({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="meta-line"
      className={cn("pk-meta-line flex min-w-0 items-center overflow-hidden whitespace-nowrap", className)}
      {...props}
    />
  )
}

function MetaLineItem({
  className,
  render,
  ref,
  title,
  ...props
}: useRender.ComponentProps<"span">) {
  const overflowRef = useOverflowTitle<HTMLSpanElement>({ title, deep: true })
  const composedRef = useComposedRefs(ref, overflowRef)
  return useRender({
    defaultTagName: "span",
    ref: composedRef,
    props: mergeProps<"span">(
      {
        className: cn(
          // Display and shrink live in the recipe, so a container (an EntityCard footer) can
          // change them for its items.
          "pk-meta-line-item",
          className
        ),
        title,
      },
      props
    ),
    render,
    state: { slot: "meta-line-item" },
  })
}

export { MetaLine, MetaLineItem }
