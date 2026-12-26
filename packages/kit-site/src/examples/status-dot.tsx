import { Status } from "@prismshadow/penguin-kit"

import { machines as demoMachines, machineStatus } from "../blocks/demo-data"

const machines = [
  { name: "This machine", online: demoMachines.local.online },
  { name: demoMachines.buildBox.name, online: demoMachines.buildBox.online },
  { name: demoMachines.gpuRunner.name, online: demoMachines.gpuRunner.online },
]

export function StatusDotDemo() {
  return (
    <ul className="flex w-full max-w-xs flex-col gap-2 text-sm">
      {machines.map((machine) => (
        <li key={machine.name} className="flex items-center justify-between gap-3">
          {machine.name}
          <Status variant="dot" status={machineStatus(machine.online)}>
            {machine.online ? "Online" : "Offline"}
          </Status>
        </li>
      ))}
    </ul>
  )
}
