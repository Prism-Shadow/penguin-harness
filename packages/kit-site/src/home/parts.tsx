import * as React from "react"
import { TraceLine, TraceTarget, TraceTitle, TraceIcon, StatusIcon, Bubble, BubbleContent, Message, MessageContent, cn, type RunStatus } from "@prismshadow/penguin-kit"

/**
 * Something that comes when the scene gets to it. Its place is kept from the start, so nothing that is
 * on screen moves when it arrives.
 */
export function Arrives({ here, className, ...props }: React.ComponentProps<"div"> & { here: boolean }) {
  return (
    <div
      inert={!here}
      className={cn(
        "transition-[opacity,translate,visibility] duration-(--duration-spring-spatial-default) ease-(--ease-spring-spatial-default) motion-reduce:transition-none",
        !here && "invisible translate-y-2 opacity-0",
        className
      )}
      {...props}
    />
  )
}

/** What the person asked. */
export function Asked({ children }: { children: string }) {
  return (
    <Message align="end">
      <MessageContent>
        <Bubble align="end" variant="muted">
          <BubbleContent>{children}</BubbleContent>
        </Bubble>
      </MessageContent>
    </Message>
  )
}

/** One thing the Agent does, as the app's chat writes it. */
export function Did({ status, title, target, code = true, children }: { status: RunStatus; title: string; target: string; code?: boolean; children?: React.ReactNode }) {
  return (
    <TraceLine status={status === "running" ? "running" : undefined}>
      <TraceIcon>
        <StatusIcon status={status} />
      </TraceIcon>
      <TraceTitle>{title}</TraceTitle>
      <TraceTarget code={code}>{target}</TraceTarget>
      {children}
    </TraceLine>
  )
}
