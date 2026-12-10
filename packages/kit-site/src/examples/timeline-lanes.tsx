import {
  TimelineBar,
  TimelineLane,
  TimelineLaneLabel,
  TimelineLaneTrack,
  TimelineLanes,
  TimelineTick,
} from "@prismshadow/penguin-kit"

const total = 90 // seconds
const lanes = [
  { name: "plan", spans: [{ from: 0, to: 6, variant: "secondary" as const }] },
  { name: "read_file", spans: [{ from: 6, to: 9 }, { from: 31, to: 33 }] },
  { name: "bash", spans: [{ from: 10, to: 28 }, { from: 52, to: 61, variant: "destructive" as const }] },
  { name: "edit_file", spans: [{ from: 34, to: 50 }] },
  { name: "subagent", spans: [{ from: 62, to: 90, variant: "live" as const }] },
]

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
