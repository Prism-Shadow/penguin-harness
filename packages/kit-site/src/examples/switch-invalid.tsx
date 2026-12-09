import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
} from "@prismshadow/penguin-kit"
import { Switch } from "@prismshadow/penguin-kit"

export function SwitchInvalid() {
  return (
    <Field orientation="horizontal" className="max-w-sm" data-invalid>
      <FieldContent>
        <FieldLabel htmlFor="switch-share-usage">
          Share usage with your team
        </FieldLabel>
        <FieldDescription>
          Your admin requires this for team workspaces.
        </FieldDescription>
      </FieldContent>
      <Switch id="switch-share-usage" aria-invalid />
    </Field>
  )
}
