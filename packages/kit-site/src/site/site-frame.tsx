import * as React from "react"
import { cn, Skeleton } from "@prismshadow/penguin-kit"

import { frameIsReady, waitForTurn } from "./frame-turns"

/**
 * A page of ours in a frame. Grey shapes hold its place until it has drawn something, and a scroll that
 * reaches its end goes on in the page around it, by wheel and by finger: a frame never holds the reader.
 */
export function SiteFrame({
  ref,
  className,
  style,
  onReady,
  tabIndex,
  src,
  inTurn,
  waiting = <Waiting />,
  ...props
}: Omit<React.ComponentProps<"iframe">, "ref"> & {
  ref?: React.Ref<HTMLIFrameElement>
  /** The frame has something to show. */
  onReady?: (frame: HTMLIFrameElement) => void
  /** One of several on a page: it starts when it is near the view, the page rests and no other is starting. */
  inTurn?: boolean
  /** What holds the place. */
  waiting?: React.ReactNode
  [data: `data-${string}`]: string | undefined
}) {
  const [here, setHere] = React.useState(false)
  const watch = React.useRef<MutationObserver>(null)
  React.useEffect(() => () => watch.current?.disconnect(), [])
  const place = React.useRef<HTMLDivElement>(null)
  React.useEffect(() => {
    const el = place.current!
    return () => frameIsReady(el)
  }, [])
  const [started, setStarted] = React.useState(!inTurn)
  React.useEffect(() => {
    if (!started) return waitForTurn(place.current!, () => setStarted(true))
  }, [started])
  const onLoad = (e: React.SyntheticEvent<HTMLIFrameElement>) => {
    const frame = e.currentTarget
    // The empty document a frame has before its turn.
    if (!started) return
    const doc = frame.contentDocument
    if (!doc?.body) return setHere(true)
    const through = doc.createElement("style")
    // The kit's boxes keep a scroll to themselves, which is right in a window and wrong in a picture of one.
    through.textContent = "*, ::before, ::after { overscroll-behavior: auto !important }"
    doc.head.append(through)
    watch.current?.disconnect()
    const look = () => {
      if (!doc.body.innerText.trim() && !doc.querySelector("img, svg, canvas, input")) return false
      watch.current?.disconnect()
      setHere(true)
      frameIsReady(place.current!)
      onReady?.(frame)
      return true
    }
    if (look()) return
    watch.current = new MutationObserver(look)
    watch.current.observe(doc.body, { childList: true, subtree: true })
  }
  return (
    <div ref={place} className={cn("relative size-full", className)} style={style}>
      {here ? null : <div className="absolute inset-0">{waiting}</div>}
      <iframe
        ref={ref}
        {...props}
        src={started ? src : undefined}
        tabIndex={tabIndex}
        onLoad={onLoad}
        className={cn(
          "relative block size-full border-0 transition-opacity duration-(--duration-spring-effects-default) motion-reduce:transition-none",
          !here && "opacity-0"
        )}
      />
    </div>
  )
}

/** A window that is on its way: its sidebar and its page. */
function Waiting() {
  return (
    <div className="flex size-full gap-6 p-6" aria-hidden>
      <Skeleton className="w-1/5 max-md:hidden" />
      <div className="flex flex-1 flex-col gap-6">
        <Skeleton className="h-10 w-2/3" />
        <Skeleton className="flex-1" />
      </div>
    </div>
  )
}
