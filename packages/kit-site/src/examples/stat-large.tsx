import {
  Segmented,
  SegmentedItem,
  Stat,
  StatAction,
  StatDescription,
  StatLabel,
  StatUnit,
  StatValue,
} from "@prismshadow/penguin-kit"

export default function StatLarge() {
  return (
    <Stat size="lg" className="w-full max-w-lg">
      <StatLabel>Last 7 days</StatLabel>
      <StatValue>
        $52.30
        <StatUnit>20% more than the 7 days before</StatUnit>
      </StatValue>
      <StatAction>
        <Segmented size="sm" defaultValue="cost" aria-label="Measure">
          <SegmentedItem value="cost">Cost</SegmentedItem>
          <SegmentedItem value="tokens">Tokens</SegmentedItem>
        </Segmented>
      </StatAction>
      <StatDescription>2,212 requests, 99% succeeded</StatDescription>
    </Stat>
  )
}
