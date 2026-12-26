import * as React from "react"
import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { cn } from "../lib/utils"

/**
 * The phone's bottom tab bar: three to five destinations, each an icon over a short label. It sits
 * in the flow at the foot of the screen (put it last in a full-height column) and pads itself
 * clear of the home indicator (`env(safe-area-inset-bottom)`). Hide it where the sidebar takes
 * over: `className="md:hidden"`.
 */
function TabBar({ className, ...props }: React.ComponentProps<"nav">) {
  return (
    <nav
      data-slot="tab-bar"
      className={cn("pk-tab-bar flex shrink-0 items-stretch", className)}
      {...props}
    />
  )
}

/**
 * One destination: a button by default, a link with `render={<a href="/inbox" />}` (or your
 * router's Link). `isActive` marks the current one (`aria-current="page"`). A Badge inside it
 * sits on the icon's corner.
 */
function TabBarItem({
  className,
  render,
  isActive = false,
  ...props
}: useRender.ComponentProps<"button"> & { isActive?: boolean }) {
  return useRender({
    defaultTagName: "button",
    props: mergeProps<"button">(
      {
        className: cn(
          "pk-tab-bar-item relative flex min-w-0 flex-1 flex-col items-center justify-center outline-none [&_svg]:pointer-events-none [&_svg]:shrink-0",
          className
        ),
        "aria-current": isActive ? "page" : undefined,
        ...(render ? {} : { type: "button" as const }),
      },
      props
    ),
    render,
    state: { slot: "tab-bar-item", active: isActive },
  })
}

export { TabBar, TabBarItem }
