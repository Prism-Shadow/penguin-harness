import { Slider } from "@prismshadow/penguin-kit"

import { sessionBudget } from "../blocks/demo-data"

export function SliderRange() {
  return (
    <Slider
      aria-label="Budget warning and pause"
      defaultValue={[sessionBudget.warnPercent, 100]}
      max={100}
      step={5}
      className="mx-auto w-full max-w-xs"
    />
  )
}
