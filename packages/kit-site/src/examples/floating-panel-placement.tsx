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

const placements: FloatingPanelPlacement[] = ["top-left", "top-right", "bottom-left", "bottom-right"]

export default function FloatingPanelPlacementDemo() {
  return (
    <div className="grid grid-cols-2 gap-2">
      {placements.map((placement) => (
        <FloatingPanel key={placement}>
          <FloatingPanelTrigger render={<Button variant="outline" />}>{placement}</FloatingPanelTrigger>
          <FloatingPanelContent placement={placement} className="h-56 w-80">
            <FloatingPanelHeader>
              <FloatingPanelTitle>Task output</FloatingPanelTitle>
            </FloatingPanelHeader>
            <FloatingPanelBody className="text-muted-foreground">
              Pinned to the {placement} corner. Drag the inner corner to resize.
            </FloatingPanelBody>
          </FloatingPanelContent>
        </FloatingPanel>
      ))}
    </div>
  )
}
