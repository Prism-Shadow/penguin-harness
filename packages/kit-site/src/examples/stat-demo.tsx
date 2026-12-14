import { CoinsIcon, MessageSquareIcon, TimerIcon } from "lucide-react"

import {
  Stat,
  StatDescription,
  StatGroup,
  StatLabel,
  StatUnit,
  StatValue,
} from "@prismshadow/penguin-kit"

import { medianRunMin, usd, week, weeklyBudget } from "../blocks/demo-data"

const change = week.sessions - week.previous.sessions

export function StatDemo() {
  return (
    <StatGroup columns={3} className="w-full max-w-2xl [--stat-min:6.5rem]">
      <Stat variant="outline">
        <StatLabel>
          <MessageSquareIcon />
          Sessions
        </StatLabel>
        <StatValue>{week.sessions}</StatValue>
        <StatDescription>
          {change < 0 ? `${-change} fewer than last week` : `${change} more than last week`}
        </StatDescription>
      </Stat>
      <Stat variant="outline">
        <StatLabel>
          <CoinsIcon />
          Spend
        </StatLabel>
        <StatValue>
          {usd(weeklyBudget.spent)}
          <StatUnit>{`of $${weeklyBudget.limit}`}</StatUnit>
        </StatValue>
        <StatDescription>Last 7 days</StatDescription>
      </Stat>
      <Stat variant="outline">
        <StatLabel>
          <TimerIcon />
          Median run
        </StatLabel>
        <StatValue>
          {medianRunMin}
          <StatUnit>min</StatUnit>
        </StatValue>
        <StatDescription>Across all machines</StatDescription>
      </Stat>
    </StatGroup>
  )
}
