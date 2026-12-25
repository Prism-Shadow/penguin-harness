import { Progress, ProgressLabel } from "@prismshadow/penguin-kit"

export function ProgressVariant() {
  return (
    <div className="flex w-full max-w-sm flex-col gap-5">
      <Progress value={100} variant="success">
        <ProgressLabel>Backup, finished</ProgressLabel>
      </Progress>
      <Progress value={86} variant="warning">
        <ProgressLabel>Disk, nearly full</ProgressLabel>
      </Progress>
      <Progress value={98} variant="destructive">
        <ProgressLabel>Memory, too full</ProgressLabel>
      </Progress>
    </div>
  )
}
