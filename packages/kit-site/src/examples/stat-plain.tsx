import { Stat, StatLabel, StatValue, formatTokenCount } from "@prismshadow/penguin-kit"

import { week } from "../blocks/demo-data"

// The last 7 days' tokens, split into what went in and what came out.
const input = week.daily.reduce((a, d) => a + d.input, 0) * 1000
const output = week.daily.reduce((a, d) => a + d.output, 0) * 1000

export function StatPlain() {
  return (
    <div className="grid w-full max-w-sm grid-cols-2 gap-10">
      <Stat>
        <StatLabel>Input tokens</StatLabel>
        <StatValue>{formatTokenCount(input)}</StatValue>
      </Stat>
      <Stat>
        <StatLabel>Output tokens</StatLabel>
        <StatValue>{formatTokenCount(output)}</StatValue>
      </Stat>
    </div>
  )
}
