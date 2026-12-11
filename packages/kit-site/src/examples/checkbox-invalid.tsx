import { Checkbox } from "@prismshadow/penguin-kit"
import {
  Field,
  FieldContent,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@prismshadow/penguin-kit"

export function CheckboxInvalid() {
  return (
    <FieldGroup className="mx-auto w-72">
      <Field orientation="horizontal" data-invalid>
        <Checkbox
          id="network-checkbox-invalid"
          name="network-checkbox-invalid"
          aria-invalid
        />
        <FieldContent>
          <FieldLabel htmlFor="network-checkbox-invalid">
            Allow network access
          </FieldLabel>
          <FieldError>Deploy tasks need network access.</FieldError>
        </FieldContent>
      </Field>
    </FieldGroup>
  )
}
