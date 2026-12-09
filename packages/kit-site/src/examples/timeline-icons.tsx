import { GitCommitHorizontalIcon, GitPullRequestIcon, RocketIcon, TagIcon } from "lucide-react"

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

export function TimelineIcons() {
  return (
    <Timeline className="w-full max-w-md">
      <TimelineItem>
        <TimelineIndicator>
          <GitCommitHorizontalIcon />
        </TimelineIndicator>
        <TimelineContent>
          <TimelineHeader>
            <TimelineTitle>12 commits pushed</TimelineTitle>
            <TimelineTime>Dec 6</TimelineTime>
          </TimelineHeader>
        </TimelineContent>
      </TimelineItem>
      <TimelineItem>
        <TimelineIndicator>
          <GitPullRequestIcon />
        </TimelineIndicator>
        <TimelineContent>
          <TimelineHeader>
            <TimelineTitle>Release pull request merged</TimelineTitle>
            <TimelineTime>Dec 7</TimelineTime>
          </TimelineHeader>
        </TimelineContent>
      </TimelineItem>
      <TimelineItem>
        <TimelineIndicator>
          <TagIcon />
        </TimelineIndicator>
        <TimelineContent>
          <TimelineHeader>
            <TimelineTitle>Tagged v0.3.0</TimelineTitle>
            <TimelineTime>Dec 8</TimelineTime>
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
              <RocketIcon className="size-3.5" /> Publishing to the stable channel
            </TimelineTitle>
            <TimelineTime>Now</TimelineTime>
          </TimelineHeader>
        </TimelineContent>
      </TimelineItem>
    </Timeline>
  )
}
