import { ArrowDownIcon, ArrowUpIcon, CoinsIcon, GaugeIcon } from "lucide-react"

import { StatChip } from "@prismshadow/penguin-kit"

export function StatChipDemo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <StatChip label="Input tokens">
        <ArrowUpIcon />
        12.4k
      </StatChip>
      <StatChip label="Output tokens">
        <ArrowDownIcon />
        1,208
      </StatChip>
      <StatChip label="Speed">
        <GaugeIcon />
        84 tok/s
      </StatChip>
      <StatChip label="Cost">
        <CoinsIcon />
        $0.31
      </StatChip>
    </div>
  )
}
