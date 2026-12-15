import { PanelLeftIcon } from "lucide-react"

import {
  Button,
  TitleBar,
  TitleBarControl,
  TitleBarControls,
  TitleBarTitle,
} from "@prismshadow/penguin-kit"

export default function TitleBarPlatforms() {
  return (
    <div className="flex w-full max-w-3xl flex-col gap-4">
      <div className="isolate overflow-hidden rounded-xl border">
        {/* macOS: the system draws the traffic lights in the space the bar keeps at its start
            (drawn here as placeholders), and the title is centred on the window. */}
        <TitleBar platform="mac">
          <span aria-hidden className="absolute inset-y-0 start-3 flex items-center gap-2">
            <span className="bg-foreground/15 size-3 rounded-full" />
            <span className="bg-foreground/15 size-3 rounded-full" />
            <span className="bg-foreground/15 size-3 rounded-full" />
          </span>
          <Button variant="ghost" size="icon-sm" aria-label="Toggle sidebar">
            <PanelLeftIcon />
          </Button>
          <TitleBarTitle align="center">penguin-harness</TitleBarTitle>
        </TitleBar>
      </div>
      {/* The close button's fill and focus ring follow the frame's inner corner. */}
      <div className="isolate overflow-hidden rounded-xl border [--title-bar-window-radius:calc(var(--radius-xl)-1px)]">
        <TitleBar platform="windows">
          <TitleBarTitle className="ps-2">penguin-harness</TitleBarTitle>
          <TitleBarControls>
            <TitleBarControl action="minimize" />
            <TitleBarControl action="maximize" />
            <TitleBarControl action="close" />
          </TitleBarControls>
        </TitleBar>
      </div>
      <div className="isolate overflow-hidden rounded-xl border">
        <TitleBar platform="linux">
          <TitleBarTitle className="ps-2">penguin-harness</TitleBarTitle>
          <TitleBarControls>
            <TitleBarControl action="minimize" />
            <TitleBarControl action="restore" />
            <TitleBarControl action="close" />
          </TitleBarControls>
        </TitleBar>
      </div>
    </div>
  )
}
