import { Field, FieldError, FieldLabel, Textarea } from "@prismshadow/penguin-kit"

export function TextareaInvalid() {
  return (
    <Field data-invalid>
      <FieldLabel htmlFor="textarea-invalid">Message</FieldLabel>
      <Textarea
        id="textarea-invalid"
        placeholder="Reply to the agent…"
        aria-invalid
      />
      <FieldError>Write a message first.</FieldError>
    </Field>
  )
}
