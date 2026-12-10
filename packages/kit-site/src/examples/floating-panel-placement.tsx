"use client"

import * as React from "react"

import {
  Button,
  FloatingPanel,
  FloatingPanelBody,
  FloatingPanelContent,
  FloatingPanelHeader,
  FloatingPanelTitle,
  FloatingPanelTrigger,
  type FloatingPanelPlacement,
} from "@prismshadow/penguin-kit"

import { testRun } from "../blocks/demo-data"

const placements: { value: FloatingPanelPlacement; label: string }[] = [
  { value: "top-left", label: "Top left" },
  { value: "top-right", label: "Top right" },
  { value: "bottom-left", label: "Bottom left" },
  { value: "bottom-right", label: "Bottom right" },
]

export default function FloatingPanelPlacementDemo() {
  const [stage, setStage] = React.useState<HTMLDivElement | null>(null)
  return (
    <div ref={setStage} className="relative flex h-[30rem] w-full max-w-3xl items-center justify-center overflow-hidden rounded-xl border bg-background">
      <div className="flex flex-wrap justify-center gap-2 px-4">
        {placements.map((placement) => (
          <FloatingPanel key={placement.value} defaultOpen={placement.value === "bottom-right"}>
            <FloatingPanelTrigger render={<Button variant="outline" />}>{placement.label}</FloatingPanelTrigger>
            {stage && (
              <FloatingPanelContent
                container={stage}
                initialFocus={(type) => Boolean(type)}
                placement={placement.value}
                className="absolute h-36 min-h-36 w-72 min-w-0 max-w-[calc(100%-2rem)] sm:h-48 sm:min-h-48"
              >
                <FloatingPanelHeader>
                  <FloatingPanelTitle>Task output</FloatingPanelTitle>
                </FloatingPanelHeader>
                <FloatingPanelBody className="text-muted-foreground font-mono text-xs">
                  {`✓ ${testRun.passed} tests passed`}
                </FloatingPanelBody>
              </FloatingPanelContent>
            )}
          </FloatingPanel>
        ))}
      </div>
    </div>
  )
}
