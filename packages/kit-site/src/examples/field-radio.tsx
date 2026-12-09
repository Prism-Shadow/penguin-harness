import {
  Field,
  FieldDescription,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@prismshadow/penguin-kit"
import { RadioGroup, RadioGroupItem } from "@prismshadow/penguin-kit"

export function FieldRadio() {
  return (
    <FieldSet className="w-full max-w-xs">
      <FieldLegend variant="label">Thinking level</FieldLegend>
      <FieldDescription>Higher levels spend more tokens per reply.</FieldDescription>
      <RadioGroup defaultValue="medium">
        <Field orientation="horizontal">
          <RadioGroupItem value="low" id="thinking-low" />
          <FieldLabel htmlFor="thinking-low" className="font-normal">
            Low
          </FieldLabel>
        </Field>
        <Field orientation="horizontal">
          <RadioGroupItem value="medium" id="thinking-medium" />
          <FieldLabel htmlFor="thinking-medium" className="font-normal">
            Medium
          </FieldLabel>
        </Field>
        <Field orientation="horizontal">
          <RadioGroupItem value="high" id="thinking-high" />
          <FieldLabel htmlFor="thinking-high" className="font-normal">
            High
          </FieldLabel>
        </Field>
      </RadioGroup>
    </FieldSet>
  )
}
