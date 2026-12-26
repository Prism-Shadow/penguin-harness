import { StatusIcon } from "@prismshadow/penguin-kit"

// Four sessions, newest first; each line says its state, so the icon needs no label.
const runs = [
  { title: "Fix flaky e2e in session list is waiting for you", status: "pending" },
  { title: "Migrate settings forms to Field is running", status: "running" },
  { title: "Draft release notes for 0.3 is done", status: "success" },
  { title: "Bump Base UI to 1.6 failed yesterday", status: "error" },
] as const

export function StatusIconDemo() {
  return (
    <ul className="flex w-full max-w-xs flex-col gap-2 text-sm">
      {runs.map((run) => (
        <li key={run.title} className="flex items-start gap-2">
          <StatusIcon status={run.status} className="h-lh shrink-0" />
          {run.title}
        </li>
      ))}
    </ul>
  )
}
