"use client"

import type * as React from "react"
import { Progress as ProgressPrimitive } from "@base-ui/react/progress"
import type { Colored } from "../lib/kind-color"
import { cn } from "../lib/utils"

/**
 * How far something got. `variant` colors the bar when the share itself is the news: `success` for
 * done, `warning` for nearly full, `destructive` for too full. Say so in words beside it too.
 * `color` says whose bar it is, where several stand together.
 */
function Progress({
  className,
  children,
  value,
  variant = "default",
  color,
  ...props
}: Colored<ProgressPrimitive.Root.Props> & { variant?: "default" | "success" | "warning" | "destructive" }) {
  return (
    <ProgressPrimitive.Root
      value={value}
      data-slot="progress"
      data-variant={variant}
      data-color={color}
      className={cn("pk-progress-root group/progress flex flex-wrap gap-3", className)}
      {...props}
    >
      {children}
      <ProgressTrack>
        <ProgressIndicator />
      </ProgressTrack>
    </ProgressPrimitive.Root>
  )
}

function ProgressTrack({ className, ...props }: ProgressPrimitive.Track.Props) {
  return (
    <ProgressPrimitive.Track
      className={cn(
        "pk-progress-track relative flex w-full items-center overflow-x-hidden",
        className
      )}
      data-slot="progress-track"
      {...props}
    />
  )
}

/**
 * Base UI sizes the indicator with an inline `width: <percent>%`. Animating width lays the page
 * out every frame, so the kit keeps the fill full width and slides it with `translate` instead
 * (the track clips it); a caller's own `render` keeps Base UI's width.
 */
function renderSlidingIndicator(props: React.ComponentProps<"div">) {
  const width = props.style?.width
  const percent = typeof width === "string" && width.endsWith("%") ? parseFloat(width) : 0
  return (
    <div
      {...props}
      style={
        {
          ...props.style,
          width: undefined,
          "--progress-offset": `${100 - percent}%`,
        } as React.CSSProperties
      }
    />
  )
}

function ProgressIndicator({
  className,
  render,
  ...props
}: ProgressPrimitive.Indicator.Props) {
  return (
    <ProgressPrimitive.Indicator
      data-slot="progress-indicator"
      className={cn(
        "pk-progress-indicator h-full group-data-[variant=success]/progress:bg-success group-data-[variant=warning]/progress:bg-warning group-data-[variant=destructive]/progress:bg-destructive",
        !render &&
          "w-full shrink-0 transition-[translate] duration-(--duration-spring-spatial-default) ease-(--ease-spring-spatial-default) ltr:-translate-x-(--progress-offset) rtl:translate-x-(--progress-offset)",
        className
      )}
      render={render ?? renderSlidingIndicator}
      {...props}
    />
  )
}

function ProgressLabel({ className, ...props }: ProgressPrimitive.Label.Props) {
  return (
    <ProgressPrimitive.Label
      className={cn("pk-progress-label", className)}
      data-slot="progress-label"
      {...props}
    />
  )
}

function ProgressValue({ className, ...props }: ProgressPrimitive.Value.Props) {
  return (
    <ProgressPrimitive.Value
      className={cn("pk-progress-value", className)}
      data-slot="progress-value"
      {...props}
    />
  )
}

export {
  Progress,
  ProgressTrack,
  ProgressIndicator,
  ProgressLabel,
  ProgressValue,
}
