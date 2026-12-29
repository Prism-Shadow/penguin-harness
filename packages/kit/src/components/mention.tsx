import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "../lib/utils"

const mentionVariants = cva("rounded-sm", {
  variants: {
    variant: {
      /** Somebody else: a chip one step deeper than a bubble's own fill, in the ink of the text. */
      default: "bg-foreground/10 px-1 font-medium text-foreground",
      /** Whoever reads it: the word that is meant for them, heavier and with an edge. */
      you: "bg-accent px-1 font-semibold text-accent-foreground ring-1 ring-border",
      /**
       * The fill alone, for a layer behind a text box: it takes no width, so the layer's lines break
       * where the box breaks them. The box draws the words.
       */
      backdrop: "bg-foreground/10 ring-2 ring-foreground/10",
    },
  },
  defaultVariants: { variant: "default" },
})

/**
 * A name in a sentence that calls somebody: `@Ada`. It sits on the text's own line at the text's
 * size, and never in a brand or status color. Write the `@` with the name.
 */
function Mention({
  className,
  variant = "default",
  render,
  ...props
}: useRender.ComponentProps<"span"> & VariantProps<typeof mentionVariants>) {
  return useRender({
    defaultTagName: "span",
    render,
    props: mergeProps<"span">({ className: cn(mentionVariants({ variant }), className) }, props),
    state: { slot: "mention", variant: variant ?? "default" },
  })
}

export { Mention, mentionVariants }
