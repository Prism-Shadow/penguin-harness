import { UsageBar, UsageBarLegend, UsageBarTrack } from "@prismshadow/penguin-kit"

export default function UsageBarColors() {
  return (
    <UsageBar
      className="max-w-md"
      label="Context window"
      max={200000}
      items={[
        { key: "system", label: "System prompt", value: 6200, display: "6.2k", color: "var(--muted-foreground)" },
        { key: "tools", label: "Tools", value: 14800, display: "14.8k", color: "var(--chart-2)" },
        { key: "messages", label: "Messages", value: 71000, display: "71k", color: "var(--chart-1)" },
      ]}
    >
      <UsageBarTrack />
      <UsageBarLegend />
    </UsageBar>
  )
}
