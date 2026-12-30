import * as React from "react"
import { cn } from "@prismshadow/penguin-kit"

import { useAsked } from "../site/ask-again"
import { NotHere } from "../site/not-here"

type App = React.ComponentType<{ playing?: boolean; headingLevel?: 1 | 2 | 3 }>

/**
 * The place of one app. The app is loaded when the reader is on the way to it, told whether enough of it
 * is on screen to play, and drawn only while it can be seen. `room` is its height at every width: the app
 * fills it, so that nothing on the page moves when the app comes, or doesn't. `waiting` stands there till then.
 */
export function AppPlace({ load, headingLevel, room, className, waiting }: { load: () => Promise<{ default: App }>; headingLevel: 2 | 3; room: string; className?: string; waiting?: React.ReactNode }) {
  const place = React.useRef<HTMLDivElement>(null)
  const seen = useInSight(place)
  const [near, setNear] = React.useState(false)
  React.useEffect(() => {
    const eye = new IntersectionObserver((entries) => entries.some((entry) => entry.isIntersecting) && (setNear(true), eye.disconnect()), { rootMargin: "600px 0px" })
    eye.observe(place.current!)
    return () => eye.disconnect()
  }, [])
  const { value, failed, again } = useAsked(near ? load : undefined)
  return (
    <div ref={place} className={cn("relative [contain-intrinsic-height:auto_40rem] [content-visibility:auto]", room, className)}>
      {value ? <value.default playing={seen} headingLevel={headingLevel} /> : !failed && (waiting || !near) ? (waiting ?? <div className="absolute inset-0 bg-muted/50" />) : <NotHere part="app" failed={failed} again={again} className="absolute inset-0 pb-72" />}
    </div>
  )
}

const PARTS = Array.from({ length: 21 }, (_, i) => i / 20)
/** Whether a place can be followed: `share` of it is in the window, or fills as much of the window. */
export function useInSight(ref: React.RefObject<HTMLElement | null>, share = 0.6) {
  const [seen, setSeen] = React.useState(false)
  React.useEffect(() => {
    // Out of sight and back at once comes as one call: the last word counts.
    const eye = new IntersectionObserver((entries) => {
      const { isIntersecting, intersectionRatio, intersectionRect, rootBounds } = entries.at(-1)!
      setSeen(isIntersecting && (intersectionRatio >= share || intersectionRect.height >= share * (rootBounds?.height ?? Infinity)))
    }, { threshold: PARTS })
    eye.observe(ref.current!)
    return () => eye.disconnect()
  }, [ref, share])
  return seen
}
