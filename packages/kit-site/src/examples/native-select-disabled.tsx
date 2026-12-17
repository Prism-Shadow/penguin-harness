import { Field, FieldLabel, NativeSelect, NativeSelectOption } from "@prismshadow/penguin-kit"

export function NativeSelectDisabled() {
  return (
    <Field className="w-48" data-disabled>
      <FieldLabel htmlFor="native-select-region-fixed">Region</FieldLabel>
      <NativeSelect id="native-select-region-fixed" defaultValue="us-east-1" disabled>
        <NativeSelectOption value="us-east-1">us-east-1</NativeSelectOption>
        <NativeSelectOption value="eu-west-1">eu-west-1</NativeSelectOption>
      </NativeSelect>
    </Field>
  )
}
