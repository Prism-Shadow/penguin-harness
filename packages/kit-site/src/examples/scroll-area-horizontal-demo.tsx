import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
  ScrollArea,
  ScrollBar,
} from "@prismshadow/penguin-kit"

import { machines as demoMachines } from "../blocks/demo-data"

// The three machines, one card each: wider together than the area, so it scrolls sideways.
const machines = [
  { name: "This machine", detail: `Online · ${demoMachines.local.sessions} chats` },
  { name: demoMachines.buildBox.name, detail: `Online · ${demoMachines.buildBox.sessions} chats` },
  { name: demoMachines.gpuRunner.name, detail: "Offline · last seen 2 days ago" },
]

export function ScrollAreaHorizontalDemo() {
  return (
    <ScrollArea className="w-full max-w-96">
      <div className="flex w-max gap-4 p-1 pb-4">
        {machines.map((machine) => (
          <Card key={machine.name} size="sm" className="w-60">
            <CardHeader>
              <CardTitle>{machine.name}</CardTitle>
              <CardDescription>{machine.detail}</CardDescription>
            </CardHeader>
          </Card>
        ))}
      </div>
      <ScrollBar orientation="horizontal" />
    </ScrollArea>
  )
}
