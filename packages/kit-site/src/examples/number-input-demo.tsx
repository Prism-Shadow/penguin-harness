import { Field, FieldDescription, FieldLabel, NumberInput, NumberInputDecrement, NumberInputGroup, NumberInputIncrement, NumberInputInput } from "@prismshadow/penguin-kit"

import { maxTurnsLimit, sessionLimits } from "../blocks/demo-data"

export default function NumberInputDemo() {
  return (
    <Field className="w-48">
      <FieldLabel htmlFor="max-turns">Max turns</FieldLabel>
      <NumberInput defaultValue={sessionLimits.turns} min={1} max={maxTurnsLimit}>
        <NumberInputGroup>
          <NumberInputDecrement />
          <NumberInputInput id="max-turns" />
          <NumberInputIncrement />
        </NumberInputGroup>
      </NumberInput>
      <FieldDescription>{`1–${maxTurnsLimit}`}</FieldDescription>
    </Field>
  )
}
