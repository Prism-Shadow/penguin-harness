import { ArrowLeftIcon, ArrowRightIcon, PanelLeftIcon } from "lucide-react"

import {
  Button,
  TitleBar,
  TitleBarControl,
  TitleBarControls,
} from "@prismshadow/penguin-kit"

export default function TitleBarPinnedControls() {
  return (
    // The window: in an app the controls are `fixed end-0 top-0`, outside every route. `isolate`
    // keeps their z-index (above dialogs) inside this frame on the docs page.
    <div className="relative isolate w-full max-w-3xl overflow-hidden rounded-xl border">
      <TitleBar platform="windows" reserveControls>
        <Button variant="ghost" size="icon-sm" aria-label="Toggle sidebar">
          <PanelLeftIcon />
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label="Back">
          <ArrowLeftIcon />
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label="Forward" disabled>
          <ArrowRightIcon />
        </Button>
      </TitleBar>
      <TitleBarControls platform="windows" className="absolute end-0 top-0 h-(--title-bar-height) [--title-bar-height:2.5rem]">
        <TitleBarControl action="minimize" />
        <TitleBarControl action="maximize" />
        <TitleBarControl action="close" />
      </TitleBarControls>
      <div className="h-24 border-t bg-background" />
    </div>
  )
}
