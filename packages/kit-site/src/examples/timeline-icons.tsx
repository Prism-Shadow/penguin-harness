import { FileTextIcon, ListChecksIcon, ShieldCheckIcon, TextCursorInputIcon } from "lucide-react"

import {
  StatusIcon,
  Timeline,
  TimelineContent,
  TimelineHeader,
  TimelineIndicator,
  TimelineItem,
  TimelineTime,
  TimelineTitle,
} from "@prismshadow/penguin-kit"

import { sessionClock, sessions } from "../blocks/demo-data"

// Today's sessions on the penguin-harness and docs projects, oldest first.
export function TimelineIcons() {
  return (
    <Timeline className="w-full max-w-md">
      <TimelineItem>
        <TimelineIndicator>
          <ShieldCheckIcon />
        </TimelineIndicator>
        <TimelineContent>
          <TimelineHeader>
            <TimelineTitle>Nightly dependency audit</TimelineTitle>
            <TimelineTime>{sessionClock(sessions.dependencyAudit, "en")}</TimelineTime>
          </TimelineHeader>
        </TimelineContent>
      </TimelineItem>
      <TimelineItem>
        <TimelineIndicator>
          <ListChecksIcon />
        </TimelineIndicator>
        <TimelineContent>
          <TimelineHeader>
            <TimelineTitle>Release checklist for 0.3</TimelineTitle>
            <TimelineTime>{sessionClock(sessions.releaseChecklist, "en")}</TimelineTime>
          </TimelineHeader>
        </TimelineContent>
      </TimelineItem>
      <TimelineItem>
        <TimelineIndicator>
          <FileTextIcon />
        </TimelineIndicator>
        <TimelineContent>
          <TimelineHeader>
            <TimelineTitle>Draft release notes for 0.3</TimelineTitle>
            <TimelineTime>{sessionClock(sessions.releaseNotes, "en")}</TimelineTime>
          </TimelineHeader>
        </TimelineContent>
      </TimelineItem>
      <TimelineItem>
        <TimelineIndicator>
          <StatusIcon status="running" />
        </TimelineIndicator>
        <TimelineContent>
          <TimelineHeader>
            <TimelineTitle className="flex items-center gap-1.5">
              <TextCursorInputIcon className="size-3.5" /> Migrate settings forms to Field
            </TimelineTitle>
            <TimelineTime>{sessionClock(sessions.migrate, "en")}</TimelineTime>
          </TimelineHeader>
        </TimelineContent>
      </TimelineItem>
    </Timeline>
  )
}
