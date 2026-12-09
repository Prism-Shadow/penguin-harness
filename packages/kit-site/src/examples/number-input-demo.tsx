import { Field, FieldDescription, FieldLabel, NumberInput, NumberInputDecrement, NumberInputGroup, NumberInputIncrement, NumberInputInput } from "@prismshadow/penguin-kit"

export default function NumberInputDemo() {
  return (
    <Field className="w-48">
      <FieldLabel htmlFor="max-turns">Max turns</FieldLabel>
      <NumberInput defaultValue={20} min={1} max={100}>
        <NumberInputGroup>
          <NumberInputDecrement />
          <NumberInputInput id="max-turns" />
          <NumberInputIncrement />
        </NumberInputGroup>
      </NumberInput>
      <FieldDescription>1–100</FieldDescription>
    </Field>
  )
}
