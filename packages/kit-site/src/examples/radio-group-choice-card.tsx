import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
  FieldTitle,
} from "@prismshadow/penguin-kit"
import { RadioGroup, RadioGroupItem } from "@prismshadow/penguin-kit"

export function RadioGroupChoiceCard() {
  return (
    <RadioGroup defaultValue="edits" className="max-w-sm">
      <FieldLabel htmlFor="mode-ask">
        <Field orientation="horizontal">
          <FieldContent>
            <FieldTitle>Always ask</FieldTitle>
            <FieldDescription>
              The agent waits for you on each tool call.
            </FieldDescription>
          </FieldContent>
          <RadioGroupItem value="ask" id="mode-ask" />
        </Field>
      </FieldLabel>
      <FieldLabel htmlFor="mode-reads">
        <Field orientation="horizontal">
          <FieldContent>
            <FieldTitle>Allow reads</FieldTitle>
            <FieldDescription>Edits and commands still ask.</FieldDescription>
          </FieldContent>
          <RadioGroupItem value="reads" id="mode-reads" />
        </Field>
      </FieldLabel>
      <FieldLabel htmlFor="mode-edits">
        <Field orientation="horizontal">
          <FieldContent>
            <FieldTitle>Allow edits</FieldTitle>
            <FieldDescription>Commands still ask.</FieldDescription>
          </FieldContent>
          <RadioGroupItem value="edits" id="mode-edits" />
        </Field>
      </FieldLabel>
    </RadioGroup>
  )
}
