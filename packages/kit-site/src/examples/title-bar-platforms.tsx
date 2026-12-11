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
        {/* macOS: the system draws the traffic lights in the space the bar keeps at its start. */}
        <TitleBar platform="mac">
          <Button variant="ghost" size="icon-sm" aria-label="Toggle sidebar">
            <PanelLeftIcon />
          </Button>
          <TitleBarTitle className="text-center">penguin-harness</TitleBarTitle>
        </TitleBar>
      </div>
      <div className="isolate overflow-hidden rounded-xl border">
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
