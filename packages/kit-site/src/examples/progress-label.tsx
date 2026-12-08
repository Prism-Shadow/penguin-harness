import {
  Progress,
  ProgressLabel,
  ProgressValue,
} from "@prismshadow/penguin-kit"

export function ProgressWithLabel() {
  return (
    <Progress value={56} className="w-full max-w-sm">
      <ProgressLabel>Upload progress</ProgressLabel>
      <ProgressValue />
    </Progress>
  )
}
