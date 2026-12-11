import { Checkbox } from "@prismshadow/penguin-kit"
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@prismshadow/penguin-kit"

export function CheckboxDescription() {
  return (
    <FieldGroup className="mx-auto w-72">
      <Field orientation="horizontal">
        <Checkbox
          id="shell-checkbox-desc"
          name="shell-checkbox-desc"
          defaultChecked
        />
        <FieldContent>
          <FieldLabel htmlFor="shell-checkbox-desc">
            Run shell commands
          </FieldLabel>
          <FieldDescription>
            Each command still asks for approval.
          </FieldDescription>
        </FieldContent>
      </Field>
    </FieldGroup>
  )
}
