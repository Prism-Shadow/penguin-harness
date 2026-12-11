import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from "@prismshadow/penguin-kit"
import { Button } from "@prismshadow/penguin-kit"

// The one session waiting for approval (sessions.fixFlaky in the shared demo data).

export default function AlertActionExample() {
  return (
    <Alert className="max-w-md">
      <AlertTitle>“Fix flaky e2e in session list” is waiting for approval</AlertTitle>
      <AlertDescription>
        It pauses until someone allows or denies the push.
      </AlertDescription>
      <AlertAction>
        <Button size="xs" variant="default">
          Review
        </Button>
      </AlertAction>
    </Alert>
  )
}
