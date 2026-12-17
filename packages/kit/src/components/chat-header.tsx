"use client"

import * as React from "react"
import { useComposedRefs, useOverflowTitle } from "../lib/text"
import { cn } from "../lib/utils"

/**
 * The bar over a conversation: what it is (an avatar, a title, a line under it) on the start
 * side, its actions on the end. The title side gives way first, so the actions never leave the
 * bar on a phone. Its height is the pane-header height (`--pane-header-height`, 48px), whatever it
 * holds, so its rule meets the rule of the header of the pane beside it (a dock, a sidebar).
 */
function ChatHeader({ className, ...props }: React.ComponentProps<"header">) {
  return (
    <header
      data-slot="chat-header"
      className={cn("pk-chat-header box-border flex w-full min-w-0 shrink-0 items-center", className)}
      {...props}
    />
  )
}

/** The title and description, stacked; leads with whatever comes before it (a back button, an avatar). */
function ChatHeaderContent({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="chat-header-content"
      className={cn("pk-chat-header-content flex min-w-0 flex-1 flex-col", className)}
      {...props}
    />
  )
}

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

function ChatHeaderActions({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="chat-header-actions"
      className={cn("pk-chat-header-actions ms-auto flex shrink-0 items-center", className)}
      {...props}
    />
  )
}

export { ChatHeader, ChatHeaderContent, ChatHeaderTitle, ChatHeaderDescription, ChatHeaderActions }
