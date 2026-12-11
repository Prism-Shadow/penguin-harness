import { Field, FieldLabel, NativeSelect, NativeSelectOption } from "@prismshadow/penguin-kit"

export default function NativeSelectDemo() {
  return (
    <Field className="w-48">
      <FieldLabel htmlFor="native-select-effort">Thinking level</FieldLabel>
      <NativeSelect id="native-select-effort" defaultValue="medium">
        <NativeSelectOption value="low">Low</NativeSelectOption>
        <NativeSelectOption value="medium">Medium</NativeSelectOption>
        <NativeSelectOption value="high">High</NativeSelectOption>
      </NativeSelect>
    </Field>
  )
}
