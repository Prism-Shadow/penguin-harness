import * as React from "react"
import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { cn } from "../lib/utils"

/**
 * A titled run of content on a page, ruled off under its title instead of drawn as a box, so a page
 * of sections reads as one column rather than a grid of cards. Use a Card when the content is a
 * thing of its own; use a Section when it is a part of the page.
 */
function Section({ className, ...props }: React.ComponentProps<"section">) {
  return (
    <section
      data-slot="section"
      className={cn("pk-section flex min-w-0 flex-col", className)}
      {...props}
    />
  )
}

/**
 * The title row and its rule: the title and description at the start, a SectionAction at the end.
 * On a phone the action moves under the title, so a pair of buttons never squeezes the title into
 * breaking inside its words.
 */
function SectionHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="section-header"
      className={cn(
        "pk-section-header grid grid-cols-[minmax(0,1fr)] items-center *:min-w-0 has-data-[slot=section-action]:grid-cols-[minmax(0,1fr)_auto] max-sm:has-data-[slot=section-action]:grid-cols-[minmax(0,1fr)]",
        className
      )}
      {...props}
    />
  )
}

/**
 * The section's name, an `h2` by default (`render={<h3 />}` inside a dialog or a card). A count
 * or a "?" popover goes inside it, after the text.
 */
function SectionTitle({ className, render, ...props }: useRender.ComponentProps<"h2">) {
  return useRender({
    defaultTagName: "h2",
    props: mergeProps<"h2">(
      {
        className: cn(
          "pk-section-title pk-font-heading col-start-1 flex min-w-0 flex-wrap items-center",
          className
        ),
      },
      props
    ),
    render,
    state: { slot: "section-title" },
  })
}

function SectionDescription({ className, ...props }: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="section-description"
      className={cn("pk-section-description col-start-1", className)}
      {...props}
    />
  )
}

/** Controls at the other end of the rule: a "View all" link, a filter, an add button. */
function SectionAction({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="section-action"
      className={cn(
        "pk-section-action col-start-2 row-span-2 row-start-1 flex flex-wrap items-center justify-self-end max-sm:col-start-1 max-sm:row-span-1 max-sm:row-start-auto max-sm:mt-1.5 max-sm:justify-self-start",
        className
      )}
      {...props}
    />
  )
}

function SectionContent({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div data-slot="section-content" className={cn("pk-section-content min-w-0", className)} {...props} />
  )
}

export { Section, SectionHeader, SectionTitle, SectionDescription, SectionAction, SectionContent }
