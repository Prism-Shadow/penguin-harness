import { ScrollArea } from "@prismshadow/penguin-kit"

const sessions = Array.from({ length: 16 }, (_, i) => `Session ${i + 1}`)

export function ScrollAreaFade() {
  return (
    <ScrollArea className="h-64 w-56 rounded-xl border *:data-[slot=scroll-area-viewport]:scroll-fade">
      <ul className="flex flex-col p-1.5 text-sm">
        {sessions.map((s) => (
          <li key={s} className="rounded-md px-2.5 py-1.5">
            {s}
          </li>
        ))}
      </ul>
    </ScrollArea>
  )
}
