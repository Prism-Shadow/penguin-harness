import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from "@prismshadow/penguin-kit"
import { Button } from "@prismshadow/penguin-kit"

export default function AlertActionExample() {
  return (
    <Alert className="max-w-md">
      <AlertTitle>Dark mode is now available</AlertTitle>
      <AlertDescription>
        Enable it under your profile settings to get started.
      </AlertDescription>
      <AlertAction>
        <Button size="xs" variant="default">
          Enable
        </Button>
      </AlertAction>
    </Alert>
  )
}
