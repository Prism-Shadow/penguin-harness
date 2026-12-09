import { AlertCircleIcon } from "lucide-react"

import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@prismshadow/penguin-kit"

export default function AlertDestructive() {
  return (
    <Alert variant="destructive" className="max-w-md">
      <AlertCircleIcon />
      <AlertTitle>Couldn&apos;t reach build-box-02</AlertTitle>
      <AlertDescription>
        Check that the machine is on and try again.
      </AlertDescription>
    </Alert>
  )
}
