import { CheckCircle2Icon } from "lucide-react"

import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@prismshadow/penguin-kit"

export default function AlertBasic() {
  return (
    <Alert className="max-w-md">
      <CheckCircle2Icon />
      <AlertTitle>Machine added</AlertTitle>
      <AlertDescription>
        build-box-02 is online and can run sessions.
      </AlertDescription>
    </Alert>
  )
}
