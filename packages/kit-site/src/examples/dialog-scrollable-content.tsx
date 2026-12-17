import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@prismshadow/penguin-kit"

const notes = [
  "Chats resume where they stopped after the app restarts.",
  "Approvals show the full command, with its working directory above it.",
  "The model picker groups models by provider and shows each context window.",
  "Diffs open beside the conversation instead of in a new tab.",
  "Token usage updates while a run streams, not only when it ends.",
  "A machine that goes offline keeps its chats; they continue when it is back.",
  "Search finds chats by file name as well as by title.",
  "Every shortcut is listed under Help > Keyboard shortcuts.",
  "Budgets can be set per session as well as per project.",
  "A failed tool call shows its exit code and the last lines of its output.",
  "Archived chats keep their files and can be restored from the sidebar.",
  "The terminal in the Dock follows the chat’s working directory.",
  "Pinned chats stay at the top of the list across restarts.",
  "Notifications group by chat, so one busy run no longer floods the list.",
]

export function DialogScrollableContent() {
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="outline" />}>
        Read the release notes
      </DialogTrigger>
      <DialogContent className="max-h-[min(30rem,calc(100dvh-2rem))]">
        <DialogHeader>
          <DialogTitle>Release notes</DialogTitle>
        </DialogHeader>
        <DialogBody>
          {notes.map((note) => (
            <p key={note} className="mb-4 leading-normal last:mb-0">
              {note}
            </p>
          ))}
        </DialogBody>
      </DialogContent>
    </Dialog>
  )
}
