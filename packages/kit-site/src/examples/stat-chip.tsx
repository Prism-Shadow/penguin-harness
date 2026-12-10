import { ArrowDownIcon, ArrowUpIcon, CoinsIcon, GaugeIcon } from "lucide-react"

import { StatChip } from "@prismshadow/penguin-kit"

import { lastReply, lastReplyCost, usd } from "../blocks/demo-data"

export function StatChipDemo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <StatChip label="Input tokens">
        <ArrowUpIcon />
        {`${(lastReply.input / 1000).toFixed(1)}k`}
      </StatChip>
      <StatChip label="Output tokens">
        <ArrowDownIcon />
        {lastReply.output.toLocaleString("en-US")}
      </StatChip>
      <StatChip label="Speed">
        <GaugeIcon />
        {`${lastReply.tokensPerSecond} tok/s`}
      </StatChip>
      <StatChip label="Cost">
        <CoinsIcon />
        {usd(lastReplyCost)}
      </StatChip>
    </div>
  )
}
