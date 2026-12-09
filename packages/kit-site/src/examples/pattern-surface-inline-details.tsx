"use client"

import * as React from "react"
import { ChevronDownIcon, CircleAlertIcon } from "lucide-react"

import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  CodeBlock,
  CodeBlockContent,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@prismshadow/penguin-kit"

export function PatternSurfaceInlineDetails() {
  const [open, setOpen] = React.useState(false)
  return (
    <Alert variant="destructive" className="w-full max-w-md">
      <CircleAlertIcon />
      <AlertTitle>The build failed</AlertTitle>
      <AlertDescription>
        <p>pnpm build exited with code 1 after 41 seconds.</p>
        <Collapsible open={open} onOpenChange={setOpen} className="mt-1 w-full">
          <CollapsibleTrigger render={<Button variant="ghost" size="xs" className="-ml-2" />}>
            {open ? "Hide the log" : "Show the log"}
            <ChevronDownIcon className="group-data-panel-open/button:rotate-180" />
          </CollapsibleTrigger>
          <CollapsibleContent className="pt-2">
            <CodeBlock size="sm">
              <CodeBlockContent wrap>src/session.ts:42:7 - error TS2345: Argument of type 'string' is not assignable to parameter of type 'SessionId'.</CodeBlockContent>
            </CodeBlock>
          </CollapsibleContent>
        </Collapsible>
      </AlertDescription>
    </Alert>
  )
}
