import {
  Field,
  FieldError,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@prismshadow/penguin-kit"
import { RadioGroup, RadioGroupItem } from "@prismshadow/penguin-kit"

export function RadioGroupInvalid() {
  return (
    <FieldSet className="w-full max-w-xs">
      <FieldLegend variant="label">Send approval requests to</FieldLegend>
      <RadioGroup aria-invalid>
        <Field orientation="horizontal" data-invalid>
          <RadioGroupItem value="desktop" id="invalid-desktop" aria-invalid />
          <FieldLabel htmlFor="invalid-desktop" className="font-normal">
            Desktop notification
          </FieldLabel>
        </Field>
        <Field orientation="horizontal" data-invalid>
          <RadioGroupItem value="email" id="invalid-email" aria-invalid />
          <FieldLabel htmlFor="invalid-email" className="font-normal">
            Email
          </FieldLabel>
        </Field>
        <Field orientation="horizontal" data-invalid>
          <RadioGroupItem value="both" id="invalid-both" aria-invalid />
          <FieldLabel htmlFor="invalid-both" className="font-normal">
            Both
          </FieldLabel>
        </Field>
      </RadioGroup>
      <FieldError>Choose where approval requests go.</FieldError>
    </FieldSet>
  )
}
