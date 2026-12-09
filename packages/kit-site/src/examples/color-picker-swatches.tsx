import {
  ColorPicker,
  ColorPickerArea,
  ColorPickerContent,
  ColorPickerHue,
  ColorPickerInput,
  ColorPickerTrigger,
  ColorSwatch,
  ColorSwatches,
  Separator,
} from "@prismshadow/penguin-kit"

const presets = [
  { value: "#ef4444", name: "Red" },
  { value: "#f59e0b", name: "Amber" },
  { value: "#10b981", name: "Emerald" },
  { value: "#3b82f6", name: "Blue" },
  { value: "#8b5cf6", name: "Violet" },
  { value: "#64748b", name: "Slate" },
]

export default function ColorPickerSwatches() {
  return (
    <ColorPicker defaultValue="#10b981">
      <ColorPickerTrigger aria-label="Project colour" />
      <ColorPickerContent>
        <ColorPickerArea />
        <ColorPickerHue />
        <ColorPickerInput />
        <Separator />
        <ColorSwatches aria-label="Presets">
          {presets.map((p) => (
            <ColorSwatch key={p.value} value={p.value} aria-label={p.name} />
          ))}
        </ColorSwatches>
      </ColorPickerContent>
    </ColorPicker>
  )
}
