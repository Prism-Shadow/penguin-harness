import * as React from "react"
import { hasChildElement, useAncestorFlag } from "../lib/dom-flag"
import { useComposedRefs } from "../lib/text"
import { cn } from "../lib/utils"
import { part } from "../lib/part"

const MessageGroup = part("div", "pk-message-group", "flex min-w-0 flex-col")

function Message({
  className,
  align = "start",
  children,
  ...props
}: React.ComponentProps<"div"> & { align?: "start" | "end" }) {
  const hasFooter = hasChildElement(children, (el) => el.type === MessageFooter, true)
  const hasGhost = hasChildElement(
    children,
    (el) => el.props.variant === "ghost" || el.props["data-variant"] === "ghost",
    true,
  )
  return (
    <div
      data-slot="message"
      data-align={align}
      data-has-footer={hasFooter ? "" : undefined}
      data-has-ghost={hasGhost ? "" : undefined}
      className={cn(
        "pk-message group/message relative flex w-full min-w-0 data-[align=end]:flex-row-reverse",
        className
      )}
      {...props}
    >
      {children}
    </div>
  )
}

const MessageAvatar = part("div", "pk-message-avatar", "flex w-fit shrink-0 items-center justify-center self-end")

const MessageContent = part("div", "pk-message-content", "flex w-full min-w-0 flex-col wrap-break-word")

const MessageHeader = part("div", "pk-message-header", "flex max-w-full min-w-0 items-center")

function MessageFooter({ className, ref, ...props }: React.ComponentProps<"div">) {
  const localRef = React.useRef<HTMLDivElement>(null)
  const composedRef = useComposedRefs(localRef, ref)
  useAncestorFlag(localRef, '[data-slot="message"]', "data-has-footer")
  return (
    <div
      ref={composedRef}
      data-slot="message-footer"
      className={cn(
        "pk-message-footer flex max-w-full min-w-0 items-center group-data-[align=end]/message:justify-end",
        className
      )}
      {...props}
    />
  )
}

export {
  MessageGroup,
  Message,
  MessageAvatar,
  MessageContent,
  MessageFooter,
  MessageHeader,
}
