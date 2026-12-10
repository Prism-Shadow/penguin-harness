import {
  Timeline,
  TimelineContent,
  TimelineDescription,
  TimelineHeader,
  TimelineIndicator,
  TimelineItem,
  TimelineTime,
  TimelineTitle,
} from "@prismshadow/penguin-kit"

const events = [
  { title: "Session started", time: "09:41", description: "Claude Opus 5.5 on build-box-02." },
  { title: "Asked to run pnpm test", time: "09:44", description: "Approved by Mia Lin." },
  { title: "Opened a pull request", time: "10:02", description: "#4821 Keep the composer’s draft when switching sessions." },
  { title: "Session finished", time: "10:05" },
]

export function TimelineDemo() {
  return (
    <Timeline className="w-full max-w-md">
      {events.map((event) => (
        <TimelineItem key={event.title}>
          <TimelineIndicator />
          <TimelineContent>
            <TimelineHeader>
              <TimelineTitle>{event.title}</TimelineTitle>
              <TimelineTime dateTime={`2026-12-09T${event.time}`}>{event.time}</TimelineTime>
            </TimelineHeader>
            {event.description ? <TimelineDescription>{event.description}</TimelineDescription> : null}
          </TimelineContent>
        </TimelineItem>
      ))}
    </Timeline>
  )
}
