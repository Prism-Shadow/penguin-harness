import { CircleAlertIcon } from "lucide-react"

import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
  Button,
  CodeBlock,
  CodeBlockContent,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@prismshadow/penguin-kit"

export function PatternSurfaceDialogDetails() {
  return (
    <Alert variant="destructive" className="w-full max-w-md">
      <CircleAlertIcon />
      <AlertTitle>The build failed</AlertTitle>
      <AlertDescription>pnpm build exited with code 1 after 41 seconds.</AlertDescription>
      <AlertAction>
        <Dialog>
          <DialogTrigger render={<Button variant="outline" size="xs" />}>Details</DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Build log</DialogTitle>
            </DialogHeader>
            <CodeBlock size="sm">
              <CodeBlockContent wrap>src/session.ts:42:7 - error TS2345: Argument of type 'string' is not assignable to parameter of type 'SessionId'.</CodeBlockContent>
            </CodeBlock>
          </DialogContent>
        </Dialog>
      </AlertAction>
    </Alert>
  )
}
