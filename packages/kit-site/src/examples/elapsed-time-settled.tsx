import { ElapsedTime } from "@prismshadow/penguin-kit"

import { testRun, toolDurationsMs } from "../blocks/demo-data"

const calls = [
  { name: "Read", code: "package.json", ms: toolDurationsMs.readPackageJson },
  { name: "Ran", code: testRun.command, ms: testRun.seconds * 1000 },
  { name: "Built the site", ms: toolDurationsMs.buildSite },
  { name: "Indexed the repository", ms: toolDurationsMs.indexRepository },
]

export function ElapsedTimeSettled() {
  return (
    <ul className="flex w-full max-w-xs flex-col gap-2 text-sm">
      {calls.map((call) => (
        <li key={call.name} className="flex items-center justify-between gap-4">
          <span>
            {call.name}
            {call.code && <> <code className="font-mono">{call.code}</code></>}
          </span>
          <ElapsedTime startTime={0} endTime={call.ms} className="text-muted-foreground text-xs" />
        </li>
      ))}
    </ul>
  )
}
