import {
  Field,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@prismshadow/penguin-kit"
import { RadioGroup, RadioGroupItem } from "@prismshadow/penguin-kit"

export function RadioGroupFieldset() {
  return (
    <FieldSet className="w-full max-w-xs">
      <FieldLegend variant="label">When a run finishes</FieldLegend>
      <RadioGroup defaultValue="always">
        <Field orientation="horizontal">
          <RadioGroupItem value="always" id="notify-always" />
          <FieldLabel htmlFor="notify-always" className="font-normal">
            Notify me
          </FieldLabel>
        </Field>
        <Field orientation="horizontal">
          <RadioGroupItem value="failed" id="notify-failed" />
          <FieldLabel htmlFor="notify-failed" className="font-normal">
            Only if it failed
          </FieldLabel>
        </Field>
        <Field orientation="horizontal">
          <RadioGroupItem value="never" id="notify-never" />
          <FieldLabel htmlFor="notify-never" className="font-normal">
            Never
          </FieldLabel>
        </Field>
      </RadioGroup>
    </FieldSet>
  )
}
