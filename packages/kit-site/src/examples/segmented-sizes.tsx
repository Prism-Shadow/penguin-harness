import { Segmented, SegmentedItem } from "@prismshadow/penguin-kit"

export default function SegmentedSizes() {
  return (
    <div className="flex flex-col items-center gap-4">
      {(["sm", "default", "lg"] as const).map((size) => (
        <Segmented key={size} size={size} defaultValue="day" aria-label="Range">
          <SegmentedItem value="day">Day</SegmentedItem>
          <SegmentedItem value="week">Week</SegmentedItem>
          <SegmentedItem value="month">Month</SegmentedItem>
        </Segmented>
      ))}
    </div>
  )
}
