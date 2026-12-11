import { StagedProgress, StagedProgressStage } from "@prismshadow/penguin-kit"

import { gpuRunnerDownloadPercent, machines } from "../blocks/demo-data"

export function StagedProgressStatus() {
  return (
    <div className="flex w-full max-w-sm flex-col gap-5 text-sm">
      <div className="flex flex-col gap-2">
        Starting the service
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
        {`Download to ${machines.gpuRunner.name} failed at ${gpuRunnerDownloadPercent}%`}
        <StagedProgress value={1} stageValue={gpuRunnerDownloadPercent / 100} status="stopped" aria-label="Install" aria-valuetext="Download failed">
          <StagedProgressStage />
          <StagedProgressStage />
          <StagedProgressStage />
        </StagedProgress>
      </div>
    </div>
  )
}
