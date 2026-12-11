import { CheckCircle2Icon, InfoIcon } from "lucide-react"

import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@prismshadow/penguin-kit"

export default function AlertDemo() {
  return (
    <div className="grid w-full max-w-md items-start gap-4">
      <Alert>
        <CheckCircle2Icon />
        <AlertTitle>Session finished</AlertTitle>
        <AlertDescription>
          “Draft release notes for 0.3” is ready to review.
        </AlertDescription>
      </Alert>
      <Alert>
        <InfoIcon />
        <AlertTitle>A newer model is available</AlertTitle>
        <AlertDescription>
          New sessions in this Project use it. Running sessions keep their
          model.
        </AlertDescription>
      </Alert>
    </div>
  )
}
