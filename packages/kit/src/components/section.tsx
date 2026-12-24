import * as React from "react"
import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { cn } from "../lib/utils"
import { part } from "../lib/part"

/**
 * A titled run of content on a page, ruled off under its title instead of drawn as a box, so a page
 * of sections reads as one column rather than a grid of cards. Use a Card when the content is a
 * thing of its own; use a Section when it is a part of the page.
 */
const Section = part("section", "pk-section", "flex min-w-0 flex-col")

/**
 * The title row and its rule: the title and description at the start, a SectionAction at the end of
 * the title's line. It lays out by its own width, not the viewport's: when the title and the action
 * do not fit on one line, the action moves under the title, so a pair of buttons never squeezes the
 * title into breaking inside its words.
 */
const SectionHeader = part("div", "pk-section-header", "flex flex-wrap items-center")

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
          "pk-section-title pk-font-heading flex flex-wrap items-center",
          className
        ),
      },
      props
    ),
    render,
    state: { slot: "section-title" },
  })
}

const SectionDescription = part("p", "pk-section-description")

/**
 * Controls at the other end of the rule: a "View all" link, a filter, an add button. It is never
 * wider than the header, so a Segmented in it wraps its options where they don't fit.
 */
const SectionAction = part("div", "pk-section-action", "flex min-w-0 flex-wrap items-center")

const SectionContent = part("div", "pk-section-content", "min-w-0")

export { Section, SectionHeader, SectionTitle, SectionDescription, SectionAction, SectionContent }
