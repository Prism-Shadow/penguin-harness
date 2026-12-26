"use client"

import * as React from "react"
import { Avatar as AvatarPrimitive } from "@base-ui/react/avatar"
import { UserRoundIcon, UsersRoundIcon } from "lucide-react"
import { AgentMascot } from "../lib/agent-mascot"
import { hasChildElement, useAncestorFlag } from "../lib/dom-flag"
import type { Colored } from "../lib/kind-color"
import { useComposedRefs } from "../lib/text"
import { cn } from "../lib/utils"

function Avatar({
  className,
  size = "default",
  ref,
  ...props
}: AvatarPrimitive.Root.Props & {
  size?: "default" | "sm" | "lg"
}) {
  const localRef = React.useRef<HTMLSpanElement>(null)
  const composedRef = useComposedRefs(localRef, ref)
  useAncestorFlag(localRef, '[data-slot="avatar-group"]', "data-has-lg", size === "lg")
  useAncestorFlag(localRef, '[data-slot="avatar-group"]', "data-has-sm", size === "sm")
  return (
    <AvatarPrimitive.Root
      ref={composedRef}
      data-slot="avatar"
      data-size={size}
      className={cn(
        "pk-avatar group/avatar relative flex shrink-0 select-none after:absolute after:inset-0 after:border after:border-foreground/10",
        className
      )}
      {...props}
    />
  )
}

function AvatarImage({ className, ...props }: AvatarPrimitive.Image.Props) {
  return (
    <AvatarPrimitive.Image
      data-slot="avatar-image"
      className={cn(
        "pk-avatar-image aspect-square size-full object-cover",
        className
      )}
      {...props}
    />
  )
}

/**
 * What an avatar shows without a picture. With no children it draws the default for its `kind`:
 * a person glyph, or a people glyph for a group or "everyone". It is half the avatar at every
 * size. Children replace it (an icon, a brand mark); never pass a letter taken from the name.
 * `color` tells people or teams apart: `kindColorOf(id)`.
 */
function AvatarFallback({
  className,
  kind = "person",
  color,
  children,
  ...props
}: Colored<AvatarPrimitive.Fallback.Props> & {
  kind?: "person" | "group"
}) {
  const Glyph = kind === "group" ? UsersRoundIcon : UserRoundIcon
  return (
    <AvatarPrimitive.Fallback
      data-slot="avatar-fallback"
      data-kind={kind}
      data-color={color}
      className={cn(
        "pk-avatar-fallback flex size-full items-center justify-center text-sm group-data-[size=sm]/avatar:text-xs",
        className
      )}
      {...props}
    >
      {children ?? <Glyph data-slot="avatar-glyph" aria-hidden className="pk-avatar-glyph shrink-0" />}
    </AvatarPrimitive.Fallback>
  )
}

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

/**
 * A mark at the avatar's corner. `variant="success"` says that somebody is online, or an Agent runs;
 * `plain` stands on the page's ground, for an icon that brings its own color.
 */
function AvatarBadge({
  className,
  variant = "default",
  ...props
}: React.ComponentProps<"span"> & { variant?: "default" | "success" | "plain" }) {
  return (
    <span
      data-slot="avatar-badge"
      data-variant={variant}
      className={cn(
        "pk-avatar-badge absolute right-0 bottom-0 z-10 inline-flex items-center justify-center rounded-full bg-blend-color ring-2 select-none",
        "group-data-[size=sm]/avatar:size-2 group-data-[size=sm]/avatar:[&>svg]:hidden",
        "group-data-[size=default]/avatar:size-2.5 group-data-[size=default]/avatar:[&>svg]:size-2",
        "group-data-[size=lg]/avatar:size-3 group-data-[size=lg]/avatar:[&>svg]:size-2",
        variant === "success" && "bg-success",
        // Its own ground sets it off, so it needs no ring, and reaches out to leave the picture seen.
        variant === "plain" && "-right-0.5 -bottom-1 ring-0",
        className
      )}
      {...props}
    />
  )
}

function AvatarGroup({ className, children, ...props }: React.ComponentProps<"div">) {
  const hasLg = hasChildElement(
    children,
    (el) => el.props.size === "lg" || el.props["data-size"] === "lg",
    true,
  )
  const hasSm = hasChildElement(
    children,
    (el) => el.props.size === "sm" || el.props["data-size"] === "sm",
    true,
  )
  return (
    <div
      data-slot="avatar-group"
      data-has-lg={hasLg ? "" : undefined}
      data-has-sm={hasSm ? "" : undefined}
      className={cn(
        "pk-avatar-group group/avatar-group flex -space-x-1.5 *:data-[slot=avatar]:ring-2 *:data-[slot=avatar]:ring-background [&>[data-slot=avatar]:not([data-size=lg])_[data-slot=avatar-fallback]]:text-xs",
        className
      )}
      {...props}
    >
      {children}
    </div>
  )
}

function AvatarGroupCount({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="avatar-group-count"
      className={cn(
        "pk-avatar-group-count relative flex shrink-0 items-center justify-center ring-2 ring-background",
        "",
        className
      )}
      {...props}
    />
  )
}

export {
  AgentAvatar,
  Avatar,
  AvatarImage,
  AvatarFallback,
  AvatarGroup,
  AvatarGroupCount,
  AvatarBadge,
}
