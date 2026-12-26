import { AlertCircleIcon } from "lucide-react"

import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@prismshadow/penguin-kit"

import { machines } from "../blocks/demo-data"

export default function AlertDestructive() {
  return (
    <Alert variant="destructive" className="max-w-md">
      <AlertCircleIcon />
      <AlertTitle>{`Couldn’t reach ${machines.gpuRunner.name}`}</AlertTitle>
      <AlertDescription>
        Check that the machine is on and try again.
      </AlertDescription>
    </Alert>
  )
}
