import { Slider } from "@prismshadow/penguin-kit"

export function SliderMultiple() {
  return (
    <Slider
      aria-label="Threshold"
      defaultValue={[10, 20, 70]}
      max={100}
      step={10}
      className="mx-auto w-full max-w-xs"
    />
  )
}
