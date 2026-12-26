import { Segmented, SegmentedItem } from "@prismshadow/penguin-kit"

export default function SegmentedDemo() {
  return (
    <Segmented defaultValue="system" aria-label="Theme">
      <SegmentedItem value="light">Light</SegmentedItem>
      <SegmentedItem value="dark">Dark</SegmentedItem>
      <SegmentedItem value="system">System</SegmentedItem>
    </Segmented>
  )
}
