import {
  Stat,
  StatDescription,
  StatLabel,
  StatUnit,
  StatValue,
} from "@prismshadow/penguin-kit"

export default function StatLarge() {
  return (
    <Stat size="lg">
      <StatLabel>Last 7 days</StatLabel>
      <StatValue>
        $52.30
        <StatUnit>20% more than the 7 days before</StatUnit>
      </StatValue>
      <StatDescription>2,212 requests, 99% succeeded</StatDescription>
    </Stat>
  )
}
