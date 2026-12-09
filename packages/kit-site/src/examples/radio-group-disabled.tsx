import { Field, FieldLabel } from "@prismshadow/penguin-kit"
import { RadioGroup, RadioGroupItem } from "@prismshadow/penguin-kit"

export function RadioGroupDisabled() {
  return (
    <RadioGroup defaultValue="sonnet" className="w-fit">
      <Field orientation="horizontal" data-disabled>
        <RadioGroupItem value="opus" id="model-opus" disabled />
        <FieldLabel htmlFor="model-opus" className="font-normal">
          Claude Opus 5.5 (not on this plan)
        </FieldLabel>
      </Field>
      <Field orientation="horizontal">
        <RadioGroupItem value="sonnet" id="model-sonnet" />
        <FieldLabel htmlFor="model-sonnet" className="font-normal">
          Claude Sonnet 5.5
        </FieldLabel>
      </Field>
      <Field orientation="horizontal">
        <RadioGroupItem value="gpt" id="model-gpt" />
        <FieldLabel htmlFor="model-gpt" className="font-normal">
          GPT-5
        </FieldLabel>
      </Field>
    </RadioGroup>
  )
}
