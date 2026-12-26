import { UsageBar, UsageBarLegend, UsageBarTrack } from "@prismshadow/penguin-kit"

const storage = [
  { key: "sessions", label: "Sessions", value: 18.4, display: "18.4 GB" },
  { key: "models", label: "Models", value: 9.1, display: "9.1 GB" },
  { key: "worktrees", label: "Worktrees", value: 4.7, display: "4.7 GB" },
  { key: "logs", label: "Logs", value: 1.2, display: "1.2 GB" },
  { key: "cache", label: "Cache", value: 0.08, display: "80 MB" },
]

export default function UsageBarDemo() {
  return (
    <div className="flex w-full max-w-md flex-col gap-2">
      <div className="flex items-baseline justify-between text-sm">
        <span className="font-medium">Storage</span>
        <span className="text-muted-foreground tabular-nums">33.5 GB of 64 GB</span>
      </div>
      <UsageBar items={storage} max={64} label="Storage used">
        <UsageBarTrack />
        <UsageBarLegend />
      </UsageBar>
    </div>
  )
}
