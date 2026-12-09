import { Field, FieldError, FieldLabel, NativeSelect, NativeSelectOption } from "@prismshadow/penguin-kit"

export function NativeSelectInvalid() {
  return (
    <Field className="w-48" data-invalid>
      <FieldLabel htmlFor="native-select-region">Region</FieldLabel>
      <NativeSelect id="native-select-region" defaultValue="" aria-invalid="true">
        <NativeSelectOption value="" disabled>
          Choose…
        </NativeSelectOption>
        <NativeSelectOption value="us-east-1">us-east-1</NativeSelectOption>
        <NativeSelectOption value="eu-west-1">eu-west-1</NativeSelectOption>
      </NativeSelect>
      <FieldError>Pick a region.</FieldError>
    </Field>
  )
}
