import * as React from "react"
import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"

/**
 * Shows its children in the room of the widest and tallest thing that may stand there, so nothing
 * around them moves when they change: a button whose words change, a number that is on its way.
 * The room is not drawn, copied, found on the page or read aloud.
 */
function KeepRoom({
  room,
  render,
  children,
  ...props
}: Omit<useRender.ComponentProps<"span">, "children"> & {
  /** What the room is kept for: one or more texts, or elements where a text alone doesn't measure it. */
  room: React.ReactNode | readonly React.ReactNode[]
  children?: React.ReactNode
}) {
  return useRender({
    defaultTagName: "span",
    render,
    state: { slot: "keep-room" },
    props: mergeProps<"span">(
      {
        className: "grid [&>*]:min-w-0 [&>*]:[grid-area:1/1]",
        children: (
          <>
            {React.Children.map(room as React.ReactNode, (kept) =>
              kept === null ? null : // As a picture of its words: the text itself would be in the page's text twice.
              typeof kept === "string" || typeof kept === "number" ? (
                <span aria-hidden data-room={kept} className="invisible before:content-[attr(data-room)]" />
              ) : (
                <span aria-hidden inert className="invisible">
                  {kept}
                </span>
              )
            )}
            <span>{children}</span>
          </>
        ),
      },
      props
    ),
  })
}

export { KeepRoom }
