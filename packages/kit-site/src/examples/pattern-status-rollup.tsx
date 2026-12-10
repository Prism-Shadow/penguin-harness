import { Status, type RunStatus } from "@prismshadow/penguin-kit"

const sessions: { name: string; status: RunStatus; word: string }[] = [
  { name: "Fix flaky e2e in session list", status: "pending", word: "Waiting for approval" },
  { name: "Migrate settings forms to Field", status: "running", word: "Running" },
  { name: "Draft release notes for 0.3", status: "success", word: "Done" },
]

// The most urgent state first: a group shows the first of these that any of its sessions is in.
const urgency: RunStatus[] = ["pending", "error", "warning", "running", "stopped", "success", "idle"]

export function PatternStatusRollup() {
  const top = urgency.find((s) => sessions.some((x) => x.status === s)) ?? "idle"
  const count = sessions.filter((s) => s.status === top).length
  return (
    <div className="w-full max-w-sm rounded-xl border text-sm">
      <div className="flex items-center justify-between gap-3 border-b px-3 py-2">
        <span className="font-medium">penguin-harness</span>
        <Status status={top}>{top === "pending" ? `${count} waiting for approval` : undefined}</Status>
      </div>
      <ul>
        {sessions.map((s) => (
          <li key={s.name} className="flex items-center justify-between gap-3 border-b py-2 pr-3 pl-6 last:border-b-0">
            <span className="min-w-0 truncate">{s.name}</span>
            <Status status={s.status}>{s.word}</Status>
          </li>
        ))}
      </ul>
    </div>
  )
}
