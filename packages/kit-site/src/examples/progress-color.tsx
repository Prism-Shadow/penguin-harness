import { Progress, ProgressLabel, ProgressValue } from "@prismshadow/penguin-kit"

export function ProgressColor() {
  return (
    <div className="flex w-full max-w-sm flex-col gap-5">
      <Progress value={62} color="violet">
        <ProgressLabel>Design</ProgressLabel>
        <ProgressValue />
      </Progress>
      <Progress value={38} color="teal">
        <ProgressLabel>Travel</ProgressLabel>
        <ProgressValue />
      </Progress>
    </div>
  )
}
