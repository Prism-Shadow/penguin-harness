"use client"

import * as React from "react"
import { createPortal } from "react-dom"
import { FileCodeIcon, GlobeIcon, TerminalIcon } from "lucide-react"

import {
  Dock,
  DockContent,
  DockDropTarget,
  DockHeader,
  DockTab,
  DockTabList,
  useDrag,
} from "@prismshadow/penguin-kit"

const tabs = [
  { value: "terminal", label: "Terminal", icon: TerminalIcon },
  { value: "field", label: "field.tsx", icon: FileCodeIcon },
  { value: "preview", label: "localhost:5173", icon: GlobeIcon },
]

/** Where the dock would stand on the other side of `room`, in px of the window. */
function placeOf(room: DOMRect, side: "bottom" | "right") {
  const { left, top, width, height } = room
  return side === "right"
    ? { left: left + width - 260, top, width: 260, height }
    : { left, top: top + height - 176, width, height: 176 }
}

export default function DockDropTargetExample() {
  const [side, setSide] = React.useState<"bottom" | "right">("right")
  const [place, setPlace] = React.useState<{ box: ReturnType<typeof placeOf>; over: boolean } | null>(null)
  const room = React.useRef<HTMLDivElement>(null)
  const other = side === "right" ? "bottom" : "right"

  const drag = useDrag<string>({
    sourceAt: (target) => {
      const tab = target.closest<HTMLElement>("[data-slot=dock-tab]")
      return tab && { element: tab, item: tab.innerText }
    },
    onMove: ({ x, y }) => {
      const box = placeOf(room.current!.getBoundingClientRect(), other)
      const over = x >= box.left && x <= box.left + box.width && y >= box.top && y <= box.top + box.height
      setPlace((now) => (now?.over === over ? now : { box, over }))
    },
    onDrop: () => {
      if (place?.over) setSide(other)
      return () => room.current?.querySelector<HTMLElement>("[data-slot=dock-tab]")
    },
    onEnd: () => setPlace(null),
  })

  return (
    <div
      ref={room}
      className={`flex h-96 w-full max-w-3xl overflow-hidden rounded-xl border ${side === "bottom" ? "flex-col" : ""}`}
    >
      <div className="text-muted-foreground min-w-0 flex-1 p-4 text-sm">
        Drag a tab off its strip to move the dock to the other side.
      </div>
      <Dock key={side} side={side} defaultValue="terminal" style={{ "--dock-size": side === "right" ? "260px" : "176px" } as React.CSSProperties}>
        <DockHeader {...drag.props}>
          <DockTabList>
            {tabs.map((tab) => (
              <DockTab key={tab.value} value={tab.value}>
                <tab.icon />
                {tab.label}
              </DockTab>
            ))}
          </DockTabList>
        </DockHeader>
        {tabs.map((tab) => (
          <DockContent key={tab.value} value={tab.value} className="text-muted-foreground p-3 text-sm">
            {tab.label}
          </DockContent>
        ))}
      </Dock>
      {place &&
        createPortal(
          <DockDropTarget box={place.box} over={place.over}>
            {other === "right" ? "Move to the right" : "Move to the bottom"}
          </DockDropTarget>,
          document.body
        )}
    </div>
  )
}
