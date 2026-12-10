import { ScrollArea, ScrollBar } from "@prismshadow/penguin-kit"

// The three machines, one card each: wider together than the area, so it scrolls sideways.
const machines = [
  { name: "This Mac", detail: "Online · 2 sessions" },
  { name: "build-box-02", detail: "Online · 2 sessions" },
  { name: "gpu-runner", detail: "Offline · last seen 2 days ago" },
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
