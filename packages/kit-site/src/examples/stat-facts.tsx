import {
  Stat,
  StatDescription,
  StatGroup,
  StatLabel,
  StatValue,
} from "@prismshadow/penguin-kit"

export function StatFacts() {
  return (
    <StatGroup columns={2} className="w-full max-w-lg [--stat-gap:--spacing(2.5)]">
      <Stat variant="outline" size="sm">
        <StatLabel>Price per 1M Tokens</StatLabel>
        <StatValue>$5 / $25</StatValue>
        <StatDescription>Cache hits $0.50</StatDescription>
      </Stat>
      <Stat variant="outline" size="sm">
        <StatLabel>Context</StatLabel>
        <StatValue>1M</StatValue>
        <StatDescription>Tokens</StatDescription>
      </Stat>
    </StatGroup>
  )
}
