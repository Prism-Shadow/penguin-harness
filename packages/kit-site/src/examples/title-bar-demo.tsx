"use client"

import * as React from "react"
import { ArrowLeftIcon, ArrowRightIcon, PanelLeftIcon } from "lucide-react"

import {
  Button,
  TitleBar,
  TitleBarControl,
  TitleBarControls,
  TitleBarTitle,
} from "@prismshadow/penguin-kit"

export default function TitleBarDemo() {
  const [maximized, setMaximized] = React.useState(false)
  return (
    <div className="w-full max-w-3xl overflow-hidden rounded-xl border">
      <TitleBar platform="windows">
        <Button variant="ghost" size="icon-sm" aria-label="Toggle sidebar">
          <PanelLeftIcon />
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label="Back">
          <ArrowLeftIcon />
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label="Forward" disabled>
          <ArrowRightIcon />
        </Button>
        <TitleBarTitle className="ps-1">PenguinHarness</TitleBarTitle>
        <TitleBarControls>
          <TitleBarControl action="minimize" />
          <TitleBarControl
            action={maximized ? "restore" : "maximize"}
            onClick={() => setMaximized((m) => !m)}
          />
          <TitleBarControl action="close" />
        </TitleBarControls>
      </TitleBar>
      <div className="bg-background h-40 border-t" />
    </div>
  )
}
