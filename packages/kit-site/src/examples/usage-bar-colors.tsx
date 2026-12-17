import { UsageBar, UsageBarLegend, UsageBarTrack } from "@prismshadow/penguin-kit"

import { composerContext as context } from "../blocks/demo-data"

// Claude Opus 5.5's context window, as the composer shows it.
export default function UsageBarColors() {
  return (
    <UsageBar
      className="max-w-md"
      label="Context window"
      max={context.max}
      items={[
        { key: "system", label: "System prompt", value: context.system, display: "1.6K", color: "var(--muted-foreground)" },
        { key: "tools", label: "Tools", value: context.tools, display: "9.8K", color: "var(--chart-2)" },
        { key: "messages", label: "Messages", value: context.messages, display: "31.2K", color: "var(--chart-1)" },
      ]}
    >
      <UsageBarTrack />
      <UsageBarLegend />
    </UsageBar>
  )
}
