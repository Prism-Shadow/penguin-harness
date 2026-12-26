import { Skeleton, Stat, StatDescription, StatGroup, StatLabel, StatValue } from "@prismshadow/penguin-kit"

function Requests({ count, note }: { count: string; note: string }) {
  return (
    <Stat variant="outline">
      <StatLabel>Requests</StatLabel>
      <StatValue>{count}</StatValue>
      <StatDescription>{note}</StatDescription>
    </Stat>
  )
}

export default function SkeletonContent() {
  return (
    <StatGroup columns={2} className="w-full max-w-sm">
      <Requests count="1,204" note="12 in the last hour" />
      <Skeleton className="rounded-xl">
        <Requests count="1,000" note="10 in the last hour" />
      </Skeleton>
    </StatGroup>
  )
}
