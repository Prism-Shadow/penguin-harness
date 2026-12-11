import { Checkbox } from "@prismshadow/penguin-kit"
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@prismshadow/penguin-kit"

export function CheckboxGroup() {
  return (
    <FieldSet>
      <FieldLegend variant="label">
        Notify me when a session:
      </FieldLegend>
      <FieldDescription>
        Notifications go to the desktop app.
      </FieldDescription>
      <FieldGroup className="gap-3">
        <Field orientation="horizontal">
          <Checkbox
            id="notify-finishes-checkbox"
            name="notify-finishes-checkbox"
            defaultChecked
          />
          <FieldLabel
            htmlFor="notify-finishes-checkbox"
            className="font-normal"
          >
            Finishes
          </FieldLabel>
        </Field>
        <Field orientation="horizontal">
          <Checkbox
            id="notify-fails-checkbox"
            name="notify-fails-checkbox"
            defaultChecked
          />
          <FieldLabel
            htmlFor="notify-fails-checkbox"
            className="font-normal"
          >
            Fails
          </FieldLabel>
        </Field>
        <Field orientation="horizontal">
          <Checkbox
            id="notify-approval-checkbox"
            name="notify-approval-checkbox"
            defaultChecked
          />
          <FieldLabel
            htmlFor="notify-approval-checkbox"
            className="font-normal"
          >
            Waits for approval
          </FieldLabel>
        </Field>
        <Field orientation="horizontal">
          <Checkbox
            id="notify-budget-checkbox"
            name="notify-budget-checkbox"
          />
          <FieldLabel
            htmlFor="notify-budget-checkbox"
            className="font-normal"
          >
            Reaches its budget
          </FieldLabel>
        </Field>
      </FieldGroup>
    </FieldSet>
  )
}
