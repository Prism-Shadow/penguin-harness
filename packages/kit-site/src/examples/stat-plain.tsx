import { Stat, StatLabel, StatUnit, StatValue } from "@prismshadow/penguin-kit"

export function StatPlain() {
  return (
    <div className="grid w-full max-w-sm grid-cols-2 gap-10">
      <Stat>
        <StatLabel>Input tokens</StatLabel>
        <StatValue>1.84M</StatValue>
      </Stat>
      <Stat>
        <StatLabel>Cache hit rate</StatLabel>
        <StatValue>
          92<StatUnit>%</StatUnit>
        </StatValue>
      </Stat>
    </div>
  )
}
