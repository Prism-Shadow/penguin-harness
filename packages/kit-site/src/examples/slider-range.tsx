import { Slider } from "@prismshadow/penguin-kit"

export function SliderRange() {
  return (
    <Slider
      aria-label="Budget alert range"
      defaultValue={[25, 50]}
      max={100}
      step={5}
      className="mx-auto w-full max-w-xs"
    />
  )
}
