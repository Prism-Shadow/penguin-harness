import {
  Progress,
  ProgressLabel,
  ProgressValue,
} from "@prismshadow/penguin-kit"

import { updateDownloadPercent, versions } from "../blocks/demo-data"

export function ProgressWithLabel() {
  return (
    <Progress value={updateDownloadPercent} className="w-full max-w-sm">
      <ProgressLabel>{`Downloading ${versions.update}`}</ProgressLabel>
      <ProgressValue />
    </Progress>
  )
}
