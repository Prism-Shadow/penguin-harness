import { Slider } from "@prismshadow/penguin-kit"

export function SliderDemo() {
  return (
    <Slider
      aria-label="Volume"
      defaultValue={[75]}
      max={100}
      step={1}
      className="mx-auto w-full max-w-xs"
    />
  )
}
