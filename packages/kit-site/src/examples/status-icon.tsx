import { StatusIcon } from "@prismshadow/penguin-kit"

const runs = [
  { title: "Run unit tests", status: "success" },
  { title: "Build the desktop app", status: "running" },
  { title: "Publish to the stable channel", status: "pending" },
  { title: "Notify the release channel", status: "idle" },
] as const

export function StatusIconDemo() {
  return (
    <ul className="flex w-full max-w-xs flex-col gap-2 text-sm">
      {runs.map((run) => (
        <li key={run.title} className="flex items-center gap-2">
          <StatusIcon status={run.status} />
          {run.title}
        </li>
      ))}
    </ul>
  )
}
