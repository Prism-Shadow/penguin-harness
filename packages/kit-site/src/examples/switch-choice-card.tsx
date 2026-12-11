import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldTitle,
} from "@prismshadow/penguin-kit"
import { Switch } from "@prismshadow/penguin-kit"

export function SwitchChoiceCard() {
  return (
    <FieldGroup className="w-full max-w-sm">
      <FieldLabel htmlFor="switch-install">
        <Field orientation="horizontal">
          <FieldContent>
            <FieldTitle>Install dependencies</FieldTitle>
            <FieldDescription>Asks every time when off.</FieldDescription>
          </FieldContent>
          <Switch id="switch-install" />
        </Field>
      </FieldLabel>
      <FieldLabel htmlFor="switch-tests">
        <Field orientation="horizontal">
          <FieldContent>
            <FieldTitle>Run tests after each edit</FieldTitle>
            <FieldDescription>Each step waits for the tests.</FieldDescription>
          </FieldContent>
          <Switch id="switch-tests" defaultChecked />
        </Field>
      </FieldLabel>
    </FieldGroup>
  )
}
