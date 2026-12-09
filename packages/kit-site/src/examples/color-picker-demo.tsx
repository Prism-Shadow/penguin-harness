import { ColorPicker, ColorPickerContent, ColorPickerTrigger } from "@prismshadow/penguin-kit"

export default function ColorPickerDemo() {
  return (
    <ColorPicker defaultValue="#3b82f6">
      <ColorPickerTrigger aria-label="Label colour" />
      <ColorPickerContent />
    </ColorPicker>
  )
}
