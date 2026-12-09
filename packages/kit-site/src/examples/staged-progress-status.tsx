import { StagedProgress, StagedProgressStage } from "@prismshadow/penguin-kit"

export function StagedProgressStatus() {
  return (
    <div className="flex w-full max-w-sm flex-col gap-5 text-sm">
      <div className="flex flex-col gap-2">
        Starting (no amount reported)
        <StagedProgress value={2} aria-label="Install" aria-valuetext="Starting">
          <StagedProgressStage />
          <StagedProgressStage />
          <StagedProgressStage />
        </StagedProgress>
      </div>
      <div className="flex flex-col gap-2">
        Waiting for you to choose a model
        <StagedProgress value={2} status="waiting" aria-label="Setup" aria-valuetext="Choose a model">
          <StagedProgressStage />
          <StagedProgressStage />
          <StagedProgressStage />
        </StagedProgress>
      </div>
      <div className="flex flex-col gap-2">
        Download failed at 62%
        <StagedProgress value={1} stageValue={0.62} status="stopped" aria-label="Install" aria-valuetext="Download failed">
          <StagedProgressStage />
          <StagedProgressStage />
          <StagedProgressStage />
        </StagedProgress>
      </div>
    </div>
  )
}
