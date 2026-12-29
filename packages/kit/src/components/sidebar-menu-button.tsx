"use client"

import * as React from "react"
import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { cva, type VariantProps } from "class-variance-authority"
import { slotted, type Part } from "../lib/part"
import { SidebarCollapsedRef, useSidebar } from "../lib/sidebar-context"
import { useOverflowTitle } from "../lib/text"
import { cn } from "../lib/utils"
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip"

const sidebarMenuButtonVariants = cva(
  "pk-sidebar-menu-button peer/menu-button group/menu-button flex items-center overflow-hidden outline-hidden disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0 [&>span:last-child]:truncate",
  {
    variants: {
      variant: {
        default: "pk-sidebar-menu-button-variant-default",
        outline: "pk-sidebar-menu-button-variant-outline",
        filled: "pk-sidebar-menu-button-variant-filled",
      },
      size: {
        default: "pk-sidebar-menu-button-size-default",
        sm: "pk-sidebar-menu-button-size-sm",
        compact: "pk-sidebar-menu-button-size-compact",
        lg: "pk-sidebar-menu-button-size-lg",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

/** A menu button's tooltip, which shows only while the sidebar is collapsed to icons unless its
 * caller says otherwise. It reads the state apart from the button, which then stands through a fold. */
function SidebarMenuTooltip(props: React.ComponentProps<typeof TooltipContent>) {
  const { isMobile, state } = useSidebar()
  return <TooltipContent side="right" align="center" hidden={state !== "collapsed" || isMobile} {...props} />
}

/**
 * A row's icon in a cell of its own, as `SidebarMenuButton icon` draws it: as wide as the sidebar
 * folded to its icons leaves, so the icon stands in the same place in both. On its own beside what
 * is no such button, a search field's magnifier.
 */
const SidebarMenuIcon: Part<"span"> = slotted("span", "sidebar-menu-icon", "relative grid h-full w-6.5 flex-none place-items-center max-md:w-[calc(--spacing(4)+1rem)]")

function SidebarMenuButton(
  allProps: useRender.ComponentProps<"button"> &
    React.ComponentProps<"button"> & {
      isActive?: boolean
      tooltip?: string | React.ComponentProps<typeof TooltipContent>
      /**
       * The row's icon, for a sidebar that keeps its layout while it folds (`layout="expanded"`):
       * it stands in a cell that is there in both states, and what the row holds beside it is laid
       * out once at the open width and cut at the row's end.
       */
      icon?: React.ReactNode
    } & VariantProps<typeof sidebarMenuButtonVariants>,
) {
  const { render, isActive, variant = "default", size = "default", tooltip, className, icon, ...props } = allProps
  if (icon !== undefined) {
    const label = props.children
    props.children = (
      <span
        data-slot="sidebar-menu-fill"
        className="flex h-full min-w-0 flex-[1_0_max(100%,var(--sidebar-row-width,0px))] items-center pe-2 group-data-[has-action]/menu-item:pe-7 group-data-[has-badge]/menu-item:pe-[max(--spacing(7),calc(var(--sidebar-menu-badge-width,0px)+--spacing(2)))]"
      >
        <SidebarMenuIcon className="me-1 max-md:me-0">{icon}</SidebarMenuIcon>
        {label}
      </span>
    )
  }
  // While the label is cut, the button carries it as a title. Collapsed to icons its tooltip does:
  // asked as the pointer arrives, so that collapsing renders no row.
  const collapsed = React.useContext(SidebarCollapsedRef)
  const titled = React.useCallback(() => !collapsed.current, [collapsed])
  const titleRef = useOverflowTitle<HTMLButtonElement>({
    deep: true,
    title: props.title,
    enabled: tooltip ? titled : true,
  })
  const comp = useRender({
    defaultTagName: "button",
    ref: titleRef,
    props: mergeProps<"button">(
      {
        className: cn(
          sidebarMenuButtonVariants({ variant, size }),
          // Cut, but for a mark that hangs over the icon's corner. A right-click on a Mac selects the
          // word under it.
          icon !== undefined &&
            "overflow-clip [overflow-clip-margin:--spacing(0.5)] p-0 select-none [[data-keep-rows]_&]:transition-[color,background-color] [[data-keep-rows]_&]:duration-(--duration-spring-effects-fast) [[data-keep-rows]_&]:ease-(--ease-spring-effects-fast) [[data-fold=folded]_[data-keep-rows]_&]:w-[calc(var(--sidebar-width-icon)-(--spacing(4)))]",
          className
        ),
      },
      props
    ),
    render: !tooltip ? render : <TooltipTrigger render={render} />,
    state: {
      slot: "sidebar-menu-button",
      sidebar: "menu-button",
      size,
      active: Boolean(isActive),
      destination: isActive !== undefined,
      "icon-cell": icon !== undefined,
    },
  })

  if (!tooltip) return comp
  return (
    <Tooltip>
      {comp}
      <SidebarMenuTooltip {...(typeof tooltip === "string" ? { children: tooltip } : tooltip)} />
    </Tooltip>
  )
}

export { SidebarMenuButton, SidebarMenuIcon, sidebarMenuButtonVariants }
