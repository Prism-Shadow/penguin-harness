"use client"

import { MessageSquarePlusIcon } from "lucide-react"

import {
  Button,
  FloatingPanel,
  FloatingPanelBody,
  FloatingPanelContent,
  FloatingPanelDescription,
  FloatingPanelFooter,
  FloatingPanelHeader,
  FloatingPanelTitle,
  FloatingPanelTrigger,
  Textarea,
} from "@prismshadow/penguin-kit"

export default function FloatingPanelDemo() {
  return (
    <FloatingPanel defaultOpen>
      <div className="flex w-full flex-col items-start gap-2 self-start text-sm">
        <p className="font-medium">Fix the flaky upload test</p>
        <p className="text-muted-foreground">Running the upload test…</p>
        <FloatingPanelTrigger render={<Button variant="outline" />}>
          <MessageSquarePlusIcon />
          Ask on the side
        </FloatingPanelTrigger>
      </div>
      <FloatingPanelContent initialFocus={(type) => Boolean(type)} className="h-80">
        <FloatingPanelHeader>
          <FloatingPanelTitle>Side question</FloatingPanelTitle>
          <FloatingPanelDescription>The running chat isn’t interrupted.</FloatingPanelDescription>
        </FloatingPanelHeader>
        <FloatingPanelBody className="flex flex-col gap-3">
          <p>Why does the upload test only fail in CI?</p>
          <p className="text-muted-foreground">
            The test clicks Upload before the file input is attached, and CI’s slower runners expose it.
            Wait for the input in the test.
          </p>
        </FloatingPanelBody>
        <FloatingPanelFooter>
          <Textarea placeholder="Ask a follow-up…" aria-label="Follow-up" className="min-h-9 flex-1" rows={1} />
          <Button>Send</Button>
        </FloatingPanelFooter>
      </FloatingPanelContent>
    </FloatingPanel>
  )
}
