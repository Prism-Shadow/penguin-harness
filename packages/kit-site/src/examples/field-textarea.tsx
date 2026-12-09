import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldSet,
} from "@prismshadow/penguin-kit"
import { Textarea } from "@prismshadow/penguin-kit"

export default function FieldTextarea() {
  return (
    <FieldSet className="w-full max-w-xs">
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="instructions">Project instructions</FieldLabel>
          <Textarea
            id="instructions"
            placeholder="Use pnpm. Run the tests before you commit."
            rows={4}
          />
          <FieldDescription>
            Sent with every session in this Project.
          </FieldDescription>
        </Field>
      </FieldGroup>
    </FieldSet>
  )
}
