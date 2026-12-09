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
      <AlertTitle>3 sessions wait for approval</AlertTitle>
      <AlertDescription>
        They pause until someone allows or denies the request.
      </AlertDescription>
      <AlertAction>
        <Button size="xs" variant="default">
          Review
        </Button>
      </AlertAction>
    </Alert>
  )
}
