import { Button } from "@prismshadow/penguin-kit"
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@prismshadow/penguin-kit"

const notes = [
  "Sessions resume where they stopped after the app restarts.",
  "Approvals show the full command, with its working directory above it.",
  "The model picker groups models by provider and shows each context window.",
  "Diffs open beside the conversation instead of in a new tab.",
  "Token usage updates while a run streams, not only when it ends.",
  "A machine that goes offline keeps its sessions; they continue when it is back.",
  "Search finds sessions by file name as well as by title.",
  "Every shortcut is listed under Help > Keyboard shortcuts.",
]

const SHEET_SIDES = [
  { side: "top", label: "Top" },
  { side: "right", label: "Right" },
  { side: "bottom", label: "Bottom" },
  { side: "left", label: "Left" },
] as const

export default function SheetSide() {
  return (
    <div className="flex flex-wrap gap-2">
      {SHEET_SIDES.map(({ side, label }) => (
        <Sheet key={side}>
          <SheetTrigger render={<Button variant="outline" />}>
            {label}
          </SheetTrigger>
          <SheetContent
            side={side}
            className="data-[side=bottom]:max-h-[50vh] data-[side=top]:max-h-[50vh]"
          >
            <SheetHeader>
              <SheetTitle>Release notes</SheetTitle>
            </SheetHeader>
            <div className="no-scrollbar overflow-y-auto px-4">
              {notes.map((note) => (
                <p key={note} className="mb-2 leading-relaxed">
                  {note}
                </p>
              ))}
            </div>
            <SheetFooter>
              <SheetClose render={<Button variant="outline" />}>
                Close
              </SheetClose>
            </SheetFooter>
          </SheetContent>
        </Sheet>
      ))}
    </div>
  )
}
