import * as React from "react"
import { BarChart } from "recharts"
import { AnimatedNumber, Attachment, BubbleGroup, Card, Citation, Collapsible, Field, FileIcon, IconText, Input, Message, NumberInput, PictureChoice, Plan, Segmented, Slider, Status, StatusIcon, SubagentChip, Table, Textarea, cn } from "@prismshadow/penguin-kit"

import { useAsked } from "../site/ask-again"
import { NotHere } from "../site/not-here"

/**
 * What the apps use of the kit and the page itself does not. Named here, it comes with the page, and an app
 * is one file that can fail: a browser doesn't ask again for a file that several others share.
 */
const PARTS = [AnimatedNumber, Attachment, BarChart, BubbleGroup, Card, Citation, Collapsible, Field, FileIcon, IconText, Input, Message, NumberInput, PictureChoice, Plan, Segmented, Slider, Status, StatusIcon, SubagentChip, Table, Textarea]

type App = React.ComponentType<{ playing?: boolean; headingLevel?: 1 | 2 | 3 }>

/**
 * The place of one app. The app is loaded when the reader is on the way to it, told whether enough of it
 * is on screen to play, and drawn only while it can be seen. `room` is its height at every width: the app
 * fills it, so that nothing on the page moves when the app comes, or doesn't.
 */
export function AppPlace({ load, headingLevel, room, className }: { load: () => Promise<{ default: App }>; headingLevel: 2 | 3; room: string; className?: string }) {
  const place = React.useRef<HTMLDivElement>(null)
  const seen = useInSight(place)
  const [near, setNear] = React.useState(false)
  React.useEffect(() => {
    const eye = new IntersectionObserver((entries) => entries.some((entry) => entry.isIntersecting) && (setNear(true), eye.disconnect()), { rootMargin: "600px 0px" })
    eye.observe(place.current!)
    return () => eye.disconnect()
  }, [])
  const { value, failed, again } = useAsked(near && PARTS.every(Boolean) ? load : undefined)
  return (
    <div ref={place} className={cn("relative [contain-intrinsic-height:auto_40rem] [content-visibility:auto]", room, className)}>
      {value ? <value.default playing={seen} headingLevel={headingLevel} /> : !near ? <div className="absolute inset-0 bg-muted/50" /> : <NotHere part="app" failed={failed} again={again} className="absolute inset-0 pb-72" />}
    </div>
  )
}

export function useInSight(ref: React.RefObject<HTMLElement | null>, threshold = 0.4) {
  const [seen, setSeen] = React.useState(false)
  React.useEffect(() => {
    // Out of sight and back at once comes as one call: the last word counts.
    const eye = new IntersectionObserver((entries) => setSeen(entries.at(-1)!.isIntersecting), { threshold })
    eye.observe(ref.current!)
    return () => eye.disconnect()
  }, [ref, threshold])
  return seen
}
