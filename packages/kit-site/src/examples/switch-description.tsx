import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
} from "@prismshadow/penguin-kit"
import { Switch } from "@prismshadow/penguin-kit"

export function SwitchDescription() {
  return (
    <Field orientation="horizontal" className="max-w-sm">
      <FieldContent>
        <FieldLabel htmlFor="switch-install-deps">
          Install dependencies
        </FieldLabel>
        <FieldDescription>Asks every time when off.</FieldDescription>
      </FieldContent>
      <Switch id="switch-install-deps" />
    </Field>
  )
}
