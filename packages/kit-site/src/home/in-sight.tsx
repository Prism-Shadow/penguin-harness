import * as React from "react"
import { cn } from "@prismshadow/penguin-kit"

/** Draws what is in it when the reader is on the way to it. Its room is kept from the start. */
export function WhenNear({ className, children }: { className?: string; children: React.ReactNode }) {
  const place = React.useRef<HTMLDivElement>(null)
  const [near, setNear] = React.useState(false)
  React.useEffect(() => {
    const eye = new IntersectionObserver(([entry]) => entry.isIntersecting && (setNear(true), eye.disconnect()), { rootMargin: "600px 0px" })
    eye.observe(place.current!)
    return () => eye.disconnect()
  }, [])
  return (
    <div ref={place} className={cn("[contain-intrinsic-height:auto_40rem] [content-visibility:auto]", className)}>
      {near ? <React.Suspense>{children}</React.Suspense> : null}
    </div>
  )
}

/** The same for an app that plays by itself: it is told whether enough of it is on screen to play. */
export function Playing({ className, children }: { className?: string; children: (playing: boolean) => React.ReactNode }) {
  const place = React.useRef<HTMLDivElement>(null)
  const seen = useInSight(place)
  return (
    <div ref={place} className={className}>
      <WhenNear className="size-full">{children(seen)}</WhenNear>
    </div>
  )
}

export function useInSight(ref: React.RefObject<HTMLElement | null>, threshold = 0.4) {
  const [seen, setSeen] = React.useState(false)
  React.useEffect(() => {
    const eye = new IntersectionObserver(([entry]) => setSeen(entry.isIntersecting), { threshold })
    eye.observe(ref.current!)
    return () => eye.disconnect()
  }, [ref, threshold])
  return seen
}
