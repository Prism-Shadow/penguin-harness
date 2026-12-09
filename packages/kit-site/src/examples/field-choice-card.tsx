import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
  FieldTitle,
} from "@prismshadow/penguin-kit"
import { RadioGroup, RadioGroupItem } from "@prismshadow/penguin-kit"

export default function FieldChoiceCard() {
  return (
    <FieldGroup className="w-full max-w-xs">
      <FieldSet>
        <FieldLegend variant="label">Run new sessions in</FieldLegend>
        <RadioGroup defaultValue="machine">
          <FieldLabel htmlFor="run-machine">
            <Field orientation="horizontal">
              <FieldContent>
                <FieldTitle>This machine</FieldTitle>
                <FieldDescription>Can read any file you can.</FieldDescription>
              </FieldContent>
              <RadioGroupItem value="machine" id="run-machine" />
            </Field>
          </FieldLabel>
          <FieldLabel htmlFor="run-sandbox">
            <Field orientation="horizontal">
              <FieldContent>
                <FieldTitle>Sandbox</FieldTitle>
                <FieldDescription>Only the Project folder; no network.</FieldDescription>
              </FieldContent>
              <RadioGroupItem value="sandbox" id="run-sandbox" />
            </Field>
          </FieldLabel>
        </RadioGroup>
      </FieldSet>
    </FieldGroup>
  )
}
