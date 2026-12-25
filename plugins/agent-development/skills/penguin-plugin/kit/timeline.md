# Timeline

Events in order on a rail, and spans of time laid out in lanes.

Import from `@prismshadow/penguin-kit`: `Timeline`, `TimelineItem`, `TimelineIndicator`, `TimelineContent`, `TimelineHeader`, `TimelineTitle`, `TimelineTime`, `TimelineDescription`, `TimelineLanes`, `TimelineLane`, `TimelineLaneLabel`, `TimelineLaneTrack`, `TimelineBar`, `TimelineTick`, `timelineBarVariants`.

## Props

- **TimelineBar** `variant?: "default" | "destructive" | "live" | "range" | "secondary" | "success" | "warning"`, `start: number`, `end: number`
- **TimelineTick** `at: number`

## Usage

```tsx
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
```

```tsx
<Timeline>
  <TimelineItem>
    <TimelineIndicator />
    <TimelineContent>
      <TimelineHeader>
        <TimelineTitle>Session started</TimelineTitle>
        <TimelineTime>11:02</TimelineTime>
      </TimelineHeader>
      <TimelineDescription>Claude Opus 5.5 on build-box-02.</TimelineDescription>
    </TimelineContent>
  </TimelineItem>
</Timeline>
```

## Composition

```text
Timeline
└── TimelineItem
    ├── TimelineIndicator
    └── TimelineContent
        ├── TimelineHeader
        │   ├── TimelineTitle
        │   └── TimelineTime
        └── TimelineDescription

TimelineLanes
└── TimelineLane
    ├── TimelineLaneLabel
    └── TimelineLaneTrack
        ├── TimelineBar
        └── TimelineTick
```

An empty `TimelineIndicator` draws a dot.
