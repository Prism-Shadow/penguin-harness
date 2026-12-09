import {
  Field,
  FieldError,
  FieldLabel,
} from "@prismshadow/penguin-kit"
import { Textarea } from "@prismshadow/penguin-kit"

export function TextareaInvalid() {
  return (
    <Field data-invalid>
      <FieldLabel htmlFor="textarea-invalid">Message</FieldLabel>
      <Textarea
        id="textarea-invalid"
        placeholder="Reply to the agent…"
        aria-invalid
      />
      <FieldError>Enter at least 10 characters.</FieldError>
    </Field>
  )
}
