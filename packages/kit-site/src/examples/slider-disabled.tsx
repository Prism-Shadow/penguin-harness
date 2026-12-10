import { Slider } from "@prismshadow/penguin-kit"

import { sessionBudget } from "../blocks/demo-data"

export function SliderDisabled() {
  return (
    <Slider
      aria-label="Budget warning"
      defaultValue={[sessionBudget.warnPercent]}
      max={100}
      step={1}
      disabled
      className="mx-auto w-full max-w-xs"
    />
  )
}
