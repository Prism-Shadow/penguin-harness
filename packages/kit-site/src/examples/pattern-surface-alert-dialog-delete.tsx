import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
  Button,
} from "@prismshadow/penguin-kit"

import { sessions } from "../blocks/demo-data"

// What deleting demo-data's release-notes session loses.
const { history } = sessions.releaseNotes

export function PatternSurfaceAlertDialogDelete() {
  return (
    <AlertDialog>
      <AlertDialogTrigger render={<Button variant="outline">Delete session</Button>} />
      <AlertDialogContent size="sm">
        <AlertDialogHeader>
          <AlertDialogTitle>Delete “Draft release notes for 0.3”?</AlertDialogTitle>
          <AlertDialogDescription>
            {`Its ${history!.messages} messages and ${history!.checkpoints} checkpoints will be deleted. This can’t be undone.`}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel variant="outline">Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive">Delete</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
