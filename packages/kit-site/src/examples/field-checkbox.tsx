import { Checkbox } from "@prismshadow/penguin-kit"
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSeparator,
  FieldSet,
} from "@prismshadow/penguin-kit"

import { sessionBudget } from "../blocks/demo-data"

export function FieldCheckbox() {
  return (
    <FieldGroup className="w-full max-w-xs">
      <FieldSet>
        <FieldLegend variant="label">Notify me when</FieldLegend>
        <FieldGroup className="gap-3">
          <Field orientation="horizontal">
            <Checkbox id="notify-run-finished" />
            <FieldLabel
              htmlFor="notify-run-finished"
              className="font-normal"
              defaultChecked
            >
              A run finishes
            </FieldLabel>
          </Field>
          <Field orientation="horizontal">
            <Checkbox id="notify-approval" />
            <FieldLabel
              htmlFor="notify-approval"
              className="font-normal"
            >
              An agent waits for approval
            </FieldLabel>
          </Field>
          <Field orientation="horizontal">
            <Checkbox id="notify-offline" />
            <FieldLabel
              htmlFor="notify-offline"
              className="font-normal"
            >
              A machine goes offline
            </FieldLabel>
          </Field>
          <Field orientation="horizontal">
            <Checkbox id="notify-budget" />
            <FieldLabel
              htmlFor="notify-budget"
              className="font-normal"
            >
              {`Spend passes ${sessionBudget.warnPercent}% of the budget`}
            </FieldLabel>
          </Field>
        </FieldGroup>
      </FieldSet>
      <FieldSeparator />
      <Field orientation="horizontal">
        <Checkbox id="notify-digest" defaultChecked />
        <FieldContent>
          <FieldLabel htmlFor="notify-digest">
            Send a weekly digest
          </FieldLabel>
          <FieldDescription>Every Monday, by email</FieldDescription>
        </FieldContent>
      </Field>
    </FieldGroup>
  )
}
