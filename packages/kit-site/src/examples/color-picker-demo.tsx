import { ColorPicker, ColorPickerContent, ColorPickerTrigger } from "@prismshadow/penguin-kit"

export default function ColorPickerDemo() {
  return (
    <div className="w-60">
      <ColorPicker defaultValue="#3b82f6" defaultOpen modal={false}>
        <ColorPickerTrigger aria-label="Label color" />
        <ColorPickerContent initialFocus={false} />
      </ColorPicker>
    </div>
  )
}
