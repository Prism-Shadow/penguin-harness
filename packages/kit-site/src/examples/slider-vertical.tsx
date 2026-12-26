import { Slider } from "@prismshadow/penguin-kit"

export function SliderVertical() {
  return (
    <div className="mx-auto flex w-full max-w-xs items-center justify-center gap-6">
      <Slider
        aria-label="Temperature"
        defaultValue={[0.5]}
        max={1}
        step={0.05}
        orientation="vertical"
        className="h-40"
      />
      <Slider
        aria-label="Top P"
        defaultValue={[0.25]}
        max={1}
        step={0.05}
        orientation="vertical"
        className="h-40"
      />
    </div>
  )
}
