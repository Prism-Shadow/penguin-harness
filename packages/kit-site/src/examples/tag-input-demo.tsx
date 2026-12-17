import { Field, FieldDescription, FieldLabel, TagInput } from "@prismshadow/penguin-kit"

// The packages the Field migration changes.
export default function TagInputDemo() {
  return (
    <Field className="max-w-sm">
      <FieldLabel htmlFor="labels">Labels</FieldLabel>
      <TagInput id="labels" defaultValue={["kit", "web"]} placeholder="Add a label…" />
      {/* copy-ignore-next-line 36: the keys that add a label, not a definition */}
      <FieldDescription>Press Enter or a comma to add a label.</FieldDescription>
    </Field>
  )
}
