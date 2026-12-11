import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
} from "@prismshadow/penguin-kit"
import { Switch } from "@prismshadow/penguin-kit"

import { monthlyBudget } from "../blocks/demo-data"

export function SwitchInvalid() {
  return (
    <Field orientation="horizontal" className="max-w-sm" data-invalid>
      <FieldContent>
        <FieldLabel htmlFor="switch-pause-at-budget">
          Pause runs at the monthly budget
        </FieldLabel>
        <FieldDescription>
          {`Required while the monthly budget is $${monthlyBudget}.`}
        </FieldDescription>
      </FieldContent>
      <Switch id="switch-pause-at-budget" aria-invalid />
    </Field>
  )
}
