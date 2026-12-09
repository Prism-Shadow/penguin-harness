import { ElapsedTime } from "@prismshadow/penguin-kit"

const calls = [
  { name: "Read", code: "package.json", ms: 412 },
  { name: "Ran", code: "pnpm test", ms: 12_340 },
  { name: "Built the site", ms: 185_000 },
  { name: "Indexed the repository", ms: 3_840_000 },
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
