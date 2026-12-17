import { Status, StatusDot } from "@prismshadow/penguin-kit"

import { machines as demoMachines, machineStatus } from "../blocks/demo-data"

const machines = [
  { name: "This machine", online: demoMachines.local.online },
  { name: demoMachines.buildBox.name, online: demoMachines.buildBox.online },
  { name: demoMachines.gpuRunner.name, online: demoMachines.gpuRunner.online },
]

export function StatusDotDemo() {
  return (
    <div className="flex w-full max-w-xs flex-col gap-4">
      <ul className="flex flex-col gap-2 text-sm">
        {machines.map((machine) => (
          <li key={machine.name} className="flex items-center justify-between gap-3">
            {machine.name}
            <Status variant="dot" status={machineStatus(machine.online)}>
              {machine.online ? "Online" : "Offline"}
            </Status>
          </li>
        ))}
      </ul>
      {/* The session with a reply you haven't read. */}
      <div className="flex items-center gap-2 text-sm">
        <span className="min-w-0 truncate">
          Investigate why the Windows installer leaves an empty program folder behind after an upgrade from 0.2.18
        </span>
        <StatusDot status="idle" aria-label="New reply" className="ms-auto shrink-0 text-foreground" />
      </div>
    </div>
  )
}
