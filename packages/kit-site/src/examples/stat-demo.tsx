import { CoinsIcon, MessageSquareIcon, TimerIcon } from "lucide-react"

import {
  Stat,
  StatDescription,
  StatGroup,
  StatLabel,
  StatUnit,
  StatValue,
} from "@prismshadow/penguin-kit"

export function StatDemo() {
  return (
    <StatGroup className="w-full max-w-2xl [--stat-min:10rem]">
      <Stat variant="outline">
        <StatLabel>
          <MessageSquareIcon />
          Sessions
        </StatLabel>
        <StatValue>128</StatValue>
        <StatDescription>12 more than last week</StatDescription>
      </Stat>
      <Stat variant="outline">
        <StatLabel>
          <CoinsIcon />
          Spend
        </StatLabel>
        <StatValue>
          $42.10<StatUnit>of $50</StatUnit>
        </StatValue>
        <StatDescription>Resets Monday at 00:00</StatDescription>
      </Stat>
      <Stat variant="outline">
        <StatLabel>
          <TimerIcon />
          Median run
        </StatLabel>
        <StatValue>
          4.2<StatUnit>min</StatUnit>
        </StatValue>
        <StatDescription>Across all machines</StatDescription>
      </Stat>
    </StatGroup>
  )
}
