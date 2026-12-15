import { Status, type RunStatus } from "@prismshadow/penguin-kit"

// demo-data's sessions, one in each state: running, waiting, failed, done.
const sessions: { name: string; status: RunStatus; word: string }[] = [
  { name: "Migrate settings forms to Field", status: "running", word: "Running" },
  { name: "Fix flaky e2e in session list", status: "pending", word: "Waiting for approval" },
  { name: "Bump Base UI to 1.6", status: "error", word: "Failed" },
  { name: "Draft release notes for 0.3", status: "success", word: "Done" },
]

// The most urgent state first: a group shows the first of these that any of its sessions is in.
const urgency: RunStatus[] = ["pending", "error", "warning", "running", "stopped", "success", "idle"]

export function PatternStatusRollup() {
  const top = urgency.find((s) => sessions.some((x) => x.status === s)) ?? "idle"
  const count = sessions.filter((s) => s.status === top).length
  return (
    <div className="w-full max-w-sm rounded-xl border text-sm">
      <div className="flex min-h-10 items-center justify-between gap-3 border-b px-3 py-2">
        <span className="font-medium">Sessions</span>
        <Status status={top} className="shrink-0">
          {top === "pending" ? `${count} waiting for approval` : undefined}
        </Status>
      </div>
      <ul>
        {sessions.map((s) => (
          <li key={s.name} className="flex min-h-9 items-center justify-between gap-3 border-b px-3 py-2 last:border-b-0">
            <span className="min-w-0 truncate">{s.name}</span>
            <Status status={s.status} className="shrink-0">
              {s.word}
            </Status>
          </li>
        ))}
      </ul>
    </div>
  )
}
