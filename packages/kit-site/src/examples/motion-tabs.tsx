"use client"

import { Segmented, SegmentedItem, Tabs, TabsList, TabsTrigger } from "@prismshadow/penguin-kit"

export function MotionTabs() {
  return (
    <div className="flex flex-col items-center gap-8">
      <Tabs defaultValue="overview">
        <TabsList variant="line" data-motion-target="tabs">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="sessions">Sessions and approvals</TabsTrigger>
          <TabsTrigger value="logs">Logs</TabsTrigger>
        </TabsList>
      </Tabs>
      <Segmented defaultValue="day" aria-label="Range" data-motion-target="segmented">
        <SegmentedItem value="day">Day</SegmentedItem>
        <SegmentedItem value="week">Week</SegmentedItem>
        <SegmentedItem value="month">Month</SegmentedItem>
      </Segmented>
    </div>
  )
}
