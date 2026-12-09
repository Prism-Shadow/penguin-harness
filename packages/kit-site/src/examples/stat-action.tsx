import { TrendingUpIcon } from "lucide-react"

import {
  Badge,
  Stat,
  StatAction,
  StatDescription,
  StatLabel,
  StatValue,
} from "@prismshadow/penguin-kit"

export function StatActionDemo() {
  return (
    <Stat variant="outline" className="w-full max-w-xs">
      <StatLabel>Tokens</StatLabel>
      <StatValue>18.4M</StatValue>
      <StatAction>
        <Badge variant="outline">
          <TrendingUpIcon />
          +12.5%
        </Badge>
      </StatAction>
      <StatDescription className="flex flex-col gap-1.5">
        <span className="text-foreground font-medium">Up 2M on last period</span>
        <span>Input and output, all models</span>
      </StatDescription>
    </Stat>
  )
}
