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

import { migrateEvents, sessionChanges, sessionClock, sessions, todayISO } from "../blocks/demo-data"

// The Field migration so far: it is still running.
const changes = sessionChanges(sessions.migrate)
const events = [
  { id: "started", title: "Session started", time: sessionClock(sessions.migrate, "en"), description: "Claude Opus 5.5 on build-box-02." },
  {
    id: "test",
    title: <>Asked to run <code className="font-mono">pnpm test</code></>,
    time: migrateEvents.askedToTest,
    description: "Approved by Mia Lin.",
  },
  {
    id: "files",
    title: `Changed ${changes.files} files`,
    time: migrateEvents.changedFiles,
    description: `+${changes.added} −${changes.removed}`,
  },
]

export function TimelineDemo() {
  return (
    <Timeline className="w-full max-w-md">
      {events.map((event) => (
        <TimelineItem key={event.id}>
          <TimelineIndicator />
          <TimelineContent>
            <TimelineHeader>
              <TimelineTitle>{event.title}</TimelineTitle>
              <TimelineTime dateTime={`${todayISO}T${event.time}`}>{event.time}</TimelineTime>
            </TimelineHeader>
            {event.description ? <TimelineDescription>{event.description}</TimelineDescription> : null}
          </TimelineContent>
        </TimelineItem>
      ))}
    </Timeline>
  )
}
