import { TrendingUpIcon } from "lucide-react"

import {
  Badge,
  Stat,
  StatAction,
  StatDescription,
  StatLabel,
  StatValue,
  formatTokenCount,
} from "@prismshadow/penguin-kit"

import { month, percentChange } from "../blocks/demo-data"

const upM = Math.round((month.tokens - month.previous.tokens) / 1_000_000)

export function StatActionDemo() {
  return (
    <Stat variant="outline" className="w-full max-w-xs">
      <StatLabel>Tokens</StatLabel>
      <StatValue>{formatTokenCount(month.tokens)}</StatValue>
      <StatAction>
        <Badge variant="outline">
          <TrendingUpIcon />
          {percentChange(month.tokens, month.previous.tokens)}
        </Badge>
      </StatAction>
      <StatDescription className="flex flex-col gap-1.5">
        <span className="text-foreground font-medium">{`Up ${upM}M on last month`}</span>
        <span>Input and output, all models</span>
      </StatDescription>
    </Stat>
  )
}
