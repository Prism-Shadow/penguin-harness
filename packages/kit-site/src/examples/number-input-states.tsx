import { Field, FieldError, FieldLabel, NumberInput, NumberInputDecrement, NumberInputGroup, NumberInputIncrement, NumberInputInput } from "@prismshadow/penguin-kit"

import { parallelWorkers, retryLimit } from "../blocks/demo-data"

export default function NumberInputStates() {
  return (
    <div className="flex w-full max-w-xs flex-col gap-6">
      <Field data-invalid>
        <FieldLabel htmlFor="retries">Retries</FieldLabel>
        <NumberInput defaultValue={retryLimit + 2} min={0} max={retryLimit} allowOutOfRange>
          <NumberInputGroup>
            <NumberInputDecrement />
            <NumberInputInput id="retries" aria-invalid />
            <NumberInputIncrement />
          </NumberInputGroup>
        </NumberInput>
        <FieldError>{`Retries can be at most ${retryLimit}.`}</FieldError>
      </Field>
      <Field data-disabled>
        <FieldLabel htmlFor="workers">Workers</FieldLabel>
        <NumberInput defaultValue={parallelWorkers} disabled>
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
