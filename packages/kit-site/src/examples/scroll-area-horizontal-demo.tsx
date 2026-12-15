import { ScrollArea, ScrollBar } from "@prismshadow/penguin-kit"

import { machines as demoMachines } from "../blocks/demo-data"

// The three machines, one card each: wider together than the area, so it scrolls sideways.
const machines = [
  { name: "This machine", detail: `Online · ${demoMachines.local.sessions} sessions` },
  { name: demoMachines.buildBox.name, detail: `Online · ${demoMachines.buildBox.sessions} sessions` },
  { name: demoMachines.gpuRunner.name, detail: "Offline · last seen 2 days ago" },
]

export function ScrollAreaHorizontalDemo() {
  return (
    <ScrollArea className="w-full max-w-96 rounded-md border whitespace-nowrap">
      <div className="flex w-max space-x-4 p-4">
        {machines.map((machine) => (
          <figure key={machine.name} className="shrink-0">
            <div className="flex aspect-[4/3] w-60 flex-col justify-end rounded-md bg-muted p-3">
              <span className="text-sm font-medium">{machine.name}</span>
            </div>
            <figcaption className="pt-2 text-xs text-muted-foreground">{machine.detail}</figcaption>
          </figure>
        ))}
      </div>
      <ScrollBar orientation="horizontal" />
    </ScrollArea>
  )
}
