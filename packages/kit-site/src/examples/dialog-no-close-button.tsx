import { Button } from "@prismshadow/penguin-kit"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@prismshadow/penguin-kit"

export function DialogNoCloseButton() {
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="outline" />}>
        Install update
      </DialogTrigger>
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>Installing update</DialogTitle>
          <DialogDescription>The app restarts when it finishes.</DialogDescription>
        </DialogHeader>
      </DialogContent>
    </Dialog>
  )
}
