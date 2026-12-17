import { Toggle } from "@prismshadow/penguin-kit"

export function ToggleDisabled() {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Toggle disabled>Bookmark</Toggle>
      <Toggle variant="outline" disabled>
        Pin
      </Toggle>
    </div>
  )
}
