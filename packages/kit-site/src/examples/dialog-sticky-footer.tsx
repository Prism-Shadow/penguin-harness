import { Button } from "@prismshadow/penguin-kit"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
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

export function DialogStickyFooter() {
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="outline" />}>
        Sticky footer
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>What&apos;s new in 0.3</DialogTitle>
        </DialogHeader>
        <div
          tabIndex={0}
          role="region"
          aria-label="What's new in 0.3"
          className="-mx-4 no-scrollbar max-h-[50vh] overflow-y-auto rounded-md px-4 outline-none scroll-hint-b [--scroll-hint-pad-x:--spacing(4)] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        >
          {notes.map((note) => (
            <p key={note} className="mb-4 leading-normal">
              {note}
            </p>
          ))}
        </div>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>Close</DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
