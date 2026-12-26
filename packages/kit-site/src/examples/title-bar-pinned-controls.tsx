import { ArrowLeftIcon, ArrowRightIcon, PanelLeftIcon } from "lucide-react"

import {
  Button,
  TitleBar,
  TitleBarControl,
  TitleBarControls,
} from "@prismshadow/penguin-kit"

export default function TitleBarPinnedControls() {
  return (
    <>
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
      {/* Outside every route, so they stay where they are when the page under them changes. */}
      <TitleBarControls platform="windows" className="fixed end-0 top-0 h-(--title-bar-height) [--title-bar-height:2.5rem]">
        <TitleBarControl action="minimize" />
        <TitleBarControl action="maximize" />
        <TitleBarControl action="close" />
      </TitleBarControls>
      <div className="h-24 border-t bg-background" />
    </>
  )
}
