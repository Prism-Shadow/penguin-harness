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
    <div className="flex w-full max-w-3xl flex-col gap-6">
      {/* macOS draws its three buttons in the room the bar keeps at its start. */}
      <TitleBar platform="mac">
        <Button variant="ghost" size="icon-sm" aria-label="Toggle sidebar">
          <PanelLeftIcon />
        </Button>
        <TitleBarTitle align="center">penguin-harness</TitleBarTitle>
      </TitleBar>
      {(["windows", "linux"] as const).map((platform) => (
        <TitleBar key={platform} platform={platform}>
          <TitleBarTitle className="ps-2">penguin-harness</TitleBarTitle>
          <TitleBarControls>
            <TitleBarControl action="minimize" />
            <TitleBarControl action={platform === "linux" ? "restore" : "maximize"} />
            <TitleBarControl action="close" />
          </TitleBarControls>
        </TitleBar>
      ))}
    </div>
  )
}
