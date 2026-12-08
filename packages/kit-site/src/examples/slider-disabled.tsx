import { Slider } from "@prismshadow/penguin-kit"

export function SliderDisabled() {
  return (
    <Slider
      aria-label="Volume"
      defaultValue={[50]}
      max={100}
      step={1}
      disabled
      className="mx-auto w-full max-w-xs"
    />
  )
}
