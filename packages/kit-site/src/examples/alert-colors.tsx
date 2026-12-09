import { AlertTriangleIcon } from "lucide-react"

import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@prismshadow/penguin-kit"

export default function AlertColors() {
  return (
    <Alert variant="warning" className="max-w-md">
      <AlertTriangleIcon />
      <AlertTitle>Budget 90% used</AlertTitle>
      <AlertDescription>
        Sessions stop at $20 today.
      </AlertDescription>
    </Alert>
  )
}
