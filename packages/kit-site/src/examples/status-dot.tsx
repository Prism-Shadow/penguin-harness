import { Status, StatusDot } from "@prismshadow/penguin-kit"

const machines = [
  { name: "This Mac", status: "success", word: "Online" },
  { name: "build-box-02", status: "running", word: "Syncing" },
  { name: "gpu-runner", status: "idle", word: "Offline" },
] as const

export function StatusDotDemo() {
  return (
    <div className="flex w-full max-w-xs flex-col gap-4">
      <ul className="flex flex-col gap-2 text-sm">
        {machines.map((machine) => (
          <li key={machine.name} className="flex items-center justify-between gap-3">
            {machine.name}
            <Status variant="dot" status={machine.status}>
              {machine.word}
            </Status>
          </li>
        ))}
      </ul>
      <div className="flex items-center gap-2 text-sm">
        Fix flaky e2e in session list
        <StatusDot status="idle" aria-label="New reply" className="ms-auto text-foreground" />
      </div>
    </div>
  )
}
