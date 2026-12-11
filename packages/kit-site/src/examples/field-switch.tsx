import { Field, FieldLabel } from "@prismshadow/penguin-kit"
import { Switch } from "@prismshadow/penguin-kit"

export default function FieldSwitch() {
  return (
    <Field orientation="horizontal" className="w-fit">
      <FieldLabel htmlFor="sandbox">Run sessions in a sandbox</FieldLabel>
      <Switch id="sandbox" />
    </Field>
  )
}
