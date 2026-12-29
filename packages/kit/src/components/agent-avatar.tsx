"use client"

import * as React from "react"
import { AgentMascot } from "../lib/agent-mascot"
import { cn } from "../lib/utils"
import { Avatar, AvatarFallback } from "./avatar"

const AGENT_AVATAR_PX = { xs: 16, sm: 24, default: 32, lg: 40 } as const

/** A stable Agent identity, with a generated penguin when the picture is missing or fails. */
function AgentAvatar({
  id,
  src,
  size = "default",
  className,
  children,
}: {
  id: string
  src?: string | undefined
  /** `xs` is as large as the icon beside a line of text and grows with it; a number is pixels. */
  size?: "xs" | "sm" | "default" | "lg" | number
  className?: string
  children?: React.ReactNode
}) {
  const [failed, setFailed] = React.useState<string>()
  const px = typeof size === "number" ? size : AGENT_AVATAR_PX[size]
  return (
    <Avatar
      aria-hidden
      data-agent-avatar=""
      size={typeof size === "number" ? "default" : size === "xs" ? "sm" : size}
      className={cn("pk-agent-avatar", size === "xs" && "size-4", className)}
      style={typeof size === "number" ? { width: size, height: size } : undefined}
    >
      {src && src !== failed ? (
        <img
          key={src}
          data-slot="avatar-image"
          className="pk-avatar-image aspect-square size-full object-cover"
          src={src}
          alt=""
          draggable={false}
          onError={() => setFailed(src)}
          onLoad={() => setFailed(undefined)}
        />
      ) : (
        <AvatarFallback>
          <AgentMascot id={id} size={px} />
        </AvatarFallback>
      )}
      {children}
    </Avatar>
  )
}

export { AgentAvatar }
