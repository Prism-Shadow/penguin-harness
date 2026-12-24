"use client"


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
  return (
    <div className="flex h-svh flex-wrap content-center justify-center gap-2 p-4">
      {placements.map((placement) => (
        <FloatingPanel key={placement.value} defaultOpen={placement.value === "bottom-right"}>
          <FloatingPanelTrigger render={<Button variant="outline" />}>{placement.label}</FloatingPanelTrigger>
          <FloatingPanelContent
            initialFocus={(type) => Boolean(type)}
            placement={placement.value}
            className="h-48 min-h-48 w-72"
          >
            <FloatingPanelHeader>
              <FloatingPanelTitle>Task output</FloatingPanelTitle>
            </FloatingPanelHeader>
            <FloatingPanelBody>{`✓ ${testRun.passed} tests passed`}</FloatingPanelBody>
          </FloatingPanelContent>
        </FloatingPanel>
      ))}
    </div>
  )
}
