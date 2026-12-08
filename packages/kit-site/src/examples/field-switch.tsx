import { Field, FieldLabel } from "@prismshadow/penguin-kit"
import { Switch } from "@prismshadow/penguin-kit"

export default function FieldSwitch() {
  return (
    <Field orientation="horizontal" className="w-fit">
      <FieldLabel htmlFor="2fa">Multi-factor authentication</FieldLabel>
      <Switch id="2fa" />
    </Field>
  )
}
