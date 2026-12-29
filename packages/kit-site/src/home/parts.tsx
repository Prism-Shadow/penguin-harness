import * as React from "react"
import { MousePointer2Icon } from "lucide-react"
import { TraceLine, TraceTarget, TraceTitle, TraceIcon, StatusIcon, Bubble, BubbleContent, Message, MessageContent, cn, type RunStatus } from "@prismshadow/penguin-kit"

/**
 * Something that comes when the scene gets to it. Its place is kept from the start, so nothing that is
 * on screen moves when it arrives. What can be pressed says so (`acts`): it is inert until then, which
 * has all that is in it styled again.
 */
export function Arrives({ here, acts, className, ...props }: React.ComponentProps<"div"> & { here: boolean; acts?: boolean }) {
  return (
    <div
      aria-hidden={!here}
      inert={acts && !here}
      className={cn(
        "transition-[opacity,translate] duration-(--duration-spring-spatial-default) ease-(--ease-spring-spatial-default) motion-reduce:transition-none",
        !here && "translate-y-2 opacity-0",
        // Over what waits unseen in the same place.
        acts && here && "z-raised",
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

/**
 * A column of a chat, as the app shows one that goes on: once it is full, what comes next lifts the
 * rest. Every child is laid out from the start, those after `upto` below the edge, so a
 * step moves one layer and lays out nothing.
 */
export function Hanging({ upto, className, children }: { upto: number; className?: string; children: React.ReactNode }) {
  const list = React.useRef<HTMLDivElement>(null)
  const last = React.useRef(upto)
  const place = React.useCallback((still: boolean) => {
    const el = list.current!
    const child = el.children[last.current] as HTMLElement | undefined
    if (!child) return
    // A short chat begins at the top, as in the app.
    const up = `translateY(${-Math.max(child.offsetTop + child.offsetHeight + parseFloat(getComputedStyle(el).paddingBottom), el.parentElement!.clientHeight)}px)`
    if (up === el.style.transform) return
    el.toggleAttribute("data-still", still)
    el.style.transform = up
  }, [])
  React.useLayoutEffect(() => {
    last.current = upto
    place(false)
  }, [upto, place])
  // A new width or text size puts it where it belongs at once.
  React.useEffect(() => {
    const eye = new ResizeObserver(() => place(true))
    eye.observe(list.current!)
    eye.observe(list.current!.parentElement!)
    return () => eye.disconnect()
  }, [place])
  return (
    <div className={cn("relative min-h-0 overflow-hidden", className)}>
      <div
        ref={list}
        className="absolute inset-x-4 top-full flex flex-col gap-3 py-4 transition-transform duration-(--duration-spring-spatial-default) ease-(--ease-spring-spatial-default) data-still:transition-none motion-reduce:transition-none @xl/stage:inset-x-6 @xl/stage:py-6"
      >
        {children}
      </div>
    </div>
  )
}

/** The hand that presses, over what it presses. `at` is in the box that holds it. */
export function Pointer({ at, press }: { at: { x: number; y: number } | null; press: boolean }) {
  // It comes from below and goes back there: `at` is kept while it fades.
  const [kept, setKept] = React.useState({ x: 0, y: 0 })
  if (at && (at.x !== kept.x || at.y !== kept.y)) setKept(at)
  return (
    <div
      aria-hidden
      className={cn(
        "pointer-events-none absolute start-0 top-0 z-raised transition-[transform,opacity] duration-(--duration-spring-spatial-slow) ease-(--ease-spring-spatial-slow) motion-reduce:hidden",
        !at && "opacity-0"
      )}
      style={{ transform: `translate(${kept.x}px, ${kept.y + (at ? 0 : 60)}px)` }}
    >
      <MousePointer2Icon className={cn("size-6 fill-foreground text-background transition-transform duration-(--duration-spring-effects-fast)", press && "scale-80")} />
    </div>
  )
}

/** Goes on in the browser's spare time, one small piece after the other; how many of `pieces` are there. */
export function useSpareTime(pieces: number, start = true) {
  const [there, setThere] = React.useState(0)
  React.useEffect(() => {
    if (!start || there >= pieces) return
    const more = () => setThere(there + 1)
    if (!("requestIdleCallback" in window)) {
      const timer = setTimeout(more, 50)
      return () => clearTimeout(timer)
    }
    const id = requestIdleCallback(more, { timeout: 1000 })
    return () => cancelIdleCallback(id)
  }, [pieces, start, there])
  return there
}
