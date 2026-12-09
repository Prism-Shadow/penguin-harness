import { Field, FieldDescription, FieldLabel, TagInput } from "@prismshadow/penguin-kit"

export default function TagInputDemo() {
  return (
    <Field className="max-w-sm">
      <FieldLabel htmlFor="labels">Labels</FieldLabel>
      <TagInput id="labels" defaultValue={["frontend", "kit"]} placeholder="Add a label…" />
      <FieldDescription>Press Enter or a comma to add a label.</FieldDescription>
    </Field>
  )
}
