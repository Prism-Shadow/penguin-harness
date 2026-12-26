import { MonitorIcon, MoonIcon, SunIcon } from "lucide-react"

import { Segmented, SegmentedItem } from "@prismshadow/penguin-kit"

export default function SegmentedIcons() {
  return (
    <div className="flex flex-col items-center gap-4">
      <Segmented defaultValue="light" aria-label="Theme">
        <SegmentedItem value="light">
          <SunIcon />
          Light
        </SegmentedItem>
        <SegmentedItem value="dark">
          <MoonIcon />
          Dark
        </SegmentedItem>
        <SegmentedItem value="system">
          <MonitorIcon />
          System
        </SegmentedItem>
      </Segmented>
      <Segmented defaultValue="light" aria-label="Theme">
        <SegmentedItem value="light" aria-label="Light">
          <SunIcon />
        </SegmentedItem>
        <SegmentedItem value="dark" aria-label="Dark">
          <MoonIcon />
        </SegmentedItem>
        <SegmentedItem value="system" aria-label="System">
          <MonitorIcon />
        </SegmentedItem>
      </Segmented>
    </div>
  )
}
