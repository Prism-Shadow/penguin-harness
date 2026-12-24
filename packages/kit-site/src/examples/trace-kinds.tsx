"use client"

import { BrainIcon, MessageSquareTextIcon, SquareTerminalIcon } from "lucide-react"

import {
  Timeline,
  TimelineBar,
  TimelineLane,
  TimelineLaneLabel,
  TimelineLaneTrack,
  Trace,
  TraceIcon,
  TraceLine,
  TraceMeta,
  TraceTarget,
  TraceTitle,
} from "@prismshadow/penguin-kit"

const steps = [
  { title: "Thinking", target: "Which file holds the tide table?", time: "2.1s", kind: 4, icon: BrainIcon, fill: "bg-kind-4", start: 0, end: 0.3 },
  { title: "Run command", target: "ls data/tides", time: "1.4s", kind: 1, icon: SquareTerminalIcon, fill: "bg-kind-1", start: 0.3, end: 0.5 },
  { title: "Reply", target: "The table is in data/tides/2026.csv.", time: "3.5s", kind: 6, icon: MessageSquareTextIcon, fill: "bg-kind-6", start: 0.5, end: 1 },
] as const

export function TraceKinds() {
  return (
    <div className="flex w-full max-w-md flex-col gap-6 py-6">
      <Timeline>
        <TimelineLane>
          <TimelineLaneLabel>Turn 1</TimelineLaneLabel>
          <TimelineLaneTrack>
            {steps.map((step) => (
              <TimelineBar key={step.title} start={step.start} end={step.end} className={step.fill} />
            ))}
          </TimelineLaneTrack>
        </TimelineLane>
      </Timeline>
      <Trace>
        {steps.map((step) => (
          <TraceLine key={step.title}>
            <TraceIcon kind={step.kind}>
              <step.icon />
            </TraceIcon>
            <TraceTitle>{step.title}</TraceTitle>
            <TraceTarget>{step.target}</TraceTarget>
            <TraceMeta>{step.time}</TraceMeta>
          </TraceLine>
        ))}
      </Trace>
    </div>
  )
}
