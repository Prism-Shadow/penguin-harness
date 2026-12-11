import {
  Field,
  FieldLabel,
} from "@prismshadow/penguin-kit"
import { Textarea } from "@prismshadow/penguin-kit"

export function TextareaField() {
  return (
    <Field>
      <FieldLabel htmlFor="textarea-message">Message</FieldLabel>
      <Textarea id="textarea-message" placeholder="Reply to the agent…" />
    </Field>
  )
}
