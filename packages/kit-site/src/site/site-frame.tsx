import * as React from "react"
import { cn, Skeleton } from "@prismshadow/penguin-kit"

import { frameIsReady, waitForTurn } from "./frame-turns"
import { NotHere, type Part } from "./not-here"

/** The page itself is there and has drawn nothing for this long: what it shows didn't come. */
const PATIENCE = 15_000

/**
 * A page of ours in a frame. Grey shapes hold its place until it has drawn something, and a scroll that
 * reaches its end goes on in the page around it, by wheel and by finger: a frame never holds the reader.
 * Where the page doesn't come, the browser would show one of its own: this says so, and asks again.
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
  part = "page",
  ...props
}: Omit<React.ComponentProps<"iframe">, "ref"> & {
  ref?: React.Ref<HTMLIFrameElement>
  /** The frame has something to show. */
  onReady?: (frame: HTMLIFrameElement) => void
  /** One of several on a page: it starts when it is near the view, the page rests and no other is starting. */
  inTurn?: boolean
  /** What holds the place. */
  waiting?: React.ReactNode
  /** What it is called when it doesn't come. */
  part?: Part
  [data: `data-${string}`]: string | undefined
}) {
  const [here, setHere] = React.useState(false)
  const [failed, setFailed] = React.useState(false)
  const [time, setTime] = React.useState(0)
  const patience = React.useRef(0)
  const watch = React.useRef<MutationObserver>(null)
  React.useEffect(
    () => () => {
      watch.current?.disconnect()
      clearTimeout(patience.current)
    },
    []
  )
  const place = React.useRef<HTMLDivElement>(null)
  React.useEffect(() => {
    const el = place.current!
    return () => frameIsReady(el)
  }, [])
  const [started, setStarted] = React.useState(!inTurn)
  React.useEffect(() => {
    if (!started) return waitForTurn(place.current!, () => setStarted(true))
  }, [started])
  const again = React.useCallback(async () => {
    const answer = await fetch(src!, { cache: "no-store" }).catch(() => null)
    if (!answer?.ok) return
    setHere(false)
    setFailed(false)
    setTime((n) => n + 1)
  }, [src])
  const onLoad = (e: React.SyntheticEvent<HTMLIFrameElement>) => {
    const frame = e.currentTarget
    // The empty document a frame has before its turn.
    if (!started) return
    const doc = frame.contentDocument
    // One that can't be read is the browser's own. A page of this site says when its scripts came
    // (src/main.tsx); any other, such as the Web App, is there once it has drawn something.
    if (!doc?.body || (doc.getElementById("shape") && doc.documentElement.dataset.started === undefined)) return setFailed(true)
    const through = doc.createElement("style")
    // The kit's boxes keep a scroll to themselves, which is right in a window and wrong in a picture of one.
    through.textContent = "*, ::before, ::after { overscroll-behavior: auto !important }"
    doc.head.append(through)
    watch.current?.disconnect()
    const look = () => {
      if (!doc.body.innerText.trim() && !doc.querySelector("img, svg, canvas, input")) return false
      watch.current?.disconnect()
      clearTimeout(patience.current)
      setFailed(false)
      setHere(true)
      frameIsReady(place.current!)
      onReady?.(frame)
      return true
    }
    if (look()) return
    watch.current = new MutationObserver(look)
    watch.current.observe(doc.body, { childList: true, subtree: true })
    patience.current = window.setTimeout(() => setFailed(true), PATIENCE)
  }
  return (
    <div ref={place} className={cn("relative size-full", className)} style={style}>
      {here ? null : <div aria-hidden={!started || undefined} className={cn("absolute inset-0", failed && "z-raised")}>{failed ? <NotHere part={part} failed="other" again={again} className="bg-background" /> : waiting}</div>}
      <iframe
        key={time}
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
