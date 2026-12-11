import { Button } from "@prismshadow/penguin-kit"
import {
  Dialog,
  DialogContent,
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
  "Budgets can be set per session as well as per project.",
  "A failed tool call shows its exit code and the last lines of its output.",
  "Archived sessions keep their files and can be restored from the sidebar.",
  "The terminal in the Dock follows the session’s working directory.",
  "Pinned sessions stay at the top of the list across restarts.",
  "Notifications group by session, so one busy run no longer floods the list.",
]

export function DialogScrollableContent() {
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="outline" />}>
        Read the release notes
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Release notes</DialogTitle>
        </DialogHeader>
        <div
          tabIndex={0}
          role="region"
          aria-label="Release notes"
          className="-mx-4 no-scrollbar max-h-[50vh] overflow-y-auto rounded-md px-4 outline-none scroll-hint-b [--scroll-hint-pad-x:--spacing(4)] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        >
          {notes.map((note) => (
            <p key={note} className="mb-4 leading-normal">
              {note}
            </p>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  )
}
