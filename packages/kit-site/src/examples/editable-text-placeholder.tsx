import { EditableText } from "@prismshadow/penguin-kit"

export default function EditableTextPlaceholder() {
  return (
    <div className="flex flex-col gap-3 text-sm">
      <EditableText placeholder="Add a description" aria-label="Description" />
      <EditableText defaultValue="Locked by your organization" disabled />
    </div>
  )
}
