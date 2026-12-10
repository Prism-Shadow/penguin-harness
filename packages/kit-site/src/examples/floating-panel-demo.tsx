"use client"

import * as React from "react"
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
  // The panel pins to this box's corner instead of the window's.
  const [stage, setStage] = React.useState<HTMLDivElement | null>(null)
  return (
    <div ref={setStage} className="relative h-[28rem] w-full max-w-3xl overflow-hidden rounded-xl border bg-background p-4">
      <FloatingPanel defaultOpen>
        <div className="flex max-w-sm flex-col gap-2 text-sm">
          <p className="font-medium">Fix the flaky upload test</p>
          <p className="text-muted-foreground">Running the upload suite…</p>
          <FloatingPanelTrigger render={<Button variant="outline" className="mt-2 w-fit" />}>
            <MessageSquarePlusIcon />
            Ask on the side
          </FloatingPanelTrigger>
        </div>
        {stage && (
          <FloatingPanelContent container={stage} initialFocus={(type) => Boolean(type)} className="absolute h-72 w-80 min-w-0 max-w-[calc(100%-2rem)]">
            <FloatingPanelHeader>
              <FloatingPanelTitle>Side question</FloatingPanelTitle>
              <FloatingPanelDescription>The running session isn’t interrupted.</FloatingPanelDescription>
            </FloatingPanelHeader>
            <FloatingPanelBody className="flex flex-col gap-3">
              <p>Why does the upload test only fail in CI?</p>
              <p className="text-muted-foreground">
                CI loads <code className="font-mono">.env.ci</code>, whose upload backoff is longer than the
                test’s one-second timeout. Pass the backoff to the uploader in the test instead.
              </p>
            </FloatingPanelBody>
            <FloatingPanelFooter>
              <Textarea placeholder="Ask a follow-up…" aria-label="Follow-up" className="min-h-9 flex-1" rows={1} />
              <Button size="sm">Send</Button>
            </FloatingPanelFooter>
          </FloatingPanelContent>
        )}
      </FloatingPanel>
    </div>
  )
}
