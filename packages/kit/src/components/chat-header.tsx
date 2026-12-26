"use client"

import * as React from "react"
import { InfoIcon } from "lucide-react"
import { useComposedRefs, useOverflowTitle } from "../lib/text"
import { cn } from "../lib/utils"
import { part } from "../lib/part"
import { Button } from "./button"
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip"

/**
 * The bar over a conversation: what it is (an avatar, a title, a line under it) on the start
 * side, its actions on the end. The title side gives way first, so the actions never leave the
 * bar on a phone. Its height is the pane-header height (`--pane-header-height`, 48px), whatever it
 * holds, so its rule meets the rule of the header of the pane beside it (a dock, a sidebar).
 */
const ChatHeader = part("header", "pk-chat-header", "box-border flex w-full min-w-0 shrink-0 items-center")

/** The title and description, stacked; leads with whatever comes before it (a back button, an avatar). */
const ChatHeaderContent = part("div", "pk-chat-header-content", "flex min-w-0 flex-1 flex-col")

function ChatHeaderTitle({ className, ref, ...props }: React.ComponentProps<"h2">) {
  const titleRef = useOverflowTitle<HTMLHeadingElement>({ title: props.title })
  const composedRef = useComposedRefs(titleRef, ref)
  return (
    <h2
      ref={composedRef}
      data-slot="chat-header-title"
      className={cn("pk-chat-header-title min-w-0 truncate", className)}
      {...props}
    />
  )
}

function ChatHeaderDescription({ className, ref, ...props }: React.ComponentProps<"p">) {
  const titleRef = useOverflowTitle<HTMLParagraphElement>({ title: props.title })
  const composedRef = useComposedRefs(titleRef, ref)
  return (
    <p
      ref={composedRef}
      data-slot="chat-header-description"
      className={cn("pk-chat-header-description min-w-0 truncate", className)}
      {...props}
    />
  )
}

const ChatHeaderActions = part("div", "pk-chat-header-actions", "ms-auto flex shrink-0 items-center")

/**
 * The place of an open find bar. Empty and closed it takes no room; with `data-find-open` on the
 * ChatHeader it stands by the header's own width: on a line of its own under the title, from 48rem
 * in the title's place, from 56rem beside the title.
 */
const ChatHeaderFind = part("div", "pk-chat-header-find")

/**
 * The conversation's figures (IconText) as one button, for what opens their details: in a row, and
 * one icon where the header is narrower than 36rem. `label` says what it opens.
 */
function ChatHeaderStats({
  className,
  icon = <InfoIcon />,
  label,
  children,
  ...props
}: React.ComponentProps<typeof Button> & { icon?: React.ReactNode; label: string }) {
  return (
    <Button
      variant="ghost"
      size="sm"
      data-slot="chat-header-stats"
      className={cn("pk-chat-header-stats", className)}
      {...props}
    >
      <span className="pk-chat-header-stats-row items-center whitespace-nowrap">{children}</span>
      <Tooltip>
        <TooltipTrigger render={<span aria-hidden className="pk-chat-header-stats-icon" />}>{icon}</TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
      {/* After the figures, so that the name starts with the words on the button. */}
      <span className="sr-only"> {label}</span>
    </Button>
  )
}

export {
  ChatHeader,
  ChatHeaderContent,
  ChatHeaderTitle,
  ChatHeaderDescription,
  ChatHeaderFind,
  ChatHeaderStats,
  ChatHeaderActions,
}
