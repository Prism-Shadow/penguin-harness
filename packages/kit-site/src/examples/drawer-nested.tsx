"use client"

import { useIsMobile } from "@prismshadow/penguin-kit"

import { uploadStory } from "../blocks/demo-data"
import { Button } from "@prismshadow/penguin-kit"
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "@prismshadow/penguin-kit"

// The upload-test story from the shared demo data: the check runs the spec 20 times, and before the
// fix about one run in five failed.
const { check, spec, pr } = uploadStory
const failed = check.runs / uploadStory.failsOneIn
const steps = [
  { name: "Read the test", result: "Done" },
  { name: `Run it ${check.runs} times`, result: `${failed} failed` },
  { name: "Fix the test", result: "Running" },
]

export function DrawerNested() {
  const isMobile = useIsMobile()

  const swipeDirection = isMobile ? "down" : "right"

  return (
    <Drawer showSwipeHandle={isMobile} swipeDirection={swipeDirection}>
      <DrawerTrigger render={<Button variant="secondary" />}>
        Open run
      </DrawerTrigger>
      <DrawerContent>
        <DrawerHeader>
          <DrawerTitle>Fix the flaky upload test</DrawerTitle>
        </DrawerHeader>
        <ol className="flex-1 space-y-2 p-4 text-sm">
          {steps.map((step) => (
            <li key={step.name} className="flex justify-between gap-4">
              <span>{step.name}</span>
              <span className="text-muted-foreground">{step.result}</span>
            </li>
          ))}
        </ol>
        <DrawerFooter>
          <Drawer showSwipeHandle={isMobile} swipeDirection={swipeDirection}>
            <DrawerTrigger render={<Button variant="outline" />}>
              Open the failed step
            </DrawerTrigger>
            <DrawerContent>
              <DrawerHeader>
                <DrawerTitle>{`Run it ${check.runs} times`}</DrawerTitle>
                <DrawerDescription className="font-mono text-xs">{check.command}</DrawerDescription>
              </DrawerHeader>
              <div className="flex-1 p-4">
                <pre className="font-mono text-xs leading-relaxed">{`✓ ${check.runs - failed} passed\n✘ ${failed} failed`}</pre>
              </div>
              <DrawerFooter>
                <Drawer
                  showSwipeHandle={isMobile}
                  swipeDirection={swipeDirection}
                >
                  <DrawerTrigger render={<Button variant="outline" />}>
                    Open output
                  </DrawerTrigger>
                  <DrawerContent>
                    <DrawerHeader>
                      <DrawerTitle>Test output</DrawerTitle>
                      <DrawerDescription className="font-mono text-xs">
                        {spec}
                      </DrawerDescription>
                    </DrawerHeader>
                    <div className="flex-1 p-4">
                      <pre className="font-mono text-xs leading-relaxed whitespace-pre-wrap">{"TimeoutError: waiting for the file input"}</pre>
                    </div>
                    <DrawerFooter>
                      <Drawer
                        showSwipeHandle={isMobile}
                        swipeDirection={swipeDirection}
                      >
                        <DrawerTrigger render={<Button variant="outline" />}>
                          Open the failure
                        </DrawerTrigger>
                        <DrawerContent>
                          <DrawerHeader>
                            <DrawerTitle>Timed out</DrawerTitle>
                            <DrawerDescription>
                              The file input never appeared.
                            </DrawerDescription>
                          </DrawerHeader>
                          <div className="flex-1 p-4">
                            <p className="text-sm">{`Fix: #${pr.number}, “Wait for the file input before upload”`}</p>
                          </div>
                          <DrawerFooter>
                            <DrawerClose render={<Button variant="outline" />}>
                              Close
                            </DrawerClose>
                          </DrawerFooter>
                        </DrawerContent>
                      </Drawer>
                      <DrawerClose render={<Button variant="outline" />}>
                        Close
                      </DrawerClose>
                    </DrawerFooter>
                  </DrawerContent>
                </Drawer>
                <DrawerClose render={<Button variant="outline" />}>
                  Close
                </DrawerClose>
              </DrawerFooter>
            </DrawerContent>
          </Drawer>
          <DrawerClose render={<Button variant="outline" />}>Close</DrawerClose>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  )
}
