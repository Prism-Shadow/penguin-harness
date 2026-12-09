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
    <FloatingPanel>
      <FloatingPanelTrigger render={<Button variant="outline" />}>
        <MessageSquarePlusIcon />
        Ask on the side
      </FloatingPanelTrigger>
      <FloatingPanelContent>
        <FloatingPanelHeader>
          <FloatingPanelTitle>Side question</FloatingPanelTitle>
          <FloatingPanelDescription>
            Asked without interrupting the running session.
          </FloatingPanelDescription>
        </FloatingPanelHeader>
        <FloatingPanelBody className="flex flex-col gap-3">
          <p>Why does the session list test only fail in CI?</p>
          <p className="text-muted-foreground">
            CI runs the suite with four workers, so two tests write to the same fixture directory.
            Give each worker its own directory, or mark the suite serial.
          </p>
        </FloatingPanelBody>
        <FloatingPanelFooter>
          <Textarea placeholder="Ask a follow-up…" aria-label="Follow-up" className="min-h-9 flex-1" rows={1} />
          <Button size="sm">Send</Button>
        </FloatingPanelFooter>
      </FloatingPanelContent>
    </FloatingPanel>
  )
}
