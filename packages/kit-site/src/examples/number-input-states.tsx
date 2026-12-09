import { Field, FieldError, FieldLabel, NumberInput, NumberInputDecrement, NumberInputGroup, NumberInputIncrement, NumberInputInput } from "@prismshadow/penguin-kit"

export default function NumberInputStates() {
  return (
    <div className="flex w-full max-w-xs flex-col gap-6">
      <Field data-invalid>
        <FieldLabel htmlFor="retries">Retries</FieldLabel>
        <NumberInput defaultValue={12} min={0} max={10} allowOutOfRange>
          <NumberInputGroup>
            <NumberInputDecrement />
            <NumberInputInput id="retries" aria-invalid />
            <NumberInputIncrement />
          </NumberInputGroup>
        </NumberInput>
        <FieldError>Retries can be at most 10.</FieldError>
      </Field>
      <Field data-disabled>
        <FieldLabel htmlFor="workers">Workers</FieldLabel>
        <NumberInput defaultValue={4} disabled>
          <NumberInputGroup>
            <NumberInputDecrement />
            <NumberInputInput id="workers" />
            <NumberInputIncrement />
          </NumberInputGroup>
        </NumberInput>
      </Field>
    </div>
  )
}
