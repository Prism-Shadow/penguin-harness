import { Checkbox } from "@prismshadow/penguin-kit"
import { Field, FieldGroup, FieldLabel } from "@prismshadow/penguin-kit"

export function CheckboxBasic() {
  return (
    <FieldGroup className="mx-auto w-56">
      <Field orientation="horizontal">
        <Checkbox id="shell-checkbox-basic" name="shell-checkbox-basic" />
        <FieldLabel htmlFor="shell-checkbox-basic">
          Run shell commands
        </FieldLabel>
      </Field>
    </FieldGroup>
  )
}
