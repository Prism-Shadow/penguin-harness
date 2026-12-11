import { Field, FieldLabel } from "@prismshadow/penguin-kit"
import { Textarea } from "@prismshadow/penguin-kit"

export function TextareaDisabled() {
  return (
    <Field data-disabled>
      <FieldLabel htmlFor="textarea-disabled">Message</FieldLabel>
      <Textarea
        id="textarea-disabled"
        placeholder="Reply to the agent…"
        disabled
      />
    </Field>
  )
}
