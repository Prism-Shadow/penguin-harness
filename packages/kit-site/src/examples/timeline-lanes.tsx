import {
  TimelineBar,
  TimelineLane,
  TimelineLaneLabel,
  TimelineLaneTrack,
  TimelineLanes,
  TimelineTick,
} from "@prismshadow/penguin-kit"

import { bumpViteTools as lanes } from "../blocks/demo-data"

// The Vite bump's first 90 seconds: which tool ran when.
const total = 90 // seconds

export function TimelineLanesDemo() {
  return (
    <TimelineLanes className="w-full max-w-xl">
      {lanes.map((lane) => (
        <TimelineLane key={lane.name}>
          <TimelineLaneLabel className="font-mono">{lane.name}</TimelineLaneLabel>
          <TimelineLaneTrack>
            {lane.spans.map((span) => (
              <TimelineBar
                key={span.from}
                start={span.from / total}
                end={span.to / total}
                variant={"variant" in span ? span.variant : "default"}
                aria-label={`${lane.name} for ${span.to - span.from}s`}
                title={`${lane.name} for ${span.to - span.from}s`}
              />
            ))}
          </TimelineLaneTrack>
        </TimelineLane>
      ))}
      <TimelineLane>
        <TimelineLaneLabel />
        <TimelineLaneTrack>
          {[0, 30, 60, 90].map((s) => (
            <TimelineTick key={s} at={s / total}>
              {s}s
            </TimelineTick>
          ))}
        </TimelineLaneTrack>
      </TimelineLane>
    </TimelineLanes>
  )
}
