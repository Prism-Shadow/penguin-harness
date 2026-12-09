import { Field, FieldLabel } from "@prismshadow/penguin-kit"
import { Switch } from "@prismshadow/penguin-kit"

export function SwitchDisabled() {
  return (
    <Field orientation="horizontal" data-disabled className="w-fit">
      <Switch id="switch-disabled-unchecked" disabled />
      <FieldLabel htmlFor="switch-disabled-unchecked">
        Run on GPU (no GPU on this machine)
      </FieldLabel>
    </Field>
  )
}
