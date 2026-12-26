"use client"

import * as React from "react"

import { Button, StagedProgress, StagedProgressStage } from "@prismshadow/penguin-kit"

import { updateDownloadPercent } from "../blocks/demo-data"

// Installing the 0.2.20 update: its download is under way.
const stages = ["Checking", "Downloading", "Starting"]

export function StagedProgressDemo() {
  const [stage, setStage] = React.useState(1)
  const [amount, setAmount] = React.useState(updateDownloadPercent / 100)
  const label = stage >= stages.length ? "Installed" : stages[stage]
  return (
    <div className="flex w-full max-w-sm flex-col gap-3">
      <div className="flex items-baseline justify-between text-sm">
        <span>{label}</span>
        <span className="text-muted-foreground text-xs">
          {`${Math.min(stage + 1, stages.length)} of ${stages.length}`}
        </span>
      </div>
      <StagedProgress value={stage} stageValue={stage === 1 ? amount : undefined} aria-label="Install" aria-valuetext={label}>
        <StagedProgressStage />
        <StagedProgressStage weight={3} />
        <StagedProgressStage />
      </StagedProgress>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={() => (stage === 1 && amount < 1 ? setAmount((a) => Math.min(1, a + 0.3)) : setStage((s) => Math.min(stages.length, s + 1)))}>
          Advance
        </Button>
        <Button variant="ghost" size="sm" onClick={() => { setStage(0); setAmount(0) }}>
          Reset
        </Button>
      </div>
    </div>
  )
}
